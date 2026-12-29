// Analisi di programmazione ed esecuzione: aderenza, volume, intensita', progressione dei carichi,
// risultati dei WOD e differenza tra lavoro programmato e svolto. Funzioni pure sui dati gia' caricati:
// nessun accesso al database, quindi testabili.

import {
  Block,
  ClientScores,
  displayScoreValue,
  getBlockScores,
  numericScoreValue,
  readClientScoreEntry,
  scoreLabel,
} from "@/lib/workoutTypes";
import { findMax, kgFromPct, MaxEntry, normalizeName, parsePct } from "@/lib/loadCalc";
import { domainFromActivity, type DomainKey } from "@/lib/domains";
import { romeDate } from "@/lib/dashboardKpi";

// Una seduta di UN atleta (individuale oppure la seduta del gruppo a cui partecipa).
export type SessionRecord = {
  key: string;
  athleteId: string;
  athleteName: string;
  source: "individuale" | "gruppo";
  groupId: string | null;
  date: string; // YYYY-MM-DD
  title: string;
  blocks: Block[];
  completed: boolean;
  scores: ClientScores | null;
  // Data effettiva di completamento (Europe/Rome, da completed_at). Se assente su una seduta completata
  // si ripiega sulla data programmata e `legacyDate` e' true.
  completedOn?: string | null;
  legacyDate?: boolean;
  workoutId?: string; // id della seduta di gruppo (solo source = gruppo)
};

const pad = (n: number) => String(n).padStart(2, "0");

export function mondayOf(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7; // 0 = lunedi'
  d.setUTCDate(d.getUTCDate() - dow);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export function monthOf(iso: string): string {
  return iso.slice(0, 7);
}

// ---------- Aderenza -------------------------------------------------------------------------
// Le sedute future non contano: "previste" = sedute con data <= oggi.
export type Adherence = { planned: number; done: number; pct: number | null };

export function adherence(records: SessionRecord[], todayIso: string): Adherence {
  const due = records.filter((r) => r.date <= todayIso);
  const done = due.filter((r) => r.completed).length;
  return { planned: due.length, done, pct: due.length ? Math.round((done / due.length) * 100) : null };
}

export function adherenceBy(records: SessionRecord[], todayIso: string, unit: "week" | "month"): (Adherence & { period: string })[] {
  const groups = new Map<string, SessionRecord[]>();
  for (const r of records) {
    if (r.date > todayIso) continue;
    const k = unit === "week" ? mondayOf(r.date) : monthOf(r.date);
    (groups.get(k) || groups.set(k, []).get(k)!).push(r);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([period, recs]) => ({ period, ...adherence(recs, todayIso) }));
}

// ---------- Numeri nelle prescrizioni ----------------------------------------------------------
export function firstNumber(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const m = String(raw).match(/(\d+(?:[.,]\d+)?)/);
  return m ? Number(m[1].replace(",", ".")) : null;
}

// "5" -> 5 ; "8-10" -> 8 ; "2+2+2" (cluster) -> 6
export function repsPerSet(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const s = String(raw);
  if (s.includes("+")) {
    const parts = s.split("+").map((p) => firstNumber(p)).filter((n): n is number => n != null);
    return parts.length ? parts.reduce((a, b) => a + b, 0) : null;
  }
  return firstNumber(s);
}

// ---------- Volume e intensita' --------------------------------------------------------------
export type ExerciseVolume = {
  name: string;
  plannedSets: number;
  plannedReps: number | null;
  plannedTonnage: number | null; // kg totali programmati (sets x reps x kg)
  doneSets: number;
  doneTonnage: number | null; // kg totali svolti (solo se un unico esercizio di forza nel blocco)
  intensityPct: number | null; // % 1RM programmata
  doneIntensityPct: number | null; // % 1RM effettiva: carichi registrati / massimale registrato dell'atleta (se noto)
};

export type SessionVolume = {
  doneIntensityPct: number | null; // media delle % effettive (solo esercizi con carico registrato e 1RM noto)
  doneIntensitySets: number; // serie su cui e' calcolata l'intensita' effettiva
  plannedSets: number;
  doneSets: number;
  plannedTonnage: number | null;
  doneTonnage: number | null;
  intensityPct: number | null; // media delle % programmate
  exercises: ExerciseVolume[];
};

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

// Serie registrate dall'atleta per il primo punteggio "peso" del blocco: i valori numerici non vuoti.
export function recordedWeights(rec: SessionRecord, blockIndex: number, block: Block): number[] {
  const scores = getBlockScores(block);
  const si = scores.findIndex((s) => s.type === "peso");
  if (si < 0) return [];
  const entry = readClientScoreEntry(rec.scores, blockIndex, si);
  if (!entry) return [];
  return entry.values
    .map((v) => Number(String(v).replace(",", ".")))
    .filter((n) => Number.isFinite(n) && n > 0);
}

export function sessionVolume(rec: SessionRecord, maxes: MaxEntry[]): SessionVolume {
  const exercises: ExerciseVolume[] = [];
  const pcts: number[] = [];
  const donePcts: number[] = [];
  let doneIntensitySets = 0;
  let plannedSets = 0;
  let doneSets = 0;
  let plannedTon: number[] = [];
  let doneTon: number[] = [];

  rec.blocks.forEach((b, bi) => {
    // Riscaldamento, mobilita' e defaticamento non sono lavoro programmato (serie di avvicinamento incluse).
    if (["warm up", "warmup", "mobility", "cooldown", "defaticamento", "stretching"].includes((b.type || "").trim().toLowerCase())) return;
    const rows = (b.meta?.exercises || []).filter((r) => r.name.trim());
    const weights = recordedWeights(rec, bi, b);
    // Serie programmate dal punteggio "peso" del blocco (sets) se non ci sono righe strutturate.
    const scoreSets = getBlockScores(b).filter((s) => s.type === "peso").reduce((a, s) => a + Math.max(1, s.sets || 1), 0);
    // Le serie programmate si confrontano con quelle registrate SOLO se il blocco chiede un carico (punteggio "peso"):
    // un esercizio a corpo libero o a tenuta non puo' mai avere "serie registrate" in kg e falserebbe il rapporto programmato/svolto.
    const hasLoadScore = getBlockScores(b).some((s) => s.type === "peso");
    const strengthRows = hasLoadScore ? rows.filter((r) => ["forza", "weightlifting", "powerlifting"].includes(r.kind) && r.sets.trim()) : [];

    if (strengthRows.length > 0) {
      for (const r of strengthRows) {
        const sets = firstNumber(r.sets) ?? 0;
        const reps = repsPerSet(r.reps);
        const pct = parsePct(r.pct);
        const max = pct != null ? findMax(maxes, r.name) : null;
        const kg = firstNumber(r.load) ?? (pct != null && max?.value_kg ? kgFromPct(max.value_kg, pct) : null);
        const planned = reps != null && kg != null ? sets * reps * kg : null;
        if (pct != null) pcts.push(pct);
        // Il peso registrato si attribuisce all'esercizio solo se il blocco ne ha uno solo di forza.
        const attributable = strengthRows.length === 1;
        const done = attributable && weights.length > 0 && reps != null ? sum(weights.map((w) => w * reps)) : null;
        // Intensita' effettiva: mai inventata, solo carichi registrati e massimale realmente presente.
        const refMax = attributable && weights.length > 0 ? findMax(maxes, r.name) : null;
        let doneInt: number | null = null;
        if (refMax?.value_kg && refMax.value_kg > 0) {
          doneInt = Math.round(sum(weights.map((w) => (w / refMax.value_kg!) * 100)) / weights.length);
          donePcts.push(...weights.map((w) => (w / refMax.value_kg!) * 100));
          doneIntensitySets += weights.length;
        }
        exercises.push({
          doneIntensityPct: doneInt,
          name: r.name.trim(),
          plannedSets: sets,
          plannedReps: reps != null ? sets * reps : null,
          plannedTonnage: planned,
          doneSets: attributable ? weights.length : 0,
          doneTonnage: done,
          intensityPct: pct,
        });
        plannedSets += sets;
        if (attributable) doneSets += weights.length;
        if (planned != null) plannedTon.push(planned);
        if (done != null) doneTon.push(done);
      }
    } else if (scoreSets > 0) {
      plannedSets += scoreSets;
      doneSets += weights.length;
    }
  });

  return {
    plannedSets,
    doneSets,
    plannedTonnage: plannedTon.length ? sum(plannedTon) : null,
    doneTonnage: doneTon.length ? sum(doneTon) : null,
    intensityPct: pcts.length ? Math.round(sum(pcts) / pcts.length) : null,
    doneIntensityPct: donePcts.length ? Math.round(sum(donePcts) / donePcts.length) : null,
    doneIntensitySets,
    exercises,
  };
}

// ---------- Frequenza --------------------------------------------------------------------------
// Conta per data EFFETTIVA di completamento (completedOn), non per data programmata.
const doneOn = (r: SessionRecord) => r.completedOn ?? r.date;
export function frequencyPerWeek(records: SessionRecord[], todayIso: string): number | null {
  const done = records.filter((r) => r.completed && doneOn(r) <= todayIso);
  if (done.length === 0) return null;
  const weeks = new Set(done.map((r) => mondayOf(doneOn(r)))).size;
  return Math.round((done.length / weeks) * 10) / 10;
}

// Sedute completate in [from, to] per data effettiva di completamento.
export function completedInRange(records: SessionRecord[], from: string, to: string): number {
  return records.filter((r) => r.completed && doneOn(r) >= from && doneOn(r) <= to).length;
}

// Completamenti per settimana (data effettiva), solo settimane con dati nel periodo richiesto: serve per il grafico di costanza.
export function completedPerWeek(records: SessionRecord[], from: string, to: string): { period: string; done: number }[] {
  const m = new Map<string, number>();
  for (const r of records) {
    if (!r.completed) continue;
    const d = doneOn(r);
    if (d < from || d > to) continue;
    const k = mondayOf(d);
    m.set(k, (m.get(k) || 0) + 1);
  }
  return [...m.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([period, done]) => ({ period, done }));
}

// ---------- Progressione dei carichi -----------------------------------------------------------
export type ProgressPoint = { date: string; kg: number };
export type ExerciseProgression = { name: string; points: ProgressPoint[]; first: number; last: number; best: number; delta: number };

function blockExerciseNames(b: Block): string[] {
  const names = new Set<string>();
  if (b.exerciseName && b.exerciseName.trim()) names.add(b.exerciseName.trim());
  (b.meta?.exercises || []).forEach((r) => r.name.trim() && names.add(r.name.trim()));
  return [...names];
}

// Miglior carico registrato per esercizio e data (solo punteggi "peso", solo sedute completate o con valori).
export function loadProgression(records: SessionRecord[]): ExerciseProgression[] {
  const byEx = new Map<string, { label: string; byDate: Map<string, number> }>();
  for (const rec of records) {
    rec.blocks.forEach((b, bi) => {
      const names = blockExerciseNames(b);
      // Con piu' esercizi nello stesso blocco il carico e' ambiguo: si usa solo il nome del blocco (exerciseName).
      const name = b.exerciseName?.trim() || (names.length === 1 ? names[0] : null);
      if (!name) return;
      const w = recordedWeights(rec, bi, b);
      if (w.length === 0) return;
      const k = normalizeName(name);
      const item = byEx.get(k) || { label: name, byDate: new Map<string, number>() };
      item.byDate.set(rec.date, Math.max(item.byDate.get(rec.date) ?? 0, ...w));
      byEx.set(k, item);
    });
  }
  return [...byEx.values()]
    .map(({ label, byDate }) => {
      const points = [...byDate.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([date, kg]) => ({ date, kg }));
      const first = points[0].kg;
      const last = points[points.length - 1].kg;
      return { name: label, points, first, last, best: Math.max(...points.map((p) => p.kg)), delta: Math.round((last - first) * 10) / 10 };
    })
    .sort((a, b) => b.points.length - a.points.length || a.name.localeCompare(b.name));
}

// Storico dei massimali (client_maxes): variazione tra la prima e l'ultima registrazione.
export function maxesProgression(rows: { exercise_name: string; value_kg: number | null; recorded_at: string }[]) {
  const by = new Map<string, { name: string; list: { at: string; kg: number }[] }>();
  for (const r of rows) {
    if (r.value_kg == null || r.value_kg <= 0) continue;
    const k = normalizeName(r.exercise_name);
    const item = by.get(k) || { name: r.exercise_name, list: [] };
    item.list.push({ at: r.recorded_at, kg: r.value_kg });
    by.set(k, item);
  }
  return [...by.values()].map(({ name, list }) => {
    const s = [...list].sort((a, b) => (a.at < b.at ? -1 : 1));
    return { name, first: s[0].kg, last: s[s.length - 1].kg, delta: Math.round((s[s.length - 1].kg - s[0].kg) * 10) / 10, count: s.length };
  });
}

// Test e massimali da client_maxes rispettando categoria e tipo di misura realmente salvato:
//  kg (Strength/Weightlifting 1RM), tempo in secondi (Monostructural, meglio = piu' basso), ripetizioni (Gymnastics max unbroken).
// Nessuna interpolazione: ogni punto e' una registrazione reale. Registrazioni senza valore per la misura vengono ignorate.
export type MaxRow = { exercise_name: string; value_kg: number | null; time_seconds?: number | null; reps?: number | null; category?: string | null; recorded_at: string };
export type TestMetric = "kg" | "time" | "reps";
export type TestSeries = { name: string; category: string; metric: TestMetric; points: { date: string; value: number }[]; first: number; last: number; best: number; delta: number; count: number; lowerIsBetter: boolean };

export const TEST_CATEGORY_LABELS: Record<string, string> = {
  strength: "Strength (1RM)",
  weightlifting: "Weightlifting (1RM)",
  monostructural: "Endurance / Monostructural (tempo)",
  gymnastics: "Gymnastics (max unbroken)",
  altro: "Altri massimali",
};

export function testProgression(rows: MaxRow[]): TestSeries[] {
  const by = new Map<string, { name: string; category: string; metric: TestMetric; pts: { date: string; value: number }[] }>();
  for (const r of rows) {
    let metric: TestMetric | null = null;
    let value: number | null = null;
    if (r.value_kg != null && r.value_kg > 0) { metric = "kg"; value = r.value_kg; }
    else if (r.time_seconds != null && r.time_seconds > 0) { metric = "time"; value = r.time_seconds; }
    else if (r.reps != null && r.reps > 0) { metric = "reps"; value = r.reps; }
    if (!metric || value == null) continue;
    const category = r.category || "altro";
    const k = `${category}|${normalizeName(r.exercise_name)}|${metric}`;
    const item = by.get(k) || { name: r.exercise_name, category, metric, pts: [] };
    item.pts.push({ date: r.recorded_at, value });
    by.set(k, item);
  }
  return [...by.values()]
    .map(({ name, category, metric, pts }) => {
      const points = [...pts].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
      const lowerIsBetter = metric === "time";
      const values = points.map((p) => p.value);
      const first = values[0];
      const last = values[values.length - 1];
      return { name, category, metric, points, first, last, best: lowerIsBetter ? Math.min(...values) : Math.max(...values), delta: Math.round((last - first) * 10) / 10, count: points.length, lowerIsBetter };
    })
    .sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
}

export function formatTestValue(metric: TestMetric, v: number): string {
  if (metric === "time") {
    const h = Math.floor(v / 3600);
    const m = Math.floor((v % 3600) / 60);
    const s = Math.round(v % 60);
    return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
  }
  return metric === "kg" ? `${v} kg` : `${v} rip.`;
}

// ---------- WOD e lavori metabolici --------------------------------------------------------------
const WOD_SCORE_TYPES = ["for_time", "amrap", "amrap_rep", "reps", "calorie", "distanza", "watt"];

export type WodResult = { date: string; athleteName: string; title: string; blockType: string; scoreType: string; label: string; value: string; target: string; rx: boolean };

export function wodResults(records: SessionRecord[]): WodResult[] {
  const out: WodResult[] = [];
  for (const rec of records) {
    rec.blocks.forEach((b, bi) => {
      getBlockScores(b).forEach((sc, si) => {
        if (!WOD_SCORE_TYPES.includes(sc.type)) return;
        const entry = readClientScoreEntry(rec.scores, bi, si);
        if (!entry) return;
        const value = displayScoreValue(entry, sc.aggregation, sc.type);
        if (!value) return;
        out.push({ date: rec.date, athleteName: rec.athleteName, title: rec.title, blockType: b.type, scoreType: sc.type, label: scoreLabel(sc.type), value, target: sc.target || "", rx: entry.rx });
      });
    });
  }
  return out.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

// Valore numerico di un risultato (per confrontare nel tempo). Tempi "mm:ss" -> secondi.
export function wodNumeric(r: WodResult): number | null {
  if (r.scoreType === "for_time") {
    const m = r.value.match(/(\d+):(\d{1,2})/);
    if (m) return Number(m[1]) * 60 + Number(m[2]);
  }
  return numericScoreValue({ values: [r.value], rx: r.rx }, "elenco", r.scoreType);
}

// WOD ripetuti: stesso titolo e stesso tipo di punteggio con almeno 2 risultati NUMERICI confrontabili.
// Si confrontano solo risultati omogenei (stesso scoreType): niente conversioni inventate.
export type WodTrend = { title: string; label: string; scoreType: string; points: { date: string; value: number; display: string }[]; first: number; last: number; best: number; lowerIsBetter: boolean; improved: boolean | null };
export function wodTrends(results: WodResult[]): WodTrend[] {
  const by = new Map<string, WodResult[]>();
  for (const r of results) {
    const k = `${normalizeName(r.title)}|${r.scoreType}`;
    (by.get(k) || by.set(k, []).get(k)!).push(r);
  }
  const out: WodTrend[] = [];
  for (const list of by.values()) {
    const pts = list
      .map((r) => ({ date: r.date, value: wodNumeric(r), display: r.value }))
      .filter((p): p is { date: string; value: number; display: string } => p.value != null)
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    if (pts.length < 2) continue;
    const lowerIsBetter = list[0].scoreType === "for_time";
    const vals = pts.map((p) => p.value);
    const first = vals[0];
    const last = vals[vals.length - 1];
    out.push({
      title: list[0].title, label: list[0].label, scoreType: list[0].scoreType, points: pts,
      first, last, best: lowerIsBetter ? Math.min(...vals) : Math.max(...vals), lowerIsBetter,
      improved: last === first ? null : lowerIsBetter ? last < first : last > first,
    });
  }
  return out.sort((a, b) => b.points.length - a.points.length || a.title.localeCompare(b.title));
}

// ---------- Lavoro per disciplina ----------------------------------------------------------------
// Usa SOLO il tipo di blocco gia' salvato nelle schede (Strength, Weightlifting, Powerlifting, Ginnastica, Endurance, Metcon, WOD).
// I blocchi di supporto (riscaldamento, mobilita', defaticamento, note, skills, movemax) non sono assegnati a nessuna disciplina.
// Non esiste invece alcuna informazione per classificare il lavoro in neurale/muscolare/metabolico: vedi docs/limiti.
const SUPPORT_BLOCKS = ["warm up", "skills", "il movemax del giorno", "mobility", "cooldown", "altro", "nota per l'atleta", "bodybuilding"];
export type DisciplineRow = { key: DomainKey; blocksPlanned: number; blocksDone: number; sessions: number };
export type DisciplineWork = { rows: DisciplineRow[]; multiSessions: number; sessionsWithDiscipline: number; unclassifiedBlocks: number };

export function disciplineWork(records: SessionRecord[], todayIso: string): DisciplineWork {
  const acc = new Map<DomainKey, { planned: number; done: number; sessions: Set<string> }>();
  let multi = 0;
  let withDisc = 0;
  let unclassified = 0;
  for (const rec of records) {
    if (rec.date > todayIso) continue;
    const here = new Set<DomainKey>();
    for (const b of rec.blocks) {
      const t = (b.type || "").trim().toLowerCase();
      if (SUPPORT_BLOCKS.includes(t)) {
        if (t === "bodybuilding" || t === "skills") unclassified += 1; // esistono ma non hanno una disciplina univoca
        continue;
      }
      const k = domainFromActivity(b.type);
      if (k === "altro" || k === "multi") { unclassified += 1; continue; }
      const a = acc.get(k) || { planned: 0, done: 0, sessions: new Set<string>() };
      a.planned += 1;
      if (rec.completed) a.done += 1;
      a.sessions.add(rec.key);
      acc.set(k, a);
      here.add(k);
    }
    if (here.size > 0) withDisc += 1;
    if (here.size > 1) multi += 1;
  }
  const rows = [...acc.entries()].map(([key, a]) => ({ key, blocksPlanned: a.planned, blocksDone: a.done, sessions: a.sessions.size })).sort((x, y) => y.blocksPlanned - x.blocksPlanned);
  return { rows, multiSessions: multi, sessionsWithDiscipline: withDisc, unclassifiedBlocks: unclassified };
}

// ---------- Programmato vs svolto per seduta ------------------------------------------------------
export type PlannedVsDone = { completedOn: string | null; doneIntensityPct: number | null; date: string; title: string; athleteName: string; completed: boolean; plannedSets: number; doneSets: number; plannedTonnage: number | null; doneTonnage: number | null; ratioPct: number | null };

export function plannedVsDone(records: SessionRecord[], maxesByAthlete: Record<string, MaxEntry[]>, todayIso: string): PlannedVsDone[] {
  return records
    .filter((r) => r.date <= todayIso)
    .map((r) => {
      const v = sessionVolume(r, maxesByAthlete[r.athleteId] || []);
      const ratio = v.plannedSets > 0 ? Math.round((v.doneSets / v.plannedSets) * 100) : null;
      return { completedOn: r.completed ? r.completedOn ?? r.date : null, doneIntensityPct: v.doneIntensityPct, date: r.date, title: r.title, athleteName: r.athleteName, completed: r.completed, plannedSets: v.plannedSets, doneSets: v.doneSets, plannedTonnage: v.plannedTonnage, doneTonnage: v.doneTonnage, ratioPct: ratio };
    })
    .sort((a, b) => (a.date < b.date ? 1 : -1));
}

// ---------- Costruzione dei record -------------------------------------------------------------------
// Per un atleta la seduta individuale di una data ha la precedenza su quella di gruppo (come nella vista atleta).
export type IndividualRow = { id: string; client_id: string; date: string; title: string | null; blocks: Block[] | null; completed: boolean | null; client_scores: ClientScores | null; completed_at?: string | null; fatigue?: number | null };
export type GroupWorkoutRow = { id: string; group_id: string; date: string; title: string | null; blocks: Block[] | null };
export type GroupScoreRow = { group_workout_id: string; client_id: string; client_scores: ClientScores | null; completed: boolean | null; completed_at?: string | null };

// Regole allineate a dashboardKpi.buildUnits:
// - precedenza della scheda individuale sulla seduta di gruppo dello stesso giorno (un solo allenamento contato);
// - atleta atteso in un gruppo solo se `active !== false` e iscritto entro la data della seduta (`joined[groupId]`);
//   chi ha comunque completato resta contato;
// - data di completamento = completed_at in fuso Europe/Rome (se manca su una seduta completata: data programmata, legacyDate=true);
// - righe duplicate (stesso id) ignorate.
export function buildRecords(args: {
  athletes: { id: string; name: string; groupIds: string[]; active?: boolean; joined?: Record<string, string | null | undefined> }[];
  individual: IndividualRow[];
  groupWorkouts: GroupWorkoutRow[];
  groupScores: GroupScoreRow[];
}): SessionRecord[] {
  const out: SessionRecord[] = [];
  const seenInd = new Set<string>();
  const individual = args.individual.filter((r) => (seenInd.has(r.id) ? false : (seenInd.add(r.id), true)));
  const indivKey = new Set(individual.map((r) => `${r.client_id}|${r.date}`));
  for (const a of args.athletes) {
    for (const r of individual.filter((x) => x.client_id === a.id)) {
      const completed = !!r.completed;
      const at = romeDate(r.completed_at ?? null);
      out.push({ key: `i:${r.id}`, athleteId: a.id, athleteName: a.name, source: "individuale", groupId: null, date: r.date, title: r.title || "Allenamento", blocks: r.blocks || [], completed, scores: r.client_scores, completedOn: completed ? at || r.date : null, legacyDate: completed && !at });
    }
    for (const gw of args.groupWorkouts.filter((w) => a.groupIds.includes(w.group_id))) {
      if (indivKey.has(`${a.id}|${gw.date}`)) continue;
      // Con righe duplicate per lo stesso atleta e la stessa seduta vale quella completata (mai una vuota al suo posto).
      const mineScores = args.groupScores.filter((s) => s.group_workout_id === gw.id && s.client_id === a.id);
      const sc = mineScores.find((s) => s.completed) ?? mineScores[0];
      const completed = !!sc?.completed;
      if (!completed) {
        const joined = romeDate(a.joined?.[gw.group_id] ?? null);
        if (a.active === false) continue; // sospesi/scaduti non sono attesi
        if (joined && joined > gw.date) continue; // iscritto dopo la seduta
      }
      const at = romeDate(sc?.completed_at ?? null);
      out.push({ key: `g:${gw.id}:${a.id}`, athleteId: a.id, athleteName: a.name, source: "gruppo", groupId: gw.group_id, date: gw.date, title: gw.title || "Allenamento", blocks: gw.blocks || [], completed, workoutId: gw.id, scores: sc?.client_scores ?? null, completedOn: completed ? at || gw.date : null, legacyDate: completed && !at });
    }
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}
