// Registrazione dell'atleta PER ESERCIZIO: serie (ripetizioni, carico, tempo, distanza), RPE, corpo libero.
// Modulo PURO. Nessuna nuova colonna: i dati vivono in `client_scores` (workout_assignments e
// group_workout_scores) sotto la chiave `x{blocco}:{idEsercizio}` (prefisso "x": nessuna collisione con i
// punteggi di blocco "3" / "3:1" e con le note "n3"). Chi legge solo i punteggi di blocco non li vede mai
// (normalizeEntry ignora gli oggetti senza `values`/`value`).
//
// Principi:
//  - DISTINZIONE netta tra programmato (ExerciseRow) e svolto (ExerciseLog): il programmato non viene mai modificato.
//  - Nessun dato inventato: un confronto non calcolabile e' dichiarato "non confrontabile" con il motivo.
//  - Corpo libero: volume in ripetizioni; il carico esterno e' facoltativo (zavorra) e mai stimato dal peso corporeo.

import type { ExerciseRow } from "./exerciseModel";
import { findMax, kgFromPct, normalizeName, parsePct, type MaxEntry } from "./loadCalc";
import { findMovement } from "./engine/taxonomy";

export interface SetLog {
  reps: number | null;
  load_kg: number | null; // carico esterno (anche zavorra nei movimenti a corpo libero)
  time_sec: number | null; // durata / hold / tempo impiegato
  distance_m: number | null;
  calories: number | null;
  done: boolean;
}

export interface ExerciseLog {
  v: 1;
  sets: SetLog[];
  rpe: number | null; // 1-10, passo 0,5; null = non indicato
  bodyweight: boolean; // esercizio a corpo libero (volume in ripetizioni)
  skipped: boolean;
  note: string;
}

export const MAX_SETS = 50;
const LIMITS = { reps: 1000, load_kg: 1000, time_sec: 86400, distance_m: 1_000_000, calories: 10000 } as const;

// Riferimento al blocco. Un numero e' la POSIZIONE (formato storico). Con `id` stabile la chiave non cambia se il trainer
// riordina o elimina blocchi; `legacyIndex` e' la posizione che il blocco aveva quando e' stato numerato (per leggere i log vecchi).
export type BlockRef = number | { index: number; id?: string | null; legacyIndex?: number | null };

export function blockRef(block: { id?: string | null; legacyIndex?: number | null } | null | undefined, index: number): BlockRef {
  return block?.id ? { index, id: block.id, legacyIndex: block.legacyIndex ?? null } : index;
}

// Chiave principale (scrittura) e chiave storica (solo lettura/migrazione alla scrittura successiva).
export const exerciseLogKey = (ref: BlockRef, exerciseId: string): string =>
  typeof ref === "number" ? `x${ref}:${exerciseId}` : ref.id ? `x${ref.id}:${exerciseId}` : `x${ref.index}:${exerciseId}`;
export const legacyExerciseLogKey = (ref: BlockRef, exerciseId: string): string | null =>
  typeof ref === "number" || !ref.id || ref.legacyIndex == null ? null : `x${ref.legacyIndex}:${exerciseId}`;

// ---------- Parsing tollerante degli input (stringhe da form) ----------

// "12", "12,5", "12.5" -> numero; vuoto -> null; testo non numerico -> NaN (errore di validazione)
export function parseNum(raw: unknown): number | null {
  if (raw == null) return null;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : Number.NaN;
  const s = String(raw).trim().replace(",", ".");
  if (s === "") return null;
  return /^\d+(\.\d+)?$/.test(s) ? Number(s) : Number.NaN;
}

// Durata: "45", "45s", `45"`, "2'", "2min", "1:30", "1:30:05". Un numero nudo e' interpretato come SECONDI
// solo se `bareAs` lo dice (il form dichiara l'unita'); altrimenti e' ambiguo.
export function parseDurationSec(raw: unknown, bareAs: "sec" | "min" | null = "sec"): number | null {
  if (raw == null) return null;
  if (typeof raw === "number") return Number.isFinite(raw) && raw >= 0 ? raw : Number.NaN;
  const s = String(raw).trim().toLowerCase().replace(",", ".");
  if (s === "") return null;
  let m = s.match(/^(\d+):([0-5]?\d)(?::([0-5]?\d))?$/);
  if (m) return m[3] != null ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : Number(m[1]) * 60 + Number(m[2]);
  m = s.match(/^(\d+(?:\.\d+)?)\s*(s|sec|secondi|")$/);
  if (m) return Math.round(Number(m[1]));
  m = s.match(/^(\d+(?:\.\d+)?)\s*(m|min|minuti|')$/);
  if (m) return Math.round(Number(m[1]) * 60);
  m = s.match(/^(\d+(?:\.\d+)?)$/);
  if (m) return bareAs == null ? Number.NaN : Math.round(Number(m[1]) * (bareAs === "min" ? 60 : 1));
  return Number.NaN;
}

export interface RawSetInput {
  reps?: unknown;
  load_kg?: unknown;
  time?: unknown;
  distance_m?: unknown;
  calories?: unknown;
  done?: unknown;
}
export interface RawLogInput {
  sets: RawSetInput[];
  rpe?: unknown;
  bodyweight?: unknown;
  skipped?: unknown;
  note?: unknown;
}

export interface Validation {
  ok: boolean;
  errors: string[];
  value: ExerciseLog | null;
}

export function validateExerciseLog(raw: RawLogInput): Validation {
  const errors: string[] = [];
  if (!raw || !Array.isArray(raw.sets)) return { ok: false, errors: ["serie mancanti"], value: null };
  if (raw.sets.length > MAX_SETS) errors.push(`massimo ${MAX_SETS} serie`);

  const skipped = raw.skipped === true;
  const bodyweight = raw.bodyweight === true;

  let rpe: number | null = null;
  const rpeN = parseNum(raw.rpe);
  if (Number.isNaN(rpeN)) errors.push("RPE non numerico");
  else if (rpeN != null) {
    if (rpeN < 1 || rpeN > 10) errors.push("RPE deve essere tra 1 e 10");
    else if (Math.round(rpeN * 2) !== rpeN * 2) errors.push("RPE a passi di 0,5");
    else rpe = rpeN;
  }

  const note = typeof raw.note === "string" ? raw.note.trim().slice(0, 500) : "";
  const sets: SetLog[] = [];
  raw.sets.slice(0, MAX_SETS).forEach((s, i) => {
    const label = `serie ${i + 1}`;
    const num = (v: unknown, name: keyof typeof LIMITS, text: string, integer = false): number | null => {
      const n = parseNum(v);
      if (n == null) return null;
      if (Number.isNaN(n)) {
        errors.push(`${label}: ${text} non valido`);
        return null;
      }
      if (n < 0 || n > LIMITS[name]) {
        errors.push(`${label}: ${text} fuori intervallo (0-${LIMITS[name]})`);
        return null;
      }
      if (integer && !Number.isInteger(n)) {
        errors.push(`${label}: ${text} deve essere intero`);
        return null;
      }
      return n;
    };
    const reps = num(s.reps, "reps", "ripetizioni", true);
    const load_kg = num(s.load_kg, "load_kg", "carico");
    const distance_m = num(s.distance_m, "distance_m", "distanza");
    const calories = num(s.calories, "calories", "calorie");
    let time_sec = parseDurationSec(s.time, "sec");
    if (time_sec != null && Number.isNaN(time_sec)) {
      errors.push(`${label}: tempo non valido (usa 45s, 1:30, 2')`);
      time_sec = null;
    } else if (time_sec != null && (time_sec < 0 || time_sec > LIMITS.time_sec)) {
      errors.push(`${label}: tempo fuori intervallo`);
      time_sec = null;
    }
    const hasData = reps != null || load_kg != null || time_sec != null || distance_m != null || calories != null;
    const done = s.done === true || (s.done === undefined && hasData);
    if (done && !hasData && !skipped) errors.push(`${label}: segnata fatta ma senza alcun valore`);
    sets.push({ reps, load_kg, time_sec, distance_m, calories, done });
  });

  if (!skipped && sets.length === 0) errors.push("nessuna serie registrata");
  if (errors.length) return { ok: false, errors, value: null };
  return { ok: true, errors: [], value: { v: 1, sets: skipped ? [] : sets, rpe, bodyweight, skipped, note } };
}

// Lettura da client_scores: ritorna null se assente o malformato (mai eccezioni).
export function readExerciseLog(scores: Record<string, unknown> | null | undefined, ref: BlockRef, exerciseId: string): ExerciseLog | null {
  const legacy = legacyExerciseLogKey(ref, exerciseId);
  const raw = (scores?.[exerciseLogKey(ref, exerciseId)] ?? (legacy ? scores?.[legacy] : undefined)) as any;
  if (!raw || typeof raw !== "object" || raw.v !== 1 || !Array.isArray(raw.sets)) return null;
  const n = (x: any) => (typeof x === "number" && Number.isFinite(x) ? x : null);
  return {
    v: 1,
    sets: raw.sets.slice(0, MAX_SETS).map((s: any) => ({ reps: n(s?.reps), load_kg: n(s?.load_kg), time_sec: n(s?.time_sec), distance_m: n(s?.distance_m), calories: n(s?.calories), done: s?.done === true })),
    rpe: n(raw.rpe),
    bodyweight: raw.bodyweight === true,
    skipped: raw.skipped === true,
    note: typeof raw.note === "string" ? raw.note : "",
  };
}

// Restituisce un NUOVO oggetto client_scores con il log scritto (o rimosso se `log` e' null).
export function withExerciseLog<T extends Record<string, unknown>>(scores: T | null | undefined, ref: BlockRef, exerciseId: string, log: ExerciseLog | null): Record<string, unknown> {
  const next: Record<string, unknown> = { ...(scores || {}) };
  const key = exerciseLogKey(ref, exerciseId);
  const legacy = legacyExerciseLogKey(ref, exerciseId);
  if (log) next[key] = log;
  else delete next[key];
  if (legacy) delete next[legacy]; // migra: dopo la scrittura resta solo la chiave stabile
  return next;
}

// ---------- Programmato: lettura dei campi testo dell'ExerciseRow ----------

export interface Range {
  min: number;
  max: number;
}
const rng = (a: number, b = a): Range => ({ min: Math.min(a, b), max: Math.max(a, b) });

// "5" -> 5; "8-10" -> 8..10; "3+2" -> 5 (cluster); testo non numerico (AMRAP, max) -> null
export function parseCountRange(raw: string | null | undefined): Range | null {
  const s = (raw || "").trim().replace(",", ".");
  if (!s) return null;
  let m = s.match(/^(\d+)\s*[-–]\s*(\d+)$/);
  if (m) return rng(Number(m[1]), Number(m[2]));
  m = s.match(/^\d+(\s*\+\s*\d+)+$/);
  if (m) return rng(s.split("+").reduce((a, x) => a + Number(x), 0));
  m = s.match(/^(\d+)$/);
  return m ? rng(Number(m[1])) : null;
}

export function parseRpeRange(raw: string | null | undefined): Range | null {
  const s = (raw || "").trim().replace(",", ".").replace(/^@/, "");
  if (!s) return null;
  const m = s.match(/^(\d+(?:\.\d+)?)(?:\s*[-–]\s*(\d+(?:\.\d+)?))?$/);
  if (!m) return null;
  const a = Number(m[1]);
  const b = m[2] != null ? Number(m[2]) : a;
  return a >= 1 && b <= 10 ? rng(a, b) : null;
}

// Un esercizio e' "a corpo libero" se il movimento di catalogo lo e' (implement bodyweight) oppure se l'atleta lo ha indicato.
export function isBodyweightRow(row: Pick<ExerciseRow, "name">): boolean {
  return findMovement(row.name)?.implement === "bodyweight";
}

// ---------- Confronto programmato vs svolto ----------

export interface SetComparison {
  index: number;
  plannedReps: Range | null;
  actualReps: number | null;
  repsDelta: number | null; // rispetto al minimo/massimo programmato (0 se dentro l'intervallo)
  plannedKg: number | null;
  actualKg: number | null;
  kgDelta: number | null;
  loadComparable: boolean;
}

export interface ExerciseComparison {
  name: string;
  status: "not_logged" | "skipped" | "partial" | "done";
  plannedSets: Range | null;
  doneSets: number;
  setCompletion: number | null; // 0..1 sul numero minimo di serie programmate
  sets: SetComparison[];
  bodyweight: boolean;
  volumeKg: number | null; // somma ripetizioni x carico solo sulle serie con entrambi i valori
  bodyweightReps: number; // ripetizioni totali delle serie a corpo libero (volume in ripetizioni)
  topLoadKg: number | null;
  totalTimeSec: number | null;
  rpe: number | null;
  plannedRpe: Range | null;
  rpeDelta: number | null; // RPE svolto - estremo piu' vicino dell'intervallo programmato (0 = in linea)
  notes: string[]; // perche' qualcosa non e' confrontabile
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export function compareExercise(row: ExerciseRow, log: ExerciseLog | null, maxes: MaxEntry[] = []): ExerciseComparison {
  const plannedSets = parseCountRange(row.sets);
  const plannedReps = parseCountRange(row.reps);
  const plannedRpe = parseRpeRange(row.rpe);
  const bodyweight = log?.bodyweight === true || isBodyweightRow(row);
  const notes: string[] = [];

  // carico programmato: kg espliciti oppure % del massimale PERSONALE
  let plannedKg: number | null = null;
  const explicitKg = parseNum(row.load);
  if (explicitKg != null && !Number.isNaN(explicitKg)) plannedKg = explicitKg;
  else {
    const pct = parsePct(row.pct);
    if (pct != null) {
      const mx = findMax(maxes, row.name);
      if (mx?.value_kg) plannedKg = kgFromPct(mx.value_kg, pct);
      else notes.push("carico programmato in % ma massimale dell'atleta assente");
    }
  }

  const base: ExerciseComparison = {
    name: row.name,
    status: "not_logged",
    plannedSets,
    doneSets: 0,
    setCompletion: null,
    sets: [],
    bodyweight,
    volumeKg: null,
    bodyweightReps: 0,
    topLoadKg: null,
    totalTimeSec: null,
    rpe: null,
    plannedRpe,
    rpeDelta: null,
    notes,
  };
  if (!log) return base;
  if (log.skipped) return { ...base, status: "skipped" };

  const done = log.sets.filter((s) => s.done);
  const sets: SetComparison[] = done.map((s, i) => {
    const repsDelta = s.reps != null && plannedReps ? (s.reps < plannedReps.min ? s.reps - plannedReps.min : s.reps > plannedReps.max ? s.reps - plannedReps.max : 0) : null;
    // il carico e' confrontabile solo se esiste il programmato E il registrato
    const loadComparable = plannedKg != null && s.load_kg != null;
    return {
      index: i + 1,
      plannedReps,
      actualReps: s.reps,
      repsDelta,
      plannedKg,
      actualKg: s.load_kg,
      kgDelta: loadComparable ? r2((s.load_kg as number) - (plannedKg as number)) : null,
      loadComparable,
    };
  });

  let volume = 0;
  let volumeSets = 0;
  let bwReps = 0;
  let top: number | null = null;
  let time = 0;
  let timeSets = 0;
  for (const s of done) {
    if (s.reps != null && s.load_kg != null && s.load_kg > 0) {
      volume += s.reps * s.load_kg;
      volumeSets++;
    }
    if (bodyweight && s.reps != null) bwReps += s.reps;
    if (s.load_kg != null) top = top == null ? s.load_kg : Math.max(top, s.load_kg);
    if (s.time_sec != null) {
      time += s.time_sec;
      timeSets++;
    }
  }
  if (!bodyweight && done.length > 0 && volumeSets < done.length) notes.push("volume calcolato solo sulle serie con ripetizioni e carico");

  const setCompletion = plannedSets ? Math.min(1, done.length / plannedSets.min) : null;
  const status: ExerciseComparison["status"] = done.length === 0 ? "not_logged" : plannedSets && done.length < plannedSets.min ? "partial" : "done";

  let rpeDelta: number | null = null;
  if (log.rpe != null && plannedRpe) rpeDelta = r2(log.rpe < plannedRpe.min ? log.rpe - plannedRpe.min : log.rpe > plannedRpe.max ? log.rpe - plannedRpe.max : 0);
  else if (log.rpe != null && !plannedRpe) notes.push("RPE programmato assente");

  return {
    ...base,
    status,
    doneSets: done.length,
    setCompletion,
    sets,
    volumeKg: volumeSets > 0 ? r2(volume) : null,
    bodyweightReps: bwReps,
    topLoadKg: top,
    totalTimeSec: timeSets > 0 ? time : null,
    rpe: log.rpe,
    rpeDelta,
  };
}

// ---------- Storico per esercizio ----------

export interface HistorySession {
  date: string;
  blocks: { id?: string; legacyIndex?: number; meta?: { exercises?: ExerciseRow[] } }[] | null;
  client_scores: Record<string, unknown> | null;
  completed?: boolean | null;
}
export interface HistoryPoint {
  date: string;
  doneSets: number;
  topLoadKg: number | null;
  volumeKg: number | null;
  bodyweightReps: number;
  totalReps: number;
  rpe: number | null;
  bestTimeSec: number | null; // miglior tempo tra le serie fatte (se registrato)
  skipped: boolean;
}

// Storico individuale di un esercizio (per nome normalizzato o stesso movimento di catalogo), in ordine di data.
export function exerciseHistory(sessions: HistorySession[], exerciseName: string): HistoryPoint[] {
  const target = normalizeName(exerciseName);
  const targetId = findMovement(exerciseName)?.id ?? null;
  const out: HistoryPoint[] = [];
  for (const s of sessions) {
    (s.blocks || []).forEach((b, bi) => {
      for (const row of b.meta?.exercises || []) {
        const sameName = normalizeName(row.name) === target;
        const sameMove = targetId != null && findMovement(row.name)?.id === targetId;
        if (!sameName && !sameMove) continue;
        const log = readExerciseLog(s.client_scores, blockRef(b, bi), row.id);
        if (!log) continue;
        const cmp = compareExercise(row, log);
        out.push({
          date: s.date,
          doneSets: cmp.doneSets,
          topLoadKg: cmp.topLoadKg,
          volumeKg: cmp.volumeKg,
          bodyweightReps: cmp.bodyweightReps,
          totalReps: log.sets.filter((x) => x.done).reduce((a, x) => a + (x.reps ?? 0), 0),
          rpe: log.rpe,
          bestTimeSec: (() => { const t = log.sets.filter((x) => x.done && x.time_sec != null && x.time_sec > 0).map((x) => x.time_sec as number); return t.length ? Math.min(...t) : null; })(),
          skipped: log.skipped,
        });
      }
    });
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

// RPE medio e scostamento medio dal programmato sulle sedute registrate (solo dati presenti).
export function rpeSummary(comparisons: ExerciseComparison[]): { n: number; avgRpe: number | null; avgDelta: number | null; nWithPlan: number } {
  const withRpe = comparisons.filter((c) => c.rpe != null);
  const withPlan = withRpe.filter((c) => c.rpeDelta != null);
  const avg = (xs: number[]) => (xs.length ? r2(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
  return { n: withRpe.length, avgRpe: avg(withRpe.map((c) => c.rpe as number)), avgDelta: avg(withPlan.map((c) => c.rpeDelta as number)), nWithPlan: withPlan.length };
}

// Esercizi che hanno almeno una registrazione, con numero di sedute: serve a scegliere cosa mostrare nei grafici.
export function loggedExercises(sessions: HistorySession[]): { name: string; sessions: number }[] {
  const by = new Map<string, { name: string; dates: Set<string> }>();
  for (const s of sessions) {
    (s.blocks || []).forEach((b, bi) => {
      for (const row of b.meta?.exercises || []) {
        if (!row.name.trim() || !readExerciseLog(s.client_scores, blockRef(b, bi), row.id)) continue;
        const key = findMovement(row.name)?.id ?? normalizeName(row.name);
        const e = by.get(key) || by.set(key, { name: findMovement(row.name)?.name ?? row.name.trim(), dates: new Set() }).get(key)!;
        e.dates.add(s.date);
      }
    });
  }
  return [...by.values()].map((e) => ({ name: e.name, sessions: e.dates.size })).sort((a, b) => b.sessions - a.sessions || a.name.localeCompare(b.name));
}

// ---------- Feedback di seduta (nessuna migrazione) ----------
// Dentro client_scores con chiave "x:feedback": il prefisso "x" non collide con i punteggi di blocco ne' con "x{n}:{id}".
export const SESSION_FEEDBACK_KEY = "x:feedback";
export interface SessionFeedback { v: 1; mood: number | null; text: string }

export function validateSessionFeedback(raw: { mood?: unknown; text?: unknown }): { ok: boolean; errors: string[]; value: SessionFeedback | null } {
  const errors: string[] = [];
  let mood: number | null = null;
  if (raw.mood !== undefined && raw.mood !== null && raw.mood !== "") {
    const m = Number(raw.mood);
    if (!Number.isInteger(m) || m < 1 || m > 5) errors.push("l'umore va da 1 a 5");
    else mood = m;
  }
  const text = typeof raw.text === "string" ? raw.text.trim().slice(0, 500) : "";
  if (mood == null && !text) errors.push("scrivi una nota o scegli un valore");
  if (errors.length) return { ok: false, errors, value: null };
  return { ok: true, errors: [], value: { v: 1, mood, text } };
}
export function readSessionFeedback(scores: Record<string, unknown> | null | undefined): SessionFeedback | null {
  const raw = scores?.[SESSION_FEEDBACK_KEY] as any;
  if (!raw || typeof raw !== "object" || raw.v !== 1) return null;
  const mood = typeof raw.mood === "number" && raw.mood >= 1 && raw.mood <= 5 ? raw.mood : null;
  const text = typeof raw.text === "string" ? raw.text.slice(0, 500) : "";
  return mood == null && !text ? null : { v: 1, mood, text };
}
export function withSessionFeedback<T extends Record<string, unknown>>(scores: T | null | undefined, fb: SessionFeedback | null): Record<string, unknown> {
  const next: Record<string, unknown> = { ...(scores || {}) };
  if (fb) next[SESSION_FEEDBACK_KEY] = fb;
  else delete next[SESSION_FEEDBACK_KEY];
  return next;
}

// ---------- Privacy nelle sedute di gruppo ----------
// I compagni di gruppo possono leggere i punteggi (group_workout_scores): il testo libero non viene mai salvato la'.
export const forGroup = {
  exerciseLog: (log: ExerciseLog | null): ExerciseLog | null => (log ? { ...log, note: "" } : log),
  feedback: (fb: SessionFeedback | null): SessionFeedback | null => (fb ? { ...fb, text: "" } : fb),
};
