// Agenda: appuntamenti del trainer. Modulo PURO.
//
// Regole anti-duplicazione:
//  - Un appuntamento e' un IMPEGNO IN AGENDA (quando/chi); l'allenamento e' il CONTENUTO (workout_assignments).
//    Se un appuntamento e' collegato a un allenamento (workout_assignment_id) l'agenda mostra UNA sola voce.
//  - Un appuntamento "completed" consuma al piu' UNA lezione del pacchetto (idempotente).
//  - Le sovrapposizioni vengono SEGNALATE, mai risolte in automatico.

import { daysBetween, parseDay } from "./business";

export type AppointmentKind = "lesson" | "assessment" | "call" | "group" | "other";
export type AppointmentStatus = "scheduled" | "completed" | "cancelled" | "no_show";

export interface Appointment {
  id: string;
  client_id?: string | null;
  group_id?: string | null;
  kind: AppointmentKind;
  status: AppointmentStatus;
  starts_at: string; // ISO con fuso
  ends_at: string; // ISO con fuso
  package_id?: string | null;
  workout_assignment_id?: string | null;
  title?: string | null;
}

export interface WorkoutRef {
  id: string;
  client_id: string;
  date: string; // YYYY-MM-DD
  title?: string | null;
}

const ms = (iso: string) => {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : t;
};

export function validateAppointment(a: Pick<Appointment, "starts_at" | "ends_at" | "client_id" | "group_id" | "kind">): string[] {
  const errs: string[] = [];
  const s = ms(a.starts_at);
  const e = ms(a.ends_at);
  if (s == null) errs.push("inizio non valido");
  if (e == null) errs.push("fine non valida");
  if (s != null && e != null && e <= s) errs.push("la fine deve essere dopo l'inizio");
  if (s != null && e != null && e - s > 12 * 3600000) errs.push("durata superiore a 12 ore");
  if (a.kind !== "other" && !a.client_id && !a.group_id) errs.push("serve un cliente o un gruppo");
  if (a.client_id && a.group_id) errs.push("indicare cliente OPPURE gruppo, non entrambi");
  return errs;
}

export interface Conflict {
  a: string;
  b: string;
  overlapMinutes: number;
}

// Sovrapposizioni tra appuntamenti non annullati dello stesso trainer.
export function findConflicts(list: Appointment[]): Conflict[] {
  const live = list
    .filter((x) => x.status !== "cancelled")
    .map((x) => ({ id: x.id, s: ms(x.starts_at), e: ms(x.ends_at) }))
    .filter((x): x is { id: string; s: number; e: number } => x.s != null && x.e != null)
    .sort((p, q) => p.s - q.s);
  const out: Conflict[] = [];
  for (let i = 0; i < live.length; i++) {
    for (let j = i + 1; j < live.length; j++) {
      if (live[j].s >= live[i].e) break;
      const overlap = Math.min(live[i].e, live[j].e) - live[j].s;
      if (overlap > 0) out.push({ a: live[i].id, b: live[j].id, overlapMinutes: Math.round(overlap / 60000) });
    }
  }
  return out;
}

// Data locale (Europe/Rome) di un istante ISO, come YYYY-MM-DD.
export function localDay(iso: string, tz = "Europe/Rome"): string | null {
  const t = ms(iso);
  if (t == null) return null;
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(t));
}

export type AgendaItem =
  | { type: "appointment"; appointment: Appointment; workout: WorkoutRef | null }
  | { type: "workout"; workout: WorkoutRef };

// Unisce appuntamenti e allenamenti in un'unica lista SENZA duplicati:
//  - appuntamento collegato esplicitamente a un allenamento => una voce
//  - allenamento dello stesso cliente nello stesso giorno di un appuntamento "lesson" non collegato
//    => considerato lo stesso impegno (una voce), segnalato in `inferredLinks`
export function mergeAgenda(
  appointments: Appointment[],
  workouts: WorkoutRef[]
): { items: AgendaItem[]; inferredLinks: { appointmentId: string; workoutId: string }[] } {
  const items: AgendaItem[] = [];
  const inferred: { appointmentId: string; workoutId: string }[] = [];
  const usedWorkouts = new Set<string>();
  const wById = new Map(workouts.map((w) => [w.id, w]));

  const live = appointments.filter((a) => a.status !== "cancelled");
  for (const a of live) {
    let w: WorkoutRef | null = null;
    if (a.workout_assignment_id && wById.has(a.workout_assignment_id)) {
      w = wById.get(a.workout_assignment_id)!;
    } else if (a.kind === "lesson" && a.client_id) {
      const day = localDay(a.starts_at);
      const cand = workouts.filter((x) => x.client_id === a.client_id && x.date === day && !usedWorkouts.has(x.id));
      if (cand.length === 1) {
        w = cand[0];
        inferred.push({ appointmentId: a.id, workoutId: w.id });
      }
    }
    if (w) usedWorkouts.add(w.id);
    items.push({ type: "appointment", appointment: a, workout: w });
  }
  for (const w of workouts) if (!usedWorkouts.has(w.id)) items.push({ type: "workout", workout: w });
  return { items, inferredLinks: inferred };
}

// Lezioni da consumare: appuntamenti completati con pacchetto, non ancora registrati.
// Idempotente: se esiste gia' una voce per quell'appuntamento non ne propone un'altra.
export function lessonsToConsume(
  appointments: Appointment[],
  alreadyConsumedAppointmentIds: Set<string>
): { appointmentId: string; packageId: string; usedAt: string }[] {
  const out: { appointmentId: string; packageId: string; usedAt: string }[] = [];
  const seen = new Set<string>();
  for (const a of appointments) {
    if (a.status !== "completed" || !a.package_id) continue;
    if (a.kind !== "lesson" && a.kind !== "group") continue;
    if (alreadyConsumedAppointmentIds.has(a.id) || seen.has(a.id)) continue;
    const day = localDay(a.starts_at);
    if (!day) continue;
    seen.add(a.id);
    out.push({ appointmentId: a.id, packageId: a.package_id, usedAt: day });
  }
  return out;
}

export interface Reminder {
  kind: "appointment_tomorrow" | "package_expiring" | "payment_overdue";
  clientId: string | null;
  refId: string;
  dueDay: string;
  message: string;
}

// Promemoria PROPOSTI (nessun invio automatico: il trainer li vede e decide).
export function proposeReminders(input: {
  today: string;
  appointments: Appointment[];
  expiringPackages: { packageId: string; clientId: string; daysToExpiry: number | null }[];
  overduePaymentIds: { paymentId: string; clientId: string }[];
}): Reminder[] {
  const out: Reminder[] = [];
  for (const a of input.appointments) {
    if (a.status !== "scheduled") continue;
    const day = localDay(a.starts_at);
    if (!day) continue;
    if (daysBetween(input.today, day) === 1) {
      out.push({ kind: "appointment_tomorrow", clientId: a.client_id ?? null, refId: a.id, dueDay: day, message: "Appuntamento domani" });
    }
  }
  for (const p of input.expiringPackages) {
    if (p.daysToExpiry == null) continue;
    out.push({ kind: "package_expiring", clientId: p.clientId, refId: p.packageId, dueDay: input.today, message: p.daysToExpiry < 0 ? "Pacchetto scaduto" : `Pacchetto in scadenza tra ${p.daysToExpiry} giorni` });
  }
  for (const p of input.overduePaymentIds) {
    out.push({ kind: "payment_overdue", clientId: p.clientId, refId: p.paymentId, dueDay: input.today, message: "Pagamento in ritardo" });
  }
  return out;
}

export { parseDay };
