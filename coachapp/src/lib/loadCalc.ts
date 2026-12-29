// Calcolo dei carichi dalle percentuali, SEMPRE sul massimale personale dell'atleta.
// Una prescrizione condivisa (gruppo) dice "Back Squat 5x5 @80%": ogni atleta vede
// i kg calcolati sul proprio 1RM. Funzioni pure, senza accesso al database.

import type { ExerciseRow } from "@/lib/exerciseModel";

export type MaxEntry = { exercise_name: string; value_kg: number | null; recorded_at?: string };

export type ResolvedLoad = {
  exerciseName: string; // nome del massimale usato
  pct: number;
  kg: number; // carico arrotondato
  maxKg: number; // 1RM dell'atleta usato per il calcolo
};

// Arrotondamento al mezzo chilo piu' vicino (come gia' faceva la vista atleta).
export function roundKg(kg: number, step = 0.5): number {
  return Math.round(kg / step) * step;
}

export function kgFromPct(maxKg: number, pct: number, step = 0.5): number {
  return roundKg((maxKg * pct) / 100, step);
}

export function normalizeName(s: string): string {
  return (s || "").toLowerCase().replace(/[^a-z0-9àèéìòù]+/g, " ").trim();
}

export function parsePct(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const m = String(raw).match(/(\d+(?:[.,]\d+)?)/);
  if (!m) return null;
  const n = Number(m[1].replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : null;
}

// Trova il massimale dell'atleta per un esercizio: prima corrispondenza esatta sul nome
// normalizzato, poi "il nome del massimale e' contenuto nel testo" (come nelle righe libere).
// A parita' di nome vince la registrazione piu' recente.
export function findMax<T extends MaxEntry>(maxes: T[], exerciseName: string): T | null {
  const target = normalizeName(exerciseName);
  if (!target) return null;
  const usable = maxes.filter((m) => m.value_kg != null && m.value_kg > 0);
  const byRecent = [...usable].sort((a, b) => ((a.recorded_at || "") < (b.recorded_at || "") ? 1 : -1));
  const exact = byRecent.find((m) => normalizeName(m.exercise_name) === target);
  if (exact) return exact;
  // "Back Squat (high bar)" contiene "back squat"; il caso inverso non e' ammesso (evita falsi positivi).
  const contained = byRecent
    .filter((m) => normalizeName(m.exercise_name).length >= 3 && ` ${target} `.includes(` ${normalizeName(m.exercise_name)} `))
    .sort((a, b) => normalizeName(b.exercise_name).length - normalizeName(a.exercise_name).length);
  return contained[0] || null;
}

// Carico di un esercizio strutturato per uno specifico atleta.
// Ritorna null se non ha percentuale o se l'atleta non ha il massimale.
export function resolveExerciseLoad(row: Pick<ExerciseRow, "name" | "pct">, maxes: MaxEntry[]): ResolvedLoad | null {
  const pct = parsePct(row.pct);
  if (pct == null) return null;
  const max = findMax(maxes, row.name);
  if (!max || max.value_kg == null) return null;
  return { exerciseName: max.exercise_name, pct, kg: kgFromPct(max.value_kg, pct), maxKg: max.value_kg };
}

// Righe di testo libero con una percentuale ("Back Squat 5x5 @80%"): stesso risultato della vista atleta.
export function resolveDescriptionLoads(lines: string[], maxes: MaxEntry[]): ResolvedLoad[] {
  const out: ResolvedLoad[] = [];
  for (const line of lines) {
    const m = line.match(/(\d+(?:[.,]\d+)?)\s*%/);
    if (!m) continue;
    const pct = Number(m[1].replace(",", "."));
    const lower = line.toLowerCase();
    const max = maxes
      .filter((x) => x.value_kg != null && x.value_kg > 0 && x.exercise_name.trim() && lower.includes(x.exercise_name.toLowerCase()))
      .sort((a, b) => (a.exercise_name.length < b.exercise_name.length ? 1 : -1))[0];
    if (!max || max.value_kg == null) continue;
    out.push({ exerciseName: max.exercise_name, pct, kg: kgFromPct(max.value_kg, pct), maxKg: max.value_kg });
  }
  return out;
}

// Per un blocco condiviso: quali atleti hanno il massimale necessario e quali no.
export type AthleteLoadRow = { athleteId: string; athleteName: string; kg: number | null; maxKg: number | null };

export function loadsForAthletes(
  row: Pick<ExerciseRow, "name" | "pct">,
  athletes: { id: string; name: string; maxes: MaxEntry[] }[]
): AthleteLoadRow[] {
  return athletes.map((a) => {
    const r = resolveExerciseLoad(row, a.maxes);
    return { athleteId: a.id, athleteName: a.name, kg: r ? r.kg : null, maxKg: r ? r.maxKg : null };
  });
}
