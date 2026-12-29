// Registro pagamenti UNICO (tabella `payments`, migrazione 033 + 036).
//  - fonte 'manual': registrato dal trainer (/api/trainer/manual-payments o /api/trainer/business)
//  - fonte 'stripe': scritto SOLO dal webhook, in modo idempotente (indici unici su session/invoice/charge + tabella stripe_events)
//  - `manual_payments` e' LEGACY: resta leggibile; la copia in `payments` usa legacy_manual_payment_id per non duplicare mai.
// Prima delle migrazioni 033/036 tutto qui degrada senza errori: le funzioni riportano "unavailable" e il chiamante
// continua come prima (nessun pagamento viene perso o contato due volte).
import { todayRome } from "./businessData";

type Db = { from: (t: string) => any };
export const isMissingTable = (e: any) => !!e && (e.code === "42P01" || e.code === "PGRST205" || /does not exist|schema cache/i.test(e.message || ""));
const isUnique = (e: any) => !!e && (e.code === "23505" || /duplicate key|unique constraint/i.test(e.message || ""));

export type RecordResult = "recorded" | "duplicate" | "unavailable";

// ---------- Idempotenza degli eventi Stripe ----------
export async function claimStripeEvent(db: Db, event: { id: string; type: string }): Promise<RecordResult> {
  const r = await db.from("stripe_events").insert({ id: event.id, type: event.type });
  if (!r.error) return "recorded";
  if (isUnique(r.error)) return "duplicate";
  if (isMissingTable(r.error)) return "unavailable";
  throw new Error("stripe_events non scrivibile");
}
// Se l'elaborazione fallisce, l'evento viene "rilasciato" cosi' il tentativo successivo di Stripe lo rielabora.
export async function releaseStripeEvent(db: Db, eventId: string): Promise<void> {
  await db.from("stripe_events").delete().eq("id", eventId);
}

// ---------- Costruzione delle righe (pure, testabili senza Stripe) ----------
export interface StripePaymentRow {
  trainer_id: string;
  client_id: string;
  amount: number;
  currency: string;
  paid_at: string;
  method: "stripe";
  status: "received";
  source: "stripe";
  stripe_charge_id: string | null;
  stripe_session_id: string | null;
  stripe_invoice_id: string | null;
  note: string;
}

interface Who { trainer_id: string; client_id: string }
const euros = (cents: number | null | undefined) => Math.round(Number(cents || 0)) / 100;

export function paymentFromInvoice(inv: { id: string; amount_paid?: number | null; currency?: string | null; charge?: string | { id: string } | null; created?: number }, who: Who, eventCreated?: number): StripePaymentRow | null {
  const amount = euros(inv.amount_paid);
  if (!(amount > 0)) return null; // fattura a 0 (prova gratuita): nessun incasso
  const charge = typeof inv.charge === "string" ? inv.charge : inv.charge?.id ?? null;
  return { ...who, amount, currency: (inv.currency || "eur").toLowerCase(), paid_at: todayRome(new Date((eventCreated ?? inv.created ?? Date.now() / 1000) * 1000)), method: "stripe", status: "received", source: "stripe", stripe_charge_id: charge, stripe_session_id: null, stripe_invoice_id: inv.id, note: "Abbonamento (Stripe)" };
}

export function paymentFromSession(s: { id: string; amount_total?: number | null; currency?: string | null; created?: number; metadata?: Record<string, string> | null }, who: Who, chargeId: string | null, eventCreated?: number): StripePaymentRow | null {
  const amount = euros(s.amount_total);
  if (!(amount > 0)) return null;
  return { ...who, amount, currency: (s.currency || "eur").toLowerCase(), paid_at: todayRome(new Date((eventCreated ?? s.created ?? Date.now() / 1000) * 1000)), method: "stripe", status: "received", source: "stripe", stripe_charge_id: chargeId, stripe_session_id: s.id, stripe_invoice_id: null, note: s.metadata?.kind === "unico" ? "Pagamento unico (Stripe)" : "Pagamento (Stripe)" };
}

// Inserimento idempotente: un secondo tentativo per lo stesso evento/fattura/charge restituisce "duplicate" e non scrive.
export async function recordStripePayment(db: Db, row: StripePaymentRow | null): Promise<RecordResult> {
  if (!row) return "unavailable";
  const r = await db.from("payments").insert(row);
  if (!r.error) return "recorded";
  if (isUnique(r.error)) return "duplicate";
  if (isMissingTable(r.error) || /column .* does not exist|schema cache/i.test(r.error.message || "")) return "unavailable"; // 033/036 non applicate
  throw new Error("payments non scrivibile");
}

// Rimborso: marca come 'refunded' la riga del charge (se esiste). Non cancella mai.
export async function markStripeRefund(db: Db, chargeId: string, paidAt: string): Promise<RecordResult> {
  const r = await db.from("payments").update({ status: "refunded", paid_at: paidAt, updated_at: new Date().toISOString() }).eq("stripe_charge_id", chargeId).eq("source", "stripe");
  if (!r.error) return "recorded";
  if (isMissingTable(r.error)) return "unavailable";
  throw new Error("payments non aggiornabile");
}

// ---------- Registrazione MANUALE: una sola destinazione, mai due ----------
export interface ManualPaymentInput { trainer_id: string; client_id: string; amount: number; paid_at: string; note: string | null }
// Scrive in `payments` se esiste (033); altrimenti, e solo allora, nel registro legacy. Ritorna dove ha scritto.
export async function recordManualPayment(db: Db, p: ManualPaymentInput): Promise<{ ok: true; target: "payments" | "manual_payments" } | { ok: false; message: string }> {
  const a = await db.from("payments").insert({ trainer_id: p.trainer_id, client_id: p.client_id, amount: p.amount, paid_at: p.paid_at, method: "other", status: "received", source: "manual", note: p.note ?? "" });
  if (!a.error) return { ok: true, target: "payments" };
  if (!isMissingTable(a.error)) return { ok: false, message: a.error.message };
  const b = await db.from("manual_payments").insert({ client_id: p.client_id, trainer_id: p.trainer_id, amount: p.amount, paid_at: p.paid_at, note: p.note });
  return b.error ? { ok: false, message: b.error.message } : { ok: true, target: "manual_payments" };
}

// ---------- Lettura unificata per la Finanza ----------
export interface LedgerRow { id: string; clientId: string; amount: number; created: number; refunded: boolean; description: string; source: "stripe" | "manual"; manualId?: string; legacy?: boolean }

// Unisce: addebiti Stripe (API), righe `payments`, righe legacy `manual_payments`. Nessun pagamento e' contato due volte:
//  - riga payments di fonte stripe gia' presente tra gli addebiti Stripe (stesso charge) -> ignorata
//  - riga legacy gia' copiata in payments (legacy_manual_payment_id) -> ignorata
export function mergeLedger(input: {
  stripeChargeIds: Set<string>;
  payments: { id: string; client_id: string; amount: number | string; paid_at: string | null; source: string; status: string; stripe_charge_id?: string | null; legacy_manual_payment_id?: string | null; note?: string | null }[];
  legacy: { id: string; client_id: string; amount: number | string; paid_at: string; note?: string | null }[];
}): LedgerRow[] {
  const out: LedgerRow[] = [];
  const copied = new Set(input.payments.map((p) => p.legacy_manual_payment_id).filter(Boolean) as string[]);
  for (const p of input.payments) {
    if (p.status === "cancelled" || p.status === "pending" || p.status === "overdue") continue; // non sono incassi
    if (p.source === "stripe" && p.stripe_charge_id && input.stripeChargeIds.has(p.stripe_charge_id)) continue;
    if (!p.paid_at) continue;
    out.push({ id: p.source === "manual" ? `manual_${p.id}` : p.id, clientId: p.client_id, amount: Number(p.amount), created: new Date(`${p.paid_at}T12:00:00`).getTime(), refunded: p.status === "refunded", description: p.source === "manual" ? (p.note ? `A mano - ${p.note}` : "A mano") : p.note || "Stripe", source: p.source === "manual" ? "manual" : "stripe", manualId: p.source === "manual" ? p.id : undefined });
  }
  for (const m of input.legacy) {
    if (copied.has(m.id)) continue;
    out.push({ id: `manual_${m.id}`, clientId: m.client_id, amount: Number(m.amount), created: new Date(`${m.paid_at}T12:00:00`).getTime(), refunded: false, description: m.note ? `A mano - ${m.note}` : "A mano", source: "manual", manualId: m.id, legacy: true });
  }
  return out;
}
