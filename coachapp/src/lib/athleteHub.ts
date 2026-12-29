// Area personale atleta: promemoria, programma della settimana, storico. Modulo PURO.
// Non ricalcola nulla: riusa buildRecords/adherence (analytics), daysBetween/addDays (business), localDay (agenda), dueRetests (assessment).
import { adherence, mondayOf, type SessionRecord } from "./analytics";
import { addDays, daysBetween } from "./business";
import { localDay, type Appointment } from "./agenda";

// Cosa vede l'atleta. Le tabelle 033/034 hanno gia' policy di SOLA LETTURA per l'atleta sui propri dati; qui si decide cosa mostrare.
// DECISIONE 26 (non approvata): i pacchetti sono nascosti di default finche' il trainer non li autorizza.
export const ATHLETE_VISIBILITY = {
  packages: false, // lezioni residue e scadenza del pacchetto
  payments: false, // importi e pagamenti: mai mostrati all'atleta in questo blocco
  assessments: true, // valutazioni proprie, sola lettura
  appointments: true, // propri appuntamenti, sola lettura
} as const;
export type AthleteVisibility = { packages: boolean; payments: boolean; assessments: boolean; appointments: boolean };

export interface AthleteReminder { id: string; tone: "info" | "warn"; text: string; href: string }
const dateIt = (d: string) => d.split("-").reverse().slice(0, 2).join("/");
const timeIt = (iso: string) => new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));

// Promemoria calcolati in app (nessun invio, nessun servizio esterno). Sono indicazioni per l'atleta, non notifiche push.
export function buildAthleteReminders(input: {
  today: string;
  records: SessionRecord[];
  appointments: Pick<Appointment, "id" | "status" | "starts_at" | "kind" | "title">[];
  package: { remaining: number | null; daysToExpiry: number | null } | null;
  retestsDue: number;
  expiryDate: string | null;
  visibility?: AthleteVisibility;
}): AthleteReminder[] {
  const v = input.visibility ?? ATHLETE_VISIBILITY;
  const { today } = input;
  const out: AthleteReminder[] = [];

  const todays = input.records.filter((r) => r.date === today && !r.completed);
  if (todays.length) out.push({ id: "today", tone: "info", text: `Oggi in programma: ${todays.map((r) => r.title || "allenamento").join(", ")}`, href: `/cliente/allenamento/${today}` });

  const missed = input.records.filter((r) => !r.completed && r.date < today && (daysBetween(r.date, today) ?? 99) <= 3).sort((a, b) => (a.date < b.date ? 1 : -1))[0];
  if (missed) out.push({ id: "missed", tone: "warn", text: `Seduta del ${dateIt(missed.date)} non registrata: se l'hai fatta, segna i risultati`, href: `/cliente/allenamento/${missed.date}` });

  if (v.appointments) {
    for (const a of input.appointments) {
      if (a.status !== "scheduled") continue;
      const d = localDay(a.starts_at);
      const diff = d ? daysBetween(today, d) : null;
      if (d && diff != null && diff >= 0 && diff <= 2) out.push({ id: `appt-${a.id}`, tone: "info", text: `Appuntamento ${diff === 0 ? "oggi" : diff === 1 ? "domani" : `il ${dateIt(d)}`} alle ${timeIt(a.starts_at)}${a.title ? ` · ${a.title}` : ""}`, href: "/cliente/calendario" });
    }
  }
  if (v.packages && input.package) {
    const p = input.package;
    if (p.remaining != null && p.remaining <= 2) out.push({ id: "lessons", tone: "warn", text: p.remaining === 0 ? "Hai finito le lezioni del pacchetto" : `Ti restano ${p.remaining} lezioni`, href: "/cliente" });
    if (p.daysToExpiry != null && p.daysToExpiry >= 0 && p.daysToExpiry <= 14) out.push({ id: "pkg-exp", tone: "warn", text: `Il pacchetto scade tra ${p.daysToExpiry} giorni`, href: "/cliente" });
  }
  if (v.assessments && input.retestsDue > 0) out.push({ id: "retest", tone: "info", text: `${input.retestsDue} test da ripetere (proposta del sistema, decide il trainer)`, href: "/cliente/valutazioni" });
  const d = input.expiryDate ? daysBetween(today, input.expiryDate) : null;
  if (d != null && d >= 0 && d <= 14) out.push({ id: "expiry", tone: "warn", text: `Il tuo abbonamento scade il ${dateIt(input.expiryDate!)}`, href: "/cliente" });

  const next7 = input.records.some((r) => r.date >= today && r.date <= addDays(today, 7)!);
  if (!next7) out.push({ id: "nothing", tone: "info", text: "Nessuna seduta programmata nei prossimi 7 giorni: scrivi al tuo trainer", href: "/cliente/chat" });
  return out;
}

export interface WeekDay { day: string; isToday: boolean; sessions: { key: string; title: string; completed: boolean; past: boolean }[] }
export function weekPlan(records: SessionRecord[], today: string): WeekDay[] {
  const start = mondayOf(today);
  return Array.from({ length: 7 }, (_, i) => {
    const day = addDays(start, i)!;
    return { day, isToday: day === today, sessions: records.filter((r) => r.date === day).map((r) => ({ key: r.key, title: r.title || "Allenamento", completed: r.completed, past: day < today })) };
  });
}

export const STATS_WINDOW_DAYS = 28;
export function athleteStats(records: SessionRecord[], today: string) {
  const from = addDays(today, -STATS_WINDOW_DAYS)!;
  const recent = records.filter((r) => r.date >= from && r.date <= today);
  const a = adherence(recent, today);
  const done = records.filter((r) => r.completed);
  return { planned: a.planned, done: a.done, pct: a.pct, totalCompleted: done.length, lastCompletedOn: done.map((r) => r.completedOn || r.date).sort().slice(-1)[0] ?? null };
}

export interface HistoryRow { key: string; date: string; title: string; completedOn: string | null; source: "individuale" | "gruppo"; href: string }
export function completedHistory(records: SessionRecord[], limit = 60): HistoryRow[] {
  return records.filter((r) => r.completed).sort((a, b) => ((b.completedOn || b.date) > (a.completedOn || a.date) ? 1 : -1)).slice(0, limit)
    .map((r) => ({ key: r.key, date: r.date, title: r.title || "Allenamento", completedOn: r.completedOn ?? null, source: r.source, href: `/cliente/allenamento/${r.date}` }));
}
