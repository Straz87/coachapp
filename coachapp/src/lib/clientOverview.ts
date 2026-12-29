// Riepilogo operativo della scheda cliente. Modulo PURO: compone indicatori da dati gia' calcolati dagli altri moduli
// (analytics.adherence, assessment, business). Non ricalcola nulla e non emette giudizi: segnala dati mancanti e scadenze.
import { adherence, type SessionRecord } from "./analytics";
import { addDays, daysBetween, type ClientCommercialSummary } from "./business";

export type Tone = "ok" | "warn" | "info" | "na";
export interface OverviewItem { id: string; label: string; value: string; note?: string; tone: Tone; anchor: string }

export const CLIENT_SECTIONS: { id: string; label: string }[] = [
  { id: "panoramica", label: "Panoramica" },
  { id: "allenamenti", label: "Allenamenti" },
  { id: "storico-esercizi", label: "Storico esercizi" },
  { id: "valutazioni", label: "Valutazioni" },
  { id: "suggerimenti", label: "Suggerimenti" },
  { id: "feedback", label: "Feedback" },
  { id: "pacchetti", label: "Pacchetti" },
  { id: "anagrafica", label: "Anagrafica" },
];

export const ADHERENCE_WINDOW_DAYS = 28;
const dateIt = (d: string) => d.split("-").reverse().slice(0, 2).join("/");

export function buildClientOverview(input: {
  today: string;
  records: SessionRecord[];
  assessments: { available: boolean; count: number; lastOn: string | null; dueRetests: number };
  expiryDate: string | null;
  commercial: { available: boolean; summary: ClientCommercialSummary | null };
  loggedExercises: number;
}): OverviewItem[] {
  const { today } = input;
  const out: OverviewItem[] = [];

  const from = addDays(today, -ADHERENCE_WINDOW_DAYS)!;
  const recent = input.records.filter((r) => r.date >= from && r.date <= today);
  const a = adherence(recent, today);
  out.push(a.planned === 0
    ? { id: "adherence", label: "Allenamenti (ultime 4 sett.)", value: "Nessuna seduta", tone: "na", anchor: "allenamenti" }
    : { id: "adherence", label: "Allenamenti (ultime 4 sett.)", value: `${a.done}/${a.planned}`, note: `${a.pct}% completate`, tone: "info", anchor: "allenamenti" });

  const next = input.records.filter((r) => r.date >= today && !r.completed).sort((x, y) => (x.date < y.date ? -1 : 1))[0];
  out.push(next
    ? { id: "next", label: "Prossima seduta", value: dateIt(next.date), note: next.title || undefined, tone: "ok", anchor: "allenamenti" }
    : { id: "next", label: "Prossima seduta", value: "Non programmata", tone: "warn", anchor: "allenamenti" });

  const as = input.assessments;
  out.push(!as.available
    ? { id: "assessments", label: "Valutazioni", value: "Non attive", note: "serve la migrazione 034", tone: "na", anchor: "valutazioni" }
    : as.count === 0
      ? { id: "assessments", label: "Valutazioni", value: "Nessuna", note: "valutazione iniziale mancante", tone: "warn", anchor: "valutazioni" }
      : { id: "assessments", label: "Valutazioni", value: `Ultima ${dateIt(as.lastOn!)}`, note: as.dueRetests ? `${as.dueRetests} test da ripetere (soglia proposta)` : `${as.count} registrate`, tone: as.dueRetests ? "warn" : "ok", anchor: "valutazioni" });

  out.push({ id: "exercise_logs", label: "Esercizi registrati", value: input.loggedExercises ? String(input.loggedExercises) : "—", note: input.loggedExercises ? "con dati per esercizio" : "nessuna registrazione per esercizio", tone: input.loggedExercises ? "info" : "na", anchor: "storico-esercizi" });

  const d = input.expiryDate ? daysBetween(today, input.expiryDate) : null;
  out.push(d == null
    ? { id: "expiry", label: "Scadenza abbonamento", value: "Non indicata", tone: "na", anchor: "anagrafica" }
    : d < 0 ? { id: "expiry", label: "Scadenza abbonamento", value: dateIt(input.expiryDate!), note: `scaduto da ${-d} giorni`, tone: "warn", anchor: "anagrafica" }
    : { id: "expiry", label: "Scadenza abbonamento", value: dateIt(input.expiryDate!), note: `tra ${d} giorni`, tone: d <= 14 ? "warn" : "ok", anchor: "anagrafica" });

  const c = input.commercial;
  out.push(!c.available || !c.summary
    ? { id: "package", label: "Pacchetto lezioni", value: "Non attivo", note: "serve la migrazione 033", tone: "na", anchor: "pacchetti" }
    : { id: "package", label: "Pacchetto lezioni", value: c.summary.activePackages ? `${c.summary.lessonsRemaining} lezioni residue` : "Nessun pacchetto attivo", note: c.summary.outstanding > 0 ? `da incassare ${c.summary.outstanding.toLocaleString("it-IT", { style: "currency", currency: "EUR" })}` : undefined, tone: c.summary.needsRenewal || c.summary.outstanding > 0 ? "warn" : "ok", anchor: "pacchetti" });

  return out;
}
