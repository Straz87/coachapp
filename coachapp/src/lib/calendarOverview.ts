// Indicatori del calendario trainer: sedute, appuntamenti, valutazioni e scadenze in un'unica mappa per giorno. Modulo PURO.
// Non duplica logiche: usa mergeAgenda (agenda.ts) per fondere appuntamenti/sedute e addDays/daysBetween (business.ts).
import { mergeAgenda, localDay, type Appointment, type WorkoutRef } from "./agenda";
import { addDays, daysBetween, parseDay } from "./business";

export type MarkerKind = "workout" | "appointment" | "assessment" | "deadline";
export type MarkerState = "done" | "planned" | "missed" | "cancelled" | "no_show" | "overdue" | "upcoming";

export interface Marker {
  kind: MarkerKind;
  day: string; // YYYY-MM-DD
  label: string;
  state: MarkerState;
  clientId: string | null;
  time?: string | null; // HH:MM per gli appuntamenti
}

export const KIND_ORDER: Record<MarkerKind, number> = { appointment: 0, workout: 1, assessment: 2, deadline: 3 };
export const KIND_TEXT: Record<MarkerKind, string> = { workout: "Seduta", appointment: "Appuntamento", assessment: "Valutazione", deadline: "Scadenza" };

export interface DeadlineInput { day: string; label: string; clientId: string | null; type: "client_expiry" | "package_expiry" | "package_low" | "payment_due" | "retest" }

const hhmm = (iso: string): string | null => {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  return new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(t));
};

export function buildMarkers(input: {
  today: string;
  workouts: (WorkoutRef & { completed?: boolean | null })[];
  appointments: Appointment[];
  assessments: { id: string; client_id: string; assessed_on: string; kind: string }[];
  deadlines: DeadlineInput[];
  nameOf?: (clientId: string | null) => string;
}): Marker[] {
  const name = input.nameOf ?? (() => "");
  const withName = (cid: string | null, text: string) => (cid && name(cid) ? `${name(cid)} · ${text}` : text);
  const out: Marker[] = [];
  const completedById = new Map(input.workouts.map((w) => [w.id, !!w.completed]));
  const { items } = mergeAgenda(input.appointments, input.workouts);
  for (const it of items) {
    if (it.type === "workout") {
      const w = it.workout;
      const done = completedById.get(w.id) === true;
      out.push({ kind: "workout", day: w.date, label: withName(w.client_id, w.title || "Allenamento"), state: done ? "done" : w.date < input.today ? "missed" : "planned", clientId: w.client_id });
    } else {
      const a = it.appointment;
      const day = localDay(a.starts_at);
      if (!day) continue;
      const state: MarkerState = a.status === "completed" ? "done" : a.status === "no_show" ? "no_show" : "planned";
      out.push({ kind: "appointment", day, label: withName(a.client_id ?? null, a.title || "Appuntamento"), state, clientId: a.client_id ?? null, time: hhmm(a.starts_at) });
    }
  }
  // Le sedute collegate a un appuntamento NON compaiono due volte: mergeAgenda restituisce una sola voce (l'appuntamento).
  for (const a of input.assessments) {
    if (parseDay(a.assessed_on) == null) continue;
    out.push({ kind: "assessment", day: a.assessed_on, label: withName(a.client_id, "Valutazione"), state: "done", clientId: a.client_id });
  }
  for (const d of input.deadlines) {
    if (parseDay(d.day) == null) continue;
    out.push({ kind: "deadline", day: d.day, label: withName(d.clientId, d.label), state: d.day < input.today ? "overdue" : "upcoming", clientId: d.clientId });
  }
  return out.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || (a.time || "").localeCompare(b.time || "")));
}

export function markersByDay(markers: Marker[]): Map<string, Marker[]> {
  const m = new Map<string, Marker[]>();
  for (const x of markers) (m.get(x.day) || m.set(x.day, []).get(x.day)!).push(x);
  return m;
}

// Griglia del mese (settimane da lunedi'): giorni fuori mese marcati.
export function monthGrid(ym: string): { day: string; inMonth: boolean }[][] {
  const first = `${ym}-01`;
  const t = parseDay(first);
  if (t == null) return [];
  const dow = (new Date(t).getUTCDay() + 6) % 7; // 0 = lunedi'
  const start = addDays(first, -dow)!;
  const weeks: { day: string; inMonth: boolean }[][] = [];
  for (let w = 0; w < 6; w++) {
    const row = Array.from({ length: 7 }, (_, i) => { const day = addDays(start, w * 7 + i)!; return { day, inMonth: day.startsWith(ym) }; });
    if (w >= 4 && !row.some((c) => c.inMonth)) break;
    weeks.push(row);
  }
  return weeks;
}

export const shiftMonth = (ym: string, delta: number): string => {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};

// Cose da gestire: scadenze gia' passate e impegni dei prossimi `horizon` giorni, senza duplicati.
export function attentionList(markers: Marker[], today: string, horizon = 14): Marker[] {
  return markers.filter((m) => {
    if (m.kind === "deadline") { const d = daysBetween(today, m.day); return d != null && d <= horizon; }
    if (m.kind === "workout" && m.state === "missed") return false; // gli allenamenti saltati sono nell'Analisi, non qui
    if (m.state === "done" || m.state === "no_show") return false;
    const d = daysBetween(today, m.day);
    return d != null && d >= 0 && d <= horizon;
  });
}
