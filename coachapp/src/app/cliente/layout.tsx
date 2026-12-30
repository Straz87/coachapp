import { requireClientRole } from "@/lib/auth";
import { cookies } from "next/headers";
import AthleteShell from "@/components/athlete/AthleteShell";
import ReactivatePaymentButton from "@/components/ReactivatePaymentButton";

const NAV_ITEMS = [
  { href: "/cliente", label: "Oggi", icon: "", iconKey: "oggi", short: "Oggi" },
  { href: "/cliente/calendario", label: "Calendario", icon: "", iconKey: "calendario", short: "Calendario" },
  { href: "/cliente/progressi", label: "Progressi", icon: "", iconKey: "progressi", short: "Progressi" },
  { href: "/cliente/chat", label: "Messaggi", icon: "", iconKey: "messaggi", short: "Messaggi" },
  { href: "/cliente/storico", label: "Storico allenamenti", icon: "", iconKey: "storico", short: "Storico" },
  { href: "/cliente/massimali", label: "Massimali", icon: "", iconKey: "massimali", short: "Massimali" },
  { href: "/cliente/valutazioni", label: "Test e valutazioni", icon: "", iconKey: "valutazioni", short: "Test" },
  { href: "/cliente/dieta", label: "Piano alimentare", icon: "", iconKey: "dieta", short: "Dieta" },
];
// Barra in basso su smartphone: Oggi, Calendario, Progressi, Messaggi; il resto sta sotto «Profilo».
const BAR_ITEMS = NAV_ITEMS.slice(0, 4);
const MORE_ITEMS = NAV_ITEMS.slice(4);

// Stati che bloccano l'accesso all'app: il webhook Stripe li imposta in
// automatico quando un pagamento fallisce (scaduto) o l'abbonamento viene
// cancellato (sospeso). Un cliente appena iscritto da invito resta "sospeso"
// finche' non paga con carta (webhook) o il trainer da' l'OK al pagamento a mano.
const BLOCKED_STATUSES = ["scaduto", "sospeso", "in_attesa_pagamento", "in_attesa_di_pagamento"];

export default async function ClienteLayout({ children }: { children: React.ReactNode }) {
  const { supabase, profile } = await requireClientRole();
  const initialTheme = cookies().get("hm-ath-theme")?.value === "dark" ? "dark" : "light";

  // Messaggi non letti dal coach: dato reale, mostrato come badge su "Messaggi".
  const { count: unreadCount } = await supabase
    .from("messages")
    .select("id", { count: "exact", head: true })
    .eq("receiver_id", profile.id)
    .is("read_at", null);
  const navItems = NAV_ITEMS.map((i) => (i.href === "/cliente/chat" ? { ...i, badge: unreadCount || 0 } : i));
  const barItems = navItems.slice(0, 4);

  const { data: client } = await supabase
    .from("clients")
    .select("status, billing_note, stripe_subscription_id, last_payment_at, expiry_date, payment_managed_by_stripe, price")
    .eq("profile_id", profile.id)
    .maybeSingle();

  // Pagamento unico: alla scadenza i mesi pagati sono finiti, l'accesso si chiude.
  const oneShotExpired =
    !!client &&
    client.status === "attivo" &&
    /Pagamento unico \d+ mesi/.test(String(client.billing_note || "")) &&
    !!client.expiry_date &&
    new Date(`${client.expiry_date}T23:59:59`).getTime() < Date.now();

  // Abbonamento con carta: la scadenza e' il giorno del rinnovo. Se il rinnovo
  // non va a buon fine, dopo GRACE_DAYS giorni l'accesso si chiude (senza
  // aspettare i tentativi di Stripe). Appena il pagamento riesce, il webhook
  // sposta la scadenza al mese dopo e l'accesso torna da solo.
  const GRACE_DAYS = 1;
  const stripeOverdue =
    !!client &&
    client.status === "attivo" &&
    !!client.payment_managed_by_stripe &&
    Number(client.price) > 0 &&
    !!client.expiry_date &&
    new Date(`${client.expiry_date}T00:00:00`).getTime() + GRACE_DAYS * 86400000 < Date.now();

  const blocked = oneShotExpired || stripeOverdue || (client?.status && BLOCKED_STATUSES.includes(client.status));

  if (blocked) {
    const neverPaid =
      ["sospeso", "in_attesa_pagamento", "in_attesa_di_pagamento"].includes(client!.status as string) &&
      !client!.stripe_subscription_id &&
      !client!.last_payment_at;
    const manual = String(client!.billing_note || "").startsWith("Pagamento a mano");

    const isOneShot = /Pagamento unico \d+ mesi/.test(String(client!.billing_note || ""));
    let message: string;
    let text: string;
    let showPay = true;
    if (oneShotExpired) {
      message = "Il tuo periodo è terminato.";
      text = "I mesi che hai pagato sono finiti. Contatta il tuo trainer per rinnovare.";
      showPay = false;
    } else if (neverPaid && manual) {
      message = "Account in attesa di attivazione.";
      text = "Il tuo trainer attivera' l'accesso appena ricevuto il pagamento. Appena fatto vedrai subito i tuoi allenamenti.";
      showPay = false;
    } else if (neverPaid && isOneShot) {
      message = "Completa il pagamento per accedere.";
      text = "Appena il pagamento sara' confermato vedrai i tuoi allenamenti, i progressi e la chat.";
    } else if (neverPaid) {
      message = "Completa il pagamento per accedere.";
      text = "Appena il pagamento sara' confermato vedrai i tuoi allenamenti, i progressi e la chat.";
    } else {
      message = client!.status === "sospeso" ? "Il tuo abbonamento è stato sospeso." : "Il tuo abbonamento è scaduto.";
      text =
        "Paga ora per riattivarlo subito, oppure contatta il tuo trainer. Non appena il pagamento sarà regolarizzato tornerai a vedere i tuoi allenamenti, i progressi e la chat.";
    }

    return (
      <AthleteShell items={[]} barItems={[]} moreItems={[]} fullName={profile.full_name} initialTheme={initialTheme}>
        <div className="flex min-h-[60vh] items-center justify-center">
          <div className="max-w-sm text-center">
            <div className="mb-4 text-4xl">🔒</div>
            <h1 className="mb-2 text-xl font-bold">{message}</h1>
            <p className="text-sm" style={{ color: "var(--a-muted)" }}>{text}</p>
            {showPay && <ReactivatePaymentButton />}
          </div>
        </div>
      </AthleteShell>
    );
  }

  return (
    <AthleteShell items={navItems} barItems={barItems} moreItems={MORE_ITEMS} fullName={profile.full_name} initialTheme={initialTheme}>
      {children}
    </AthleteShell>
  );
}
