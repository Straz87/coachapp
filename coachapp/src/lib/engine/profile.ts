// Profilo operativo dell'atleta. Ogni informazione porta la sua PROVENIENZA:
//   missing   = non disponibile (mai inventata, mai sostituita da un valore "tipico")
//   declared  = dichiarata dall'atleta/trainer nel questionario o nel profilo
//   recorded  = misurata: massimali, test, sedute realmente completate
// I dati medici/sensibili (limitazioni, infortuni, recupero, note libere) NON entrano nel profilo: resta solo il flag
// booleano `hasLimitationsNote`, usato come promemoria per il trainer. Nessun dato identificativo.

import { AREA_LABEL, definitionOf, dueRetests, initialCoverage, type Assessment, type AssessmentArea, type AssessmentResult } from "@/lib/assessment";
import { findMovement, MOVEMENTS, type EquipmentTag, type EngineDomain, type Movement, ENGINE_DOMAINS } from "@/lib/engine/taxonomy";
import type { Level } from "@/lib/engine/method";
import { normalizeName } from "@/lib/loadCalc";

export type Source = "missing" | "declared" | "recorded";
export type Field<T> = { status: Source; value: T | null };
const missing = <T,>(): Field<T> => ({ status: "missing", value: null });
const declared = <T,>(v: T): Field<T> => ({ status: "declared", value: v });
const recorded = <T,>(v: T): Field<T> => ({ status: "recorded", value: v });

// Campi del questionario usati dal motore. Volutamente NON compaiono induction_limitations / induction_health /
// induction_recovery_notes / induction_progression_notes / induction_notes: non servono alle regole e sono potenzialmente sensibili.
export type Questionnaire = {
  induction_goal?: string | null;
  induction_secondary_goals?: string | null;
  induction_experience?: string | null;
  induction_sports_background?: string | null;
  induction_days_per_week?: number | null;
  induction_session_duration_minutes?: number | null;
  induction_availability_notes?: string | null;
  induction_equipment?: string | null;
  induction_preferences?: string | null;
  induction_dislikes?: string | null;
  induction_limitations?: string | null; // letto SOLO per il flag booleano
  induction_progression_notes?: string | null; // letto SOLO per il flag booleano
};

export type MaxInput = { exercise_name: string; value_kg: number | null; time_seconds?: number | null; reps?: number | null; category?: string | null; recorded_at: string };
export type HistoryInput = { date: string; completed: boolean; completedOn?: string | null; fatigue?: number | null; activity_type?: string | null; title?: string | null };

const GOALS: Array<[EngineDomain | "hypertrophy" | "general", string[]]> = [
  ["powerlifting", ["powerlifting", "squat", "panca", "stacco", "forza massimale", "massimale", "1rm"]],
  ["weightlifting", ["weightlifting", "sollevamento", "strappo", "slancio", "snatch", "clean", "olimpic"]],
  ["ginnastica", ["ginnastica", "gymnastics", "trazioni", "muscle", "handstand", "acrobat", "skill"]],
  ["endurance", ["endurance", "resistenza", "corsa", "running", "maratona", "ciclismo", "nuoto", "triathlon", "fondo", "aerobic"]],
  ["metcon", ["metcon", "wod", "crossfit", "condizionamento", "fiato", "open", "hyrox", "gara"]],
  ["forza", ["forza", "strength", "potenza"]],
  ["hypertrophy", ["ipertrofia", "massa", "muscolo", "bodybuilding", "estetica"]],
  ["general", ["dimagr", "perdere peso", "salute", "benessere", "tonific", "forma fisica", "composizione"]],
];

const norm = (v: string) => v.toLocaleLowerCase("it-IT").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const hasAny = (v: string, words: string[]) => { const t = norm(v); return words.some((w) => t.includes(norm(w))); };

export type GoalTag = EngineDomain | "hypertrophy" | "general";
// Le etichette sono ordinate per POSIZIONE nel testo: l'obiettivo citato per primo e' quello principale
// ("aumentare la forza con due sedute di condizionamento" -> forza prima, condizionamento dopo).
export function goalTags(text: string | null | undefined): GoalTag[] {
  if (!text) return [];
  const t = norm(text);
  return GOALS
    .map(([tag, words]) => ({ tag, pos: Math.min(...words.map((w) => { const i = t.indexOf(norm(w)); return i < 0 ? Infinity : i; })) }))
    .filter((x) => Number.isFinite(x.pos))
    .sort((a, b) => a.pos - b.pos)
    .map((x) => x.tag);
}

export function parseLevel(text: string | null | undefined): Level | null {
  if (!text) return null;
  if (hasAny(text, ["principiante", "inizio", "meno di un anno", "base", "beginner", "nessuna"])) return "beginner";
  if (hasAny(text, ["avanzat", "agonist", "competitiv", "oltre 5 anni", "advanced"])) return "advanced";
  if (hasAny(text, ["intermedi", "1-5 anni", "da 1 a 5 anni", "intermediate"])) return "intermediate";
  return null;
}

const EQUIPMENT: Array<[EquipmentTag, string[]]> = [
  ["barbell", ["bilanciere", "barbell", "palestra completa", "crossfit box", "box"]],
  ["dumbbells", ["manubri", "dumbbell", "palestra completa"]],
  ["kettlebells", ["kettlebell", "kb", "palestra completa", "box"]],
  ["machines", ["macchine", "machine", "cavi", "palestra completa"]],
  ["bodyweight", ["corpo libero", "bodyweight", "sbarra", "anelli"]],
  ["rower", ["rower", "remoergometro", "concept"]],
  ["bike", ["bike", "cyclette", "assault", "air bike"]],
  ["running", ["corsa", "tapis", "pista", "running"]],
];
export function parseEquipment(text: string | null | undefined): EquipmentTag[] {
  if (!text) return [];
  return EQUIPMENT.filter(([, w]) => hasAny(text, w)).map(([t]) => t);
}

const DAYS = [["lunedi"], ["martedi"], ["mercoledi"], ["giovedi"], ["venerdi"], ["sabato"], ["domenica"]];
export function parseDays(text: string | null | undefined): number[] {
  if (!text) return [];
  const t = norm(text);
  return DAYS.flatMap((names, i) => (names.some((n) => t.includes(n)) ? [i] : []));
}

// Movimenti riconosciuti del catalogo citati nel testo (solo corrispondenza ESATTA a nome o alias come parola intera).
export function movementsIn(text: string | null | undefined): Movement[] {
  if (!text) return [];
  const t = ` ${normalizeName(text)} `;
  const seen = new Map<string, Movement>();
  for (const m of MOVEMENTS) {
    for (const n of [m.name, ...m.aliases]) {
      const k = normalizeName(n);
      if (k.length >= 3 && t.includes(` ${k} `)) seen.set(m.id, m);
    }
  }
  return [...seen.values()];
}

export type RecordedMax = { movementId: string | null; name: string; kg: number; recordedAt: string };
export type RecordedTest = { name: string; category: string; metric: "time" | "reps"; value: number; recordedAt: string };

// Valutazioni registrate (vedi lib/assessment.ts): il profilo le riassume, senza interpretarle.
export type AssessmentInput = { assessed_on: string; kind: "iniziale" | "periodica" | "rivalutazione"; results: AssessmentResult[] };
export type AssessmentSummary = {
  status: Source; // recorded se esiste almeno una valutazione
  count: number;
  lastOn: string | null;
  hasInitial: boolean;
  coveredAreas: AssessmentArea[];
  missingAreas: AssessmentArea[]; // aree mai misurate (informazione per il trainer, non un difetto dell'atleta)
  dueRetests: { item_id: string; label: string; ageDays: number }[];
};

export type AthleteProfile = {
  goals: Field<GoalTag[]>;
  secondaryGoals: Field<GoalTag[]>;
  level: Field<Level>;
  sportsBackground: Field<string[]>; // solo categorie riconosciute, non testo libero
  daysPerWeek: Field<number>;
  minutesPerSession: Field<number>;
  availableDays: Field<number[]>; // 0 = lunedi
  equipment: Field<EquipmentTag[]>;
  preferred: Field<string[]>; // id movimenti
  disliked: Field<string[]>;
  maxes: Field<RecordedMax[]>; // ultimo massimale registrato per movimento
  tests: Field<RecordedTest[]>;
  history: {
    completedSessions: number;
    weeksObserved: number;
    recordedFrequencyPerWeek: number | null; // sedute completate per settimana attiva (registrato)
    lastCompletedOn: string | null;
    avgFatigue: number | null; // media delle risposte di fatica registrate (0-10), null se nessuna
    fatigueSamples: number;
    status: Source;
  };
  assessments: AssessmentSummary;
  hasLimitationsNote: boolean; // promemoria al trainer: i dettagli NON vengono letti
  missing: string[]; // etichette leggibili dei dati mancanti
  assumptions: string[]; // cosa il motore assume quando manca un dato (sempre dichiarato)
};

const iso = (d: Date) => d.toISOString().slice(0, 10);
function mondayOfIso(s: string) { const d = new Date(`${s}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return iso(d); }

export function buildAthleteProfile(input: { questionnaire: Questionnaire | null; maxes?: MaxInput[]; history?: HistoryInput[]; assessments?: AssessmentInput[]; todayIso: string }): AthleteProfile {
  const q = input.questionnaire || {};
  const missingLabels: string[] = [];
  const assumptions: string[] = [];

  const g = goalTags(q.induction_goal);
  const sg = goalTags(q.induction_secondary_goals);
  const goals: Field<GoalTag[]> = g.length ? declared(g) : missing();
  if (!g.length) missingLabels.push("Obiettivo riconoscibile");
  const secondaryGoals: Field<GoalTag[]> = sg.length ? declared(sg) : missing();

  const lvlA = parseLevel(q.induction_experience);
  const lvlB = parseLevel(q.induction_sports_background);
  const lvl = lvlA ?? lvlB;
  const level: Field<Level> = lvl ? declared(lvl) : missing();
  if (!lvl) { missingLabels.push("Livello di esperienza"); assumptions.push("Livello non indicato: uso il livello principiante (intensita' prudente) finche' non viene dichiarato."); }

  const sports = SPORTS.filter(([, w]) => hasAny(q.induction_sports_background || "", w)).map(([t]) => t);
  const sportsBackground: Field<string[]> = sports.length ? declared(sports) : missing();

  const dpw = typeof q.induction_days_per_week === "number" && q.induction_days_per_week >= 1 && q.induction_days_per_week <= 7 ? q.induction_days_per_week : null;
  const daysPerWeek: Field<number> = dpw ? declared(dpw) : missing();
  if (!dpw) missingLabels.push("Frequenza settimanale");
  const mins = typeof q.induction_session_duration_minutes === "number" && q.induction_session_duration_minutes >= 20 && q.induction_session_duration_minutes <= 180 ? q.induction_session_duration_minutes : null;
  const minutesPerSession: Field<number> = mins ? declared(mins) : missing();
  if (!mins) { missingLabels.push("Durata della seduta"); assumptions.push("Durata non indicata: seduta da 60 minuti."); }
  const days = parseDays(q.induction_availability_notes);
  const availableDays: Field<number[]> = days.length ? declared(days) : missing();
  if (!days.length) { missingLabels.push("Giorni disponibili"); assumptions.push("Giorni non indicati: distribuzione standard sulla settimana, da confermare."); }
  const eq = parseEquipment(q.induction_equipment);
  const equipment: Field<EquipmentTag[]> = eq.length ? declared(eq) : missing();
  if (!eq.length) { missingLabels.push("Attrezzatura"); assumptions.push("Attrezzatura non indicata: solo corpo libero e corsa."); }

  const pref = movementsIn(q.induction_preferences).map((m) => m.id);
  const dis = movementsIn(q.induction_dislikes).map((m) => m.id);
  const preferred: Field<string[]> = pref.length ? declared(pref) : missing();
  const disliked: Field<string[]> = dis.length ? declared(dis) : missing();

  // Massimali e test REGISTRATI: l'ultimo per movimento.
  const mx = new Map<string, RecordedMax>();
  const tests = new Map<string, RecordedTest>();
  for (const r of input.maxes || []) {
    const name = r.exercise_name;
    if (r.value_kg != null && r.value_kg > 0) {
      const mov = findMovement(name);
      const key = mov ? mov.id : `x:${normalizeName(name)}`;
      const cur = mx.get(key);
      if (!cur || r.recorded_at >= cur.recordedAt) mx.set(key, { movementId: mov?.id ?? null, name: mov?.name ?? name, kg: r.value_kg, recordedAt: r.recorded_at });
    } else if ((r.time_seconds ?? 0) > 0 || (r.reps ?? 0) > 0) {
      const metric = (r.time_seconds ?? 0) > 0 ? "time" : "reps";
      const value = metric === "time" ? (r.time_seconds as number) : (r.reps as number);
      const key = `${r.category || "altro"}|${normalizeName(name)}|${metric}`;
      const cur = tests.get(key);
      if (!cur || r.recorded_at >= cur.recordedAt) tests.set(key, { name, category: r.category || "altro", metric, value, recordedAt: r.recorded_at });
    }
  }
  const maxes: Field<RecordedMax[]> = mx.size ? recorded([...mx.values()]) : missing();
  if (!mx.size) { missingLabels.push("Massimali registrati"); assumptions.push("Nessun massimale: le intensita' sono indicate in RPE, senza percentuali ne' kg."); }
  const testField: Field<RecordedTest[]> = tests.size ? recorded([...tests.values()]) : missing();

  // Storico REGISTRATO: sedute completate (data di completamento, non quella programmata).
  const done = (input.history || []).filter((h) => h.completed && (h.completedOn || h.date) <= input.todayIso);
  const dates = done.map((h) => h.completedOn || h.date).sort();
  const weeks = new Set(dates.map(mondayOfIso)).size;
  const fat = done.map((h) => h.fatigue).filter((f): f is number => typeof f === "number" && f >= 0 && f <= 10);
  const history = {
    completedSessions: done.length,
    weeksObserved: weeks,
    recordedFrequencyPerWeek: weeks ? Math.round((done.length / weeks) * 10) / 10 : null,
    lastCompletedOn: dates.length ? dates[dates.length - 1] : null,
    avgFatigue: fat.length ? Math.round((fat.reduce((a, b) => a + b, 0) / fat.length) * 10) / 10 : null,
    fatigueSamples: fat.length,
    status: (done.length ? "recorded" : "missing") as Source,
  };
  if (!done.length) { missingLabels.push("Storico di sedute completate"); assumptions.push("Nessuno storico: progressione di partenza prudente."); }

  const hasLimitationsNote = !!((q.induction_limitations || "").trim() || (q.induction_progression_notes || "").trim());

  const asm: Assessment[] = (input.assessments || []).map((a, i) => ({ id: `a${i}`, client_id: "", assessed_on: a.assessed_on, kind: a.kind, results: a.results }));
  const cov = initialCoverage(asm.length ? asm : []);
  const anyCoverage = (area: AssessmentArea) => asm.some((a) => a.results.some((r) => definitionOf(r)?.area === area));
  const areas = Object.keys(AREA_LABEL) as AssessmentArea[];
  const assessments: AssessmentSummary = {
    status: asm.length ? "recorded" : "missing",
    count: asm.length,
    lastOn: asm.length ? asm.map((a) => a.assessed_on).sort().slice(-1)[0] : null,
    hasInitial: asm.some((a) => a.kind === "iniziale"),
    coveredAreas: areas.filter(anyCoverage),
    missingAreas: areas.filter((a) => !anyCoverage(a)),
    dueRetests: dueRetests(asm, input.todayIso),
  };
  void cov;
  if (!asm.length) missingLabels.push("Valutazione iniziale");

  return { goals, secondaryGoals, level, sportsBackground, daysPerWeek, minutesPerSession, availableDays, equipment, preferred, disliked, maxes, tests: testField, history, assessments, hasLimitationsNote, missing: missingLabels, assumptions };
}

const SPORTS: Array<[string, string[]]> = [
  ["strength training", ["pesi", "forza", "powerlifting", "bodybuilding"]],
  ["CrossFit", ["crossfit", "cross fit"]],
  ["running", ["corsa", "running", "atletica"]],
  ["cycling", ["ciclismo", "bicicletta"]],
  ["swimming", ["nuoto"]],
  ["gymnastics", ["ginnastica", "gymnastics"]],
  ["combat sport", ["boxe", "pugilato", "arti marziali", "judo", "karate"]],
  ["team sport", ["calcio", "basket", "pallavolo", "rugby"]],
];

// Valori effettivi che il motore usa, con dichiarazione esplicita dei default applicati.
export function effective(p: AthleteProfile) {
  return {
    level: p.level.value ?? ("beginner" as Level),
    daysPerWeek: p.daysPerWeek.value,
    minutes: p.minutesPerSession.value ?? 60,
    days: p.availableDays.value ?? [],
    equipment: p.equipment.value ?? ([] as EquipmentTag[]),
    maxByMovement: new Map((p.maxes.value ?? []).filter((m) => m.movementId).map((m) => [m.movementId as string, m])),
  };
}

// Dominio prioritario dal profilo: obiettivo principale, poi secondari, poi default "forza".
export function primaryDomains(p: AthleteProfile, goalText?: string): EngineDomain[] {
  const tags = [...goalTags(goalText), ...(p.goals.value ?? []), ...(p.secondaryGoals.value ?? [])];
  const out: EngineDomain[] = [];
  for (const t of tags) {
    const d: EngineDomain | null = t === "hypertrophy" || t === "general" ? "forza" : (ENGINE_DOMAINS as string[]).includes(t) ? (t as EngineDomain) : null;
    if (d && !out.includes(d)) out.push(d);
  }
  return out;
}
