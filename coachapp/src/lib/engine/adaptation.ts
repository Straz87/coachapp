// Monitoraggio e adattamento: confronta programmato vs eseguito e propone aggiustamenti MOTIVATI.
// Regole deterministiche con soglie minime di dati: sotto soglia non si suggerisce nulla ("dati insufficienti").
// Non modifica mai programmi gia' approvati: restituisce solo suggerimenti che il trainer applica (o ignora) a mano.

import { findMax, kgFromPct } from "@/lib/loadCalc";
import { testProgression, recordedWeights, type MaxRow, type PlannedVsDone, type SessionRecord, adherence } from "@/lib/analytics";
import type { MaxEntry } from "@/lib/loadCalc";
import { classifyPrescription, DIMENSIONS, type Dimension } from "@/lib/engine/taxonomy";
import { suggestVariantMove } from "@/lib/engine/library";
import { findMovement } from "@/lib/engine/taxonomy";
import { blockRef, compareExercise, readExerciseLog, rpeSummary, type ExerciseComparison } from "@/lib/exerciseLog";

export type Suggestion = {
  id: string;
  severity: "info" | "attenzione" | "azione";
  title: string;
  because: string[]; // evidenze numeriche dai dati registrati
  proposal: string; // cosa fare, in forma di proposta
};

export type AdaptationInput = {
  records: SessionRecord[]; // sedute dell'atleta (individuali e di gruppo) nel periodo di osservazione
  maxRows: MaxRow[];
  todayIso: string;
  fatigue?: number[]; // risposte di fatica registrate (0-10)
  // Se true, propone anche regressioni/progressioni dalle catene "proposta" della Exercise Library.
  // Default false: finche' il trainer non le convalida, il motore non le usa.
  useProposedLibrary?: boolean;
  thresholds?: Partial<AdaptationThresholds>;
};

const MIN_SESSIONS = 4; // sedute passate minime per giudicare l'aderenza
const MIN_SETS_FOR_LOAD = 6; // serie registrate minime per giudicare i carichi
// Soglie PROVVISORIE sui dati per esercizio: valori prudenti, da validare con il trainer (vedi MASTER_AUDIT_E_DECISIONI).
// Soglie sui dati per esercizio: decisioni 15-17 di MASTER_AUDIT_E_DECISIONI.md, NON approvate (stato "proposta").
// Sono configurabili: `suggestAdjustments({ thresholds })` sostituisce i valori senza toccare il codice.
export type AdaptationThresholds = {
  minExerciseSamples: number; // esercizi registrati minimi per proporre qualcosa
  rpeOverPlan: number; // punti RPE sopra il programmato (media)
  rpeUnderPlan: number; // punti RPE sotto il programmato (media, negativo)
  setCompletionLow: number; // completamento medio delle serie programmate (0-1)
  minVariantSessions: number; // sedute registrate dello stesso movimento per proporre regressione/progressione
  easyRepsMargin: number; // ripetizioni oltre il programmato in ogni serie
  variantShare: number; // quota di sedute (0-1) che deve mostrare il segnale
};
export const ADAPTATION_THRESHOLDS_STATUS: "proposta" | "validata" = "proposta";
export const DEFAULT_ADAPTATION_THRESHOLDS: AdaptationThresholds = {
  minExerciseSamples: 5,
  rpeOverPlan: 1,
  rpeUnderPlan: -1.5,
  setCompletionLow: 0.8,
  minVariantSessions: 3,
  easyRepsMargin: 3,
  variantShare: 0.6,
};

export type DimensionDistribution = { counts: Record<Dimension, number>; unclassified: number; total: number; sessionsWithStructure: number };

// Distribuzione delle prescrizioni STRUTTURATE delle sedute passate nelle tre dimensioni (regole di taxonomy.classifyPrescription).
export function dimensionDistribution(records: SessionRecord[], todayIso: string): DimensionDistribution {
  const counts: Record<Dimension, number> = { neurale: 0, muscolare: 0, metabolica: 0 };
  let unclassified = 0;
  let total = 0;
  let withStructure = 0;
  const SUPPORT = ["warm up", "warmup", "mobility", "cooldown", "defaticamento", "stretching", "nota per l'atleta"];
  const TIMED = ["amrap", "emom", "e2mom", "tabata", "fortime", "intervals"];
  for (const r of records) {
    if (r.date > todayIso) continue;
    let any = false;
    for (const b of r.blocks) {
      if (SUPPORT.includes((b.type || "").trim().toLowerCase())) continue; // il supporto non e' lavoro da classificare
      const rows = b.meta?.exercises || [];
      if (!rows.length) continue;
      any = true;
      // Un blocco a tempo (AMRAP/EMOM/For Time...) e' UN lavoro metabolico, non una riga per movimento.
      if (b.timer || rows.some((x) => TIMED.includes(x.scheme))) { total += 1; counts.metabolica += 1; continue; }
      for (const row of rows) {
        if (row.scheme === "approach") continue; // avvicinamento: preparazione, non stimolo
        total += 1;
        const c = classifyPrescription(row);
        if (c) counts[c.dimension] += 1; else unclassified += 1;
      }
    }
    if (any) withStructure += 1;
  }
  return { counts, unclassified, total, sessionsWithStructure: withStructure };
}

export function suggestAdjustments(input: AdaptationInput): Suggestion[] {
  const out: Suggestion[] = [];
  const { records, todayIso } = input;
  const T: AdaptationThresholds = { ...DEFAULT_ADAPTATION_THRESHOLDS, ...(input.thresholds || {}) };
  const past = records.filter((r) => r.date <= todayIso);
  const adh = adherence(past, todayIso);

  // 1) Aderenza
  if (adh.planned >= MIN_SESSIONS && adh.pct != null) {
    if (adh.pct < 60) out.push({ id: "adherence_low", severity: "azione", title: "Aderenza bassa: riduci il carico di lavoro programmato", because: [`${adh.done} sedute completate su ${adh.planned} (${adh.pct}%)`], proposal: "Riduci la frequenza o la durata delle sedute prima di aumentare l'intensita'; verifica con l'atleta giorni e orari disponibili." });
    else if (adh.pct >= 90) out.push({ id: "adherence_high", severity: "info", title: "Aderenza eccellente: puoi progredire", because: [`${adh.done}/${adh.planned} sedute completate (${adh.pct}%)`], proposal: "Se anche carichi e fatica sono in linea, passa al blocco successivo o aumenta una sola variabile (volume o intensita')." });
  } else {
    out.push({ id: "adherence_insufficient", severity: "info", title: "Dati insufficienti sull'aderenza", because: [`${adh.planned} ${adh.planned === 1 ? "seduta passata" : "sedute passate"} (servono almeno ${MIN_SESSIONS})`], proposal: "Nessun aggiustamento proposto: raccogli altre sedute." });
  }

  // 2) Fatica registrata
  const fat = (input.fatigue || []).filter((f) => f >= 0 && f <= 10);
  if (fat.length >= 3) {
    const avg = Math.round((fat.reduce((a, b) => a + b, 0) / fat.length) * 10) / 10;
    if (avg >= 7.5) out.push({ id: "fatigue_high", severity: "azione", title: "Fatica media alta: valuta uno scarico", because: [`Fatica media ${avg}/10 su ${fat.length} sedute registrate`], proposal: "Anticipa una settimana di scarico (serie x0,6 e intensita' ridotta) prima di proseguire." });
    else if (avg <= 3.5 && adh.pct != null && adh.pct >= 80) out.push({ id: "fatigue_low", severity: "info", title: "Fatica bassa con buona aderenza: margine per aumentare lo stimolo", because: [`Fatica media ${avg}/10 su ${fat.length} sedute`, `Aderenza ${adh.pct}%`], proposal: "Puoi aumentare una variabile (serie o %1RM di 2,5 punti) alla prossima settimana di carico." });
  }

  // 3) Carichi previsti vs utilizzati (solo esercizi con massimale e % programmata)
  const maxes: MaxEntry[] = input.maxRows.map((m) => ({ exercise_name: m.exercise_name, value_kg: m.value_kg, recorded_at: m.recorded_at }));
  let sets = 0;
  const diffs: number[] = [];
  // Registrazione PER ESERCIZIO (exerciseLog): attribuzione esatta anche nei blocchi con piu' esercizi.
  // Se un blocco ha registrazioni per esercizio, vince su quella a livello di blocco (niente doppio conteggio).
  const exComparisons: ExerciseComparison[] = [];
  const blocksWithExerciseLogs = new Set<string>();
  for (const r of past.filter((x) => x.completed)) {
    r.blocks.forEach((b, bi) => {
      for (const row of b.meta?.exercises || []) {
        if (!row.name.trim()) continue;
        const log = readExerciseLog(r.scores as unknown as Record<string, unknown> | null, blockRef(b, bi), row.id);
        if (!log) continue;
        blocksWithExerciseLogs.add(`${r.key}:${bi}`);
        const c = compareExercise(row, log, maxes);
        exComparisons.push(c);
        if (c.status === "skipped") continue;
        if (["forza", "weightlifting", "powerlifting"].includes(row.kind) && row.scheme !== "backoff" && row.scheme !== "approach") {
          for (const s of c.sets) {
            if (s.loadComparable && s.plannedKg && s.plannedKg > 0) {
              sets += 1;
              diffs.push(((s.actualKg as number) - s.plannedKg) / s.plannedKg * 100);
            }
          }
        }
      }
    });
  }
  for (const r of past.filter((x) => x.completed)) {
    r.blocks.forEach((b, bi) => {
      if (blocksWithExerciseLogs.has(`${r.key}:${bi}`)) return;
      const rows = (b.meta?.exercises || []).filter((x) => x.name.trim() && ["forza", "weightlifting", "powerlifting"].includes(x.kind) && x.scheme !== "backoff" && x.scheme !== "approach");
      // Il carico registrato si attribuisce a un esercizio solo se il blocco ne ha uno solo (altrimenti sarebbe ambiguo).
      if (rows.length !== 1) return;
      const row = rows[0];
      const pct = row.pct ? Number(String(row.pct).replace(",", ".")) : NaN;
      const max = findMax(maxes, row.name);
      if (!Number.isFinite(pct) || !max?.value_kg) return;
      const planned = kgFromPct(max.value_kg, pct);
      const w = recordedWeights(r, bi, b);
      if (!w.length || planned <= 0) return;
      const avg = w.reduce((x, y) => x + y, 0) / w.length;
      sets += w.length;
      diffs.push(((avg - planned) / planned) * 100);
    });
  }
  if (sets >= MIN_SETS_FOR_LOAD && diffs.length) {
    const avg = Math.round((diffs.reduce((a, b) => a + b, 0) / diffs.length) * 10) / 10;
    if (avg < -5) out.push({ id: "load_under", severity: "attenzione", title: "Carichi usati sotto quelli previsti", because: [`Scostamento medio ${avg}% su ${sets} serie registrate`], proposal: "Mantieni le percentuali attuali o riducile di 2,5 punti per una settimana: l'atleta non riesce a completare il carico programmato." });
    else if (avg > 5) out.push({ id: "load_over", severity: "attenzione", title: "Carichi usati sopra quelli previsti", because: [`Scostamento medio +${avg}% su ${sets} serie registrate`], proposal: "Verifica se il massimale registrato e' superato: un nuovo test aggiorna le percentuali." });
  } else if (past.some((r) => r.completed)) {
    out.push({ id: "load_insufficient", severity: "info", title: "Dati insufficienti sui carichi", because: [`${sets} serie registrate confrontabili (servono almeno ${MIN_SETS_FOR_LOAD})`], proposal: "Chiedi all'atleta di registrare i carichi usati, cosi' i confronti programmato/svolto diventano affidabili." });
  }

  // 3b) RPE e completamento delle serie, per esercizio (solo dati registrati; soglie PROVVISORIE da validare)
  const rpeSum = rpeSummary(exComparisons);
  if (rpeSum.nWithPlan >= T.minExerciseSamples && rpeSum.avgDelta != null) {
    if (rpeSum.avgDelta >= T.rpeOverPlan) out.push({ id: "rpe_over_plan", severity: "attenzione", title: "RPE registrato sopra quello programmato", because: [`Scostamento medio +${rpeSum.avgDelta} punti RPE su ${rpeSum.nWithPlan} esercizi con RPE programmato`, `RPE medio registrato ${rpeSum.avgRpe}`], proposal: "L'atleta percepisce il lavoro piu' duro del previsto: riduci di 2,5 punti %1RM o di una serie, oppure verifica recupero e sonno prima di aumentare." });
    else if (rpeSum.avgDelta <= T.rpeUnderPlan) out.push({ id: "rpe_under_plan", severity: "info", title: "RPE registrato sotto quello programmato", because: [`Scostamento medio ${rpeSum.avgDelta} punti RPE su ${rpeSum.nWithPlan} esercizi`], proposal: "Il lavoro e' percepito piu' facile del previsto: valuta di aumentare una sola variabile (carico o serie)." });
  } else if (exComparisons.some((c) => c.rpe != null)) {
    out.push({ id: "rpe_insufficient", severity: "info", title: "Dati RPE insufficienti per un confronto", because: [`${rpeSum.nWithPlan} esercizi con RPE registrato e programmato (servono almeno ${T.minExerciseSamples})`], proposal: "Indica l'RPE programmato negli esercizi e chiedi di registrare l'RPE: senza entrambi il confronto non e' possibile." });
  }
  const planned = exComparisons.filter((c) => c.setCompletion != null && c.status !== "skipped");
  if (planned.length >= T.minExerciseSamples) {
    const avgC = planned.reduce((a, c) => a + (c.setCompletion as number), 0) / planned.length;
    const skippedN = exComparisons.filter((c) => c.status === "skipped").length;
    if (avgC < T.setCompletionLow || skippedN >= 3) out.push({ id: "sets_incomplete", severity: "attenzione", title: "Molte serie programmate non completate", because: [`Completamento medio ${Math.round(avgC * 100)}% su ${planned.length} esercizi`, ...(skippedN ? [`${skippedN} esercizi saltati`] : [])], proposal: "Il volume programmato potrebbe essere eccessivo o poco adatto: rivedi serie/recuperi o chiedi all'atleta il motivo (note per esercizio)." });
  }

  // 3c) Regressione/progressione dalla Exercise Library (solo se abilitata dal trainer; sempre una PROPOSTA)
  if (input.useProposedLibrary) {
    const byMove = new Map<string, ExerciseComparison[]>();
    for (const c of exComparisons) {
      const m = findMovement(c.name);
      if (m && c.status !== "skipped" && c.sets.length > 0) byMove.set(m.id, [...(byMove.get(m.id) || []), c]);
    }
    for (const [mid, list] of byMove) {
      if (list.length < T.minVariantSessions) continue;
      const short = list.filter((c) => c.sets.filter((s) => s.repsDelta != null && s.repsDelta < 0).length > c.sets.length / 2).length;
      const over = list.filter((c) => c.sets.every((s) => s.repsDelta != null && s.repsDelta >= T.easyRepsMargin)).length;
      const signal = short / list.length >= T.variantShare ? "too_hard" : over / list.length >= T.variantShare ? "too_easy" : null;
      if (!signal) continue;
      const name = findMovement(list[0].name)!.name;
      for (const v of suggestVariantMove(mid, signal, { includeProposed: true })) {
        out.push({
          id: `variant_${signal}_${mid}_${v.chainId}`,
          severity: "info",
          title: signal === "too_hard" ? `${name}: valuta una regressione` : `${name}: valuta una progressione`,
          because: [signal === "too_hard" ? `Ripetizioni sotto il programmato in ${short} sedute su ${list.length}` : `Ripetizioni oltre il programmato di almeno ${T.easyRepsMargin} in ${over} sedute su ${list.length}`, "Catena della Exercise Library ancora in stato «proposta»: da validare"],
          proposal: `Passo adiacente: ${v.target.label}${v.target.inCatalog ? "" : " (fuori catalogo, solo indicazione)"}. Criterio suggerito: ${v.criterion.description}`,
        });
      }
    }
  }

  // 4) Test e massimali: stagnazione / progresso
  const series = testProgression(input.maxRows).filter((s) => s.metric === "kg" && s.count >= 3);
  for (const s of series) {
    const last3 = s.points.slice(-3).map((p) => p.value);
    const spanDays = Math.round((Date.parse(`${s.points[s.points.length - 1].date.slice(0, 10)}T00:00:00Z`) - Date.parse(`${s.points[s.points.length - 3].date.slice(0, 10)}T00:00:00Z`)) / 86400000);
    if (spanDays >= 21 && last3[2] <= last3[0] && adh.pct != null && adh.pct >= 75) out.push({ id: `stall_${s.name}`, severity: "attenzione", title: `${s.name}: massimale fermo`, because: [`Ultimi 3 test: ${last3.join(" → ")} kg in ${spanDays} giorni`, `Aderenza ${adh.pct}%`], proposal: "Con buona aderenza il massimale non cresce: cambia stimolo (variante, volume o frequenza sul pattern) invece di aumentare solo il carico." });
    else if (last3[2] > last3[0]) out.push({ id: `gain_${s.name}`, severity: "info", title: `${s.name}: massimale in crescita`, because: [`Ultimi 3 test: ${last3.join(" → ")} kg`], proposal: "Aggiorna le percentuali del prossimo blocco sul nuovo massimale." });
  }

  // 5) Equilibrio delle dimensioni (solo da prescrizioni strutturate)
  const dist = dimensionDistribution(past, todayIso);
  const classified = DIMENSIONS.reduce((a, d) => a + dist.counts[d], 0);
  if (classified >= 8) {
    for (const d of DIMENSIONS) {
      const share = Math.round((dist.counts[d] / classified) * 100);
      if (share === 0) out.push({ id: `dim_missing_${d}`, severity: "info", title: `Nessun lavoro ${d} nel periodo`, because: [`${classified} prescrizioni classificabili: 0 ${d}`], proposal: `Se coerente con l'obiettivo, inserisci almeno una seduta con enfasi ${d}.` });
    }
  }
  return out;
}

export type { PlannedVsDone };
