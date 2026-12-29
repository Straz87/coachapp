// Validazione degli input dei flussi operativi (pacchetti, pagamenti, lezioni, appuntamenti). Modulo PURO: usato dal form e dall'API.
// Regole: i pagamenti inseriti dal trainer sono SEMPRE "manual" (mai "stripe": solo il webhook, in futuro, puo' scrivere quella fonte);
// importi e date sono controllati; nessuna scrittura avviene qui.
import { parseDay } from "./business";
import { validateAppointment, type Appointment, type AppointmentKind } from "./agenda";

export type V<T> = { ok: boolean; errors: string[]; value: T | null };
const day = (s: unknown): string | null => (typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && parseDay(s) != null ? s : null);
const money = (n: unknown): number | null => {
  if (n == null || n === "") return null;
  const v = typeof n === "number" ? n : Number(String(n).replace(",", "."));
  return Number.isFinite(v) ? Math.round(v * 100) / 100 : NaN;
};
const text = (s: unknown, max: number) => (typeof s === "string" ? s.trim().slice(0, max) : "");

export interface PackageInput { client_id: string; name: string; service_type: string | null; lessons_total: number | null; price: number | null; purchased_at: string | null; expires_at: string | null; notes: string; renewed_from_id: string | null }
export function validatePackageInput(raw: any): V<PackageInput> {
  const errors: string[] = [];
  const name = text(raw?.name, 120);
  if (!name) errors.push("nome del pacchetto obbligatorio");
  if (typeof raw?.client_id !== "string" || !raw.client_id) errors.push("cliente obbligatorio");
  let lessons: number | null = null;
  if (raw?.lessons_total !== undefined && raw.lessons_total !== null && raw.lessons_total !== "") {
    lessons = Number(raw.lessons_total);
    if (!Number.isInteger(lessons) || lessons < 0 || lessons > 1000) { errors.push("numero di lezioni non valido (intero 0-1000)"); lessons = null; }
  }
  const price = money(raw?.price);
  if (price != null && (Number.isNaN(price) || price < 0 || price > 100000)) errors.push("prezzo non valido");
  const purchased = raw?.purchased_at ? day(raw.purchased_at) : null;
  const expires = raw?.expires_at ? day(raw.expires_at) : null;
  if (raw?.purchased_at && !purchased) errors.push("data di acquisto non valida");
  if (raw?.expires_at && !expires) errors.push("data di scadenza non valida");
  if (purchased && expires && expires < purchased) errors.push("la scadenza e' prima dell'acquisto");
  if (errors.length) return { ok: false, errors, value: null };
  return { ok: true, errors, value: { client_id: raw.client_id, name, service_type: text(raw?.service_type, 60) || null, lessons_total: lessons, price: price == null || Number.isNaN(price) ? null : price, purchased_at: purchased, expires_at: expires, notes: text(raw?.notes, 500), renewed_from_id: typeof raw?.renewed_from_id === "string" && raw.renewed_from_id ? raw.renewed_from_id : null } };
}

export const MANUAL_METHODS = ["cash", "bank_transfer", "card_pos", "other"] as const; // "stripe" non e' selezionabile a mano
export interface PaymentInput { client_id: string; package_id: string | null; amount: number; status: "pending" | "received" | "overdue" | "refunded" | "cancelled"; paid_at: string | null; due_date: string | null; method: string | null; source: "manual"; note: string }
export function validatePaymentInput(raw: any, todayIso: string): V<PaymentInput> {
  const errors: string[] = [];
  if (typeof raw?.client_id !== "string" || !raw.client_id) errors.push("cliente obbligatorio");
  const amount = money(raw?.amount);
  if (amount == null || Number.isNaN(amount) || amount <= 0 || amount > 100000) errors.push("importo non valido (maggiore di 0)");
  const status = ["pending", "received", "overdue", "refunded", "cancelled"].includes(raw?.status) ? raw.status : null;
  if (!status) errors.push("stato non valido");
  const paid = raw?.paid_at ? day(raw.paid_at) : null;
  const due = raw?.due_date ? day(raw.due_date) : null;
  if (raw?.paid_at && !paid) errors.push("data di incasso non valida");
  if (raw?.due_date && !due) errors.push("data di scadenza non valida");
  if ((status === "received" || status === "refunded") && !paid) errors.push("un pagamento ricevuto o rimborsato richiede la data");
  if (paid && paid > todayIso) errors.push("la data di incasso non puo' essere nel futuro");
  if (status === "pending" && !due) errors.push("un pagamento atteso richiede la data di scadenza");
  const method = raw?.method ? String(raw.method) : null;
  if (method && !(MANUAL_METHODS as readonly string[]).includes(method)) errors.push("metodo non ammesso per una registrazione manuale");
  if (raw?.source && raw.source !== "manual") errors.push("la fonte di un pagamento inserito a mano e' sempre «manuale»");
  if (errors.length) return { ok: false, errors, value: null };
  return { ok: true, errors, value: { client_id: raw.client_id, package_id: typeof raw?.package_id === "string" && raw.package_id ? raw.package_id : null, amount: amount as number, status, paid_at: paid, due_date: due, method, source: "manual", note: text(raw?.note, 300) } };
}

export interface LessonInput { package_id: string; kind: "consumed" | "adjustment"; delta: number | null; used_at: string | null; note: string }
export function validateLessonInput(raw: any, todayIso: string): V<LessonInput> {
  const errors: string[] = [];
  if (typeof raw?.package_id !== "string" || !raw.package_id) errors.push("pacchetto obbligatorio");
  const kind = raw?.kind === "consumed" || raw?.kind === "adjustment" ? raw.kind : null;
  if (!kind) errors.push("tipo non valido");
  let delta: number | null = null;
  if (kind === "adjustment") {
    delta = Number(raw?.delta);
    if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 100) { errors.push("la correzione deve essere un intero diverso da 0 (max 100)"); delta = null; }
    if (!text(raw?.note, 300)) errors.push("la correzione richiede una nota che ne spieghi il motivo");
  }
  const used = raw?.used_at ? day(raw.used_at) : kind === "consumed" ? todayIso : null;
  if (kind === "consumed" && !used) errors.push("data della lezione non valida");
  if (used && used > todayIso) errors.push("la lezione non puo' essere nel futuro");
  if (errors.length) return { ok: false, errors, value: null };
  return { ok: true, errors, value: { package_id: raw.package_id, kind, delta, used_at: used, note: text(raw?.note, 300) } };
}

// ----- Appuntamenti -----
// Orario locale Europe/Rome -> ISO con offset corretto (gestisce ora legale).
export function romeToIso(dayStr: string, hhmm: string): string | null {
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm);
  if (!day(dayStr) || !m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  const [y, mo, d] = dayStr.split("-").map(Number);
  const wall = Date.UTC(y, mo - 1, d, Number(m[1]), Number(m[2]));
  const offsetAt = (utc: number) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Rome", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(utc)).map((x) => [x.type, x.value]));
    return Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute)) - utc;
  };
  let utc = wall - offsetAt(wall);
  utc = wall - offsetAt(utc);
  const off = offsetAt(utc);
  const sign = off >= 0 ? "+" : "-";
  const abs = Math.abs(off) / 60000;
  return `${new Date(wall).toISOString().slice(0, 16)}:00${sign}${String(Math.floor(abs / 60)).padStart(2, "0")}:${String(abs % 60).padStart(2, "0")}`;
}

export interface AppointmentInput { client_id: string | null; group_id: string | null; kind: AppointmentKind; starts_at: string; ends_at: string; package_id: string | null; title: string | null; notes: string }
export function validateAppointmentInput(raw: any): V<AppointmentInput> {
  const errors: string[] = [];
  const kind = ["lesson", "assessment", "call", "group", "other"].includes(raw?.kind) ? (raw.kind as AppointmentKind) : null;
  if (!kind) errors.push("tipo non valido");
  const dur = Number(raw?.duration_min);
  if (!Number.isInteger(dur) || dur < 5 || dur > 720) errors.push("durata non valida (5-720 minuti)");
  const starts = romeToIso(String(raw?.day ?? ""), String(raw?.time ?? ""));
  if (!starts) errors.push("data o ora non valide");
  const ends = starts && Number.isInteger(dur) ? new Date(Date.parse(starts) + dur * 60000).toISOString() : null;
  const client_id = typeof raw?.client_id === "string" && raw.client_id ? raw.client_id : null;
  const group_id = typeof raw?.group_id === "string" && raw.group_id ? raw.group_id : null;
  if (kind && starts && ends) errors.push(...validateAppointment({ starts_at: starts, ends_at: ends, client_id, group_id, kind }));
  if (errors.length) return { ok: false, errors, value: null };
  return { ok: true, errors, value: { client_id, group_id, kind: kind!, starts_at: starts!, ends_at: ends!, package_id: typeof raw?.package_id === "string" && raw.package_id ? raw.package_id : null, title: text(raw?.title, 120) || null, notes: text(raw?.notes, 500) } };
}

export const APPOINTMENT_STATUSES = ["scheduled", "completed", "cancelled", "no_show"] as const;
// Una lezione si consuma SOLO al completamento e SOLO se l'appuntamento ha un pacchetto. No-show e annullamento NON consumano:
// la regola commerciale (decisione 11 di MASTER_AUDIT_E_DECISIONI.md) non e' approvata, quindi il trainer puo' registrare a mano la lezione.
export const consumesLesson = (a: Pick<Appointment, "status" | "package_id" | "kind">): boolean => a.status === "completed" && !!a.package_id && (a.kind === "lesson" || a.kind === "group");
