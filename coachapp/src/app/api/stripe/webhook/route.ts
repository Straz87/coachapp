import { NextResponse } from "next/server";
import { getStripe } from "@/lib/stripe";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendPushToProfile } from "@/lib/push";
import type Stripe from "stripe";
import { claimStripeEvent, markStripeRefund, paymentFromInvoice, paymentFromSession, recordStripePayment, releaseStripeEvent } from "@/lib/paymentLedger";
import { todayRome } from "@/lib/businessData";

// POST /api/stripe/webhook
// Riceve gli eventi da Stripe (nessuna sessione utente: l'autenticazione
// è la firma "stripe-signature", verificata con STRIPE_WEBHOOK_SECRET).
// Aggiorna in automatico lo stato abbonamento del cliente in "clients"
// e avvisa il trainer con una notifica in-app quando serve.
// Serve il body "raw" (non json-parsato) per verificare la firma: per
// questo leggiamo request.text() e passiamo quello a constructEvent.

export const runtime = "nodejs";

async function updateFromSubscription(
  admin: ReturnType<typeof createAdminClient>,
  subscription: Stripe.Subscription
) {
  const clientId = subscription.metadata?.client_id;
  const periodEnd = subscription.current_period_end
    ? new Date(subscription.current_period_end * 1000).toISOString().slice(0, 10)
    : null;

  // Pagamento non riuscito (past_due): NON blocchiamo subito. Stripe riprova
  // da solo; il blocco scatta al 3° tentativo fallito (vedi invoice.payment_failed).
  let status: "attivo" | "scaduto" | "sospeso" | null = "attivo";
  if (subscription.status === "canceled" || subscription.status === "unpaid") status = "sospeso";
  else if (subscription.status === "incomplete_expired") status = "scaduto";
  else if (subscription.status === "past_due") status = null;

  const statusPart = status ? { status } : {};

  const query = clientId
    ? admin.from("clients").update({
        stripe_customer_id: subscription.customer as string,
        stripe_subscription_id: subscription.id,
        payment_managed_by_stripe: true,
        ...statusPart,
        ...(status ? { expiry_date: periodEnd } : {}),
      }).eq("id", clientId)
    : admin.from("clients").update({
        payment_managed_by_stripe: true,
        ...statusPart,
        ...(status ? { expiry_date: periodEnd } : {}),
      }).eq("stripe_subscription_id", subscription.id);

  await query;

  return clientId;
}

async function notifyTrainer(
  admin: ReturnType<typeof createAdminClient>,
  subscriptionId: string,
  message: string
) {
  const { data: client } = await admin
    .from("clients")
    .select("id, trainer_id, profiles:profile_id(full_name)")
    .eq("stripe_subscription_id", subscriptionId)
    .single();

  if (!client) return;
  const clientName = (client as any).profiles?.full_name || "Cliente";

  await admin.from("notifications").insert({
    trainer_id: client.trainer_id,
    client_id: client.id,
    client_name: clientName,
    workout_title: message,
    kind: "pagamento",
  });
}

// Avvisa il CLIENTE stesso (push sul telefono, se ha attivato le notifiche)
// quando il suo abbonamento viene bloccato.
async function notifyClient(
  admin: ReturnType<typeof createAdminClient>,
  subscriptionId: string,
  title: string,
  body: string
) {
  const { data: client } = await admin
    .from("clients")
    .select("profile_id")
    .eq("stripe_subscription_id", subscriptionId)
    .single();

  if (!client?.profile_id) return;

  await sendPushToProfile(client.profile_id, { title, body, url: "/cliente" });
}

// Chi ha pagato: cliente + trainer. Per le fatture cerca per abbonamento, poi per customer Stripe.
async function whoPaid(admin: ReturnType<typeof createAdminClient>, ref: { clientId?: string | null; subscriptionId?: string | null; customerId?: string | null }) {
  let q = admin.from("clients").select("id, trainer_id");
  if (ref.clientId) q = q.eq("id", ref.clientId);
  else if (ref.subscriptionId) q = q.eq("stripe_subscription_id", ref.subscriptionId);
  else if (ref.customerId) q = q.eq("stripe_customer_id", ref.customerId);
  else return null;
  const { data } = await q.limit(1).maybeSingle();
  return data ? { trainer_id: data.trainer_id as string, client_id: data.id as string } : null;
}

export async function POST(request: Request) {
  const signature = request.headers.get("stripe-signature");
  const secret = process.env.STRIPE_WEBHOOK_SECRET;

  if (!signature || !secret) {
    return NextResponse.json({ error: "Webhook non configurato" }, { status: 400 });
  }

  const rawBody = await request.text();
  const stripe = getStripe();

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(rawBody, signature, secret);
  } catch (err: any) {
    console.error("Firma webhook Stripe non valida:", err?.message);
    return NextResponse.json({ error: "Firma non valida" }, { status: 400 });
  }

  const admin = createAdminClient();

  // Idempotenza: Stripe puo' consegnare lo stesso evento piu' volte. Il primo lo "prenota", i successivi rispondono 200 senza rifare nulla
  // (altrimenti un pagamento unico rinnoverebbe l'accesso due volte). Prima della migrazione 036 la tabella manca e si procede come prima.
  let claimed = false;
  try {
    const claim = await claimStripeEvent(admin, event);
    if (claim === "duplicate") return NextResponse.json({ received: true, duplicate: true });
    claimed = claim === "recorded";
  } catch (err: any) {
    console.error("Prenotazione evento Stripe non riuscita:", err?.message);
    return NextResponse.json({ error: "Errore interno" }, { status: 500 });
  }

  try {
    switch (event.type) {
      case "checkout.session.completed": {
        const session = event.data.object as Stripe.Checkout.Session;
        if (session.mode === "subscription" && session.subscription) {
          const subscription = await stripe.subscriptions.retrieve(session.subscription as string);
          const clientId = await updateFromSubscription(admin, subscription);
          if (clientId) {
            await admin.from("clients").update({ last_payment_at: new Date().toISOString() }).eq("id", clientId);
          }
        } else if (
          session.mode === "payment" &&
          session.payment_status === "paid" &&
          session.metadata?.kind === "unico" &&
          session.metadata?.client_id
        ) {
          // Pagamento unico: attiva il cliente per N mesi (rinnovo: parte dalla
          // scadenza se ancora nel futuro, altrimenti da oggi).
          // Registro pagamenti: PRIMA la riga (idempotente), poi l'effetto. Se la riga esiste gia' il rinnovo e' gia' stato fatto.
          const who = await whoPaid(admin, { clientId: session.metadata.client_id });
          let chargeId: string | null = null;
          if (session.payment_intent) {
            try {
              const pi = await stripe.paymentIntents.retrieve(session.payment_intent as string);
              chargeId = typeof pi.latest_charge === "string" ? pi.latest_charge : (pi.latest_charge as any)?.id ?? null;
            } catch { chargeId = null; }
          }
          const recorded = who ? await recordStripePayment(admin, paymentFromSession(session as any, who, chargeId, event.created)) : "unavailable";
          if (recorded === "duplicate") break;
          const months = Math.max(1, Number(session.metadata.months) || 1);
          const { data: cur } = await admin
            .from("clients")
            .select("expiry_date")
            .eq("id", session.metadata.client_id)
            .maybeSingle();
          const start =
            cur?.expiry_date && new Date(`${cur.expiry_date}T00:00:00`).getTime() > Date.now()
              ? new Date(`${cur.expiry_date}T00:00:00`)
              : new Date();
          start.setMonth(start.getMonth() + months);
          await admin
            .from("clients")
            .update({
              status: "attivo",
              expiry_date: start.toISOString().slice(0, 10),
              last_payment_at: new Date().toISOString(),
              payment_managed_by_stripe: false,
              ...(session.customer ? { stripe_customer_id: session.customer as string } : {}),
            })
            .eq("id", session.metadata.client_id);
        }
        break;
      }

      case "invoice.paid": {
        const invoice = event.data.object as Stripe.Invoice;
        if (invoice.subscription) {
          const who = await whoPaid(admin, { subscriptionId: invoice.subscription as string, customerId: invoice.customer as string });
          if (who) await recordStripePayment(admin, paymentFromInvoice(invoice as any, who, event.created));
          const subscription = await stripe.subscriptions.retrieve(invoice.subscription as string);
          await updateFromSubscription(admin, subscription);
          await admin
            .from("clients")
            .update({ last_payment_at: new Date().toISOString() })
            .eq("stripe_subscription_id", subscription.id);
        }
        break;
      }

      case "invoice.payment_failed": {
        const invoice = event.data.object as Stripe.Invoice;
        if (invoice.subscription) {
          const attempt = invoice.attempt_count || 1;
          const MAX_ATTEMPTS = 3;
          if (attempt >= MAX_ATTEMPTS) {
            await admin
              .from("clients")
              .update({ status: "scaduto" })
              .eq("stripe_subscription_id", invoice.subscription as string);
            await notifyTrainer(
              admin,
              invoice.subscription as string,
              `Pagamento non riuscito (tentativo ${attempt}): accesso bloccato`
            );
            await notifyClient(
              admin,
              invoice.subscription as string,
              "Accesso sospeso",
              "Il pagamento non è andato a buon fine dopo più tentativi. Apri l'app per regolarizzare e riattivare l'accesso."
            );
          } else {
            await notifyTrainer(
              admin,
              invoice.subscription as string,
              `Pagamento non riuscito (tentativo ${attempt} di ${MAX_ATTEMPTS})`
            );
            await notifyClient(
              admin,
              invoice.subscription as string,
              "Pagamento non riuscito",
              "Non siamo riusciti ad addebitare il rinnovo. Controlla la carta: riproveremo a breve."
            );
          }
        }
        break;
      }

      case "customer.subscription.updated": {
        const subscription = event.data.object as Stripe.Subscription;
        await updateFromSubscription(admin, subscription);
        break;
      }

      case "customer.subscription.deleted": {
        const subscription = event.data.object as Stripe.Subscription;
        await admin
          .from("clients")
          .update({ status: "sospeso" })
          .eq("stripe_subscription_id", subscription.id);
        await notifyTrainer(admin, subscription.id, "Abbonamento annullato su Stripe");
        await notifyClient(
          admin,
          subscription.id,
          "Abbonamento sospeso",
          "Il tuo abbonamento è stato annullato. Apri l'app per riattivarlo."
        );
        break;
      }

      case "charge.refunded": {
        const charge = event.data.object as Stripe.Charge;
        await markStripeRefund(admin, charge.id, todayRome(new Date(event.created * 1000)));
        break;
      }

      default:
        break;
    }
  } catch (err: any) {
    console.error("Errore gestione webhook Stripe:", err?.message);
    if (claimed) await releaseStripeEvent(admin, event.id).catch(() => {});
    return NextResponse.json({ error: "Errore interno" }, { status: 500 });
  }

  return NextResponse.json({ received: true });
}
