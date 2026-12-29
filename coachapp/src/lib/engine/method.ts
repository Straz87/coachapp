// Configurazione del metodo Hybridmethod: regole di programmazione per dimensione, disciplina e livello.
// E' DATO, non prompt: il trainer puo' sovrascrivere i valori (`mergeMethod`) e ogni regola e' validata (`validateMethod`).
// Versione e fonti dei valori: docs/AI_ENGINE.md. Nessun valore qui dentro e' una raccomandazione medica.

import type { Dimension, EngineDomain } from "@/lib/engine/taxonomy";

export type Level = "beginner" | "intermediate" | "advanced";
export type Range = [number, number];

// Prescrizione tipo per una dimensione su un movimento di forza (livello-dipendente).
export type StrengthRx = { sets: Range; reps: Range; pct: Range; rpe: Range; restSec: Range; tempo?: string };

export type DomainRules = {
  label: string;
  // Sedute settimanali consigliate (min/max) per questo dominio come priorita' primaria.
  weeklyFrequency: Range;
  // Giorni minimi di recupero tra due sedute ad alta intensita' dello stesso pattern.
  minDaysBetweenHeavy: number;
  // Metrica con cui si valuta il progresso (per la fase di adattamento).
  evaluation: string[];
  // Progressione tipica per microciclo (descrizione + parametro numerico usato dal motore).
  progression: { variable: "pct" | "reps" | "volume" | "density" | "duration" | "skill"; weeklyStep: number; note: string };
};

export type MethodConfig = {
  version: string;
  strength: Record<Level, Record<"neurale" | "muscolare", StrengthRx>>;
  domains: Record<EngineDomain, DomainRules>;
  // Metabolico: durata del lavoro (minuti) per schema, e RPE tipico.
  metabolic: { amrapMinutes: Range; emomMinutes: Range; forTimeCapMinutes: Range; intervalWorkSec: Range; intervalRestRatio: Range; rpe: Range };
  warmup: { minutes: Range; rounds: Range };
  periodization: {
    deloadEveryWeeks: number; // un microciclo di scarico ogni N settimane (>= 4 settimane totali)
    deloadVolumeFactor: number; // moltiplicatore volume (serie)
    deloadIntensityDropPct: number; // punti percentuali sottratti al %1RM
    weeklyVolumeIncrease: number; // incremento di volume settimana su settimana (frazione)
    maxPctCeiling: Record<Level, number>; // tetto del %1RM prescritto
    maxRpeCeiling: Record<Level, number>;
  };
  // Tetti di sicurezza controllati dalla validazione deterministica (anche su proposte modificate o generate dall'AI).
  limits: { maxSessionsPerWeek: number; maxBlocksPerSession: number; maxHeavySessionsPerWeek: Record<Level, number>; maxSetsPerMovementPerSession: number };
};

export const DEFAULT_METHOD: MethodConfig = {
  version: "1.0",
  strength: {
    beginner: {
      neurale: { sets: [3, 4], reps: [3, 5], pct: [70, 80], rpe: [6, 7], restSec: [120, 180], tempo: "20X0" },
      muscolare: { sets: [2, 3], reps: [8, 12], pct: [60, 70], rpe: [6, 7], restSec: [60, 120], tempo: "30X1" },
    },
    intermediate: {
      neurale: { sets: [4, 5], reps: [2, 4], pct: [78, 88], rpe: [7, 8.5], restSec: [150, 240] },
      muscolare: { sets: [3, 4], reps: [6, 10], pct: [65, 78], rpe: [7, 8], restSec: [90, 150], tempo: "30X1" },
    },
    advanced: {
      neurale: { sets: [4, 6], reps: [1, 3], pct: [82, 92], rpe: [8, 9], restSec: [180, 300] },
      muscolare: { sets: [3, 5], reps: [6, 12], pct: [68, 80], rpe: [7.5, 8.5], restSec: [90, 150], tempo: "30X1" },
    },
  },
  domains: {
    powerlifting: { label: "Powerlifting", weeklyFrequency: [2, 4], minDaysBetweenHeavy: 2, evaluation: ["1RM squat/panca/stacco", "carico a RPE fissato", "volume per pattern"], progression: { variable: "pct", weeklyStep: 2.5, note: "+2,5 punti %1RM a settimana nel blocco, scarico a fine mesociclo" } },
    weightlifting: { label: "Weightlifting", weeklyFrequency: [2, 5], minDaysBetweenHeavy: 1, evaluation: ["1RM snatch / clean & jerk", "percentuale di riuscita", "qualita' tecnica"], progression: { variable: "pct", weeklyStep: 2, note: "+2 punti %1RM a settimana su alzate complete, volume tecnico stabile" } },
    ginnastica: { label: "Ginnastica", weeklyFrequency: [2, 4], minDaysBetweenHeavy: 1, evaluation: ["max unbroken", "progressione di skill", "qualita' di esecuzione"], progression: { variable: "skill", weeklyStep: 1, note: "una variabile alla volta: ripetizioni, leva o complessita'" } },
    endurance: { label: "Endurance", weeklyFrequency: [2, 4], minDaysBetweenHeavy: 1, evaluation: ["tempo su distanza", "passo/ritmo a RPE fissato", "volume settimanale"], progression: { variable: "duration", weeklyStep: 0.1, note: "+10% di volume settimanale massimo, un'unica variabile per volta" } },
    metcon: { label: "Metcon / WOD", weeklyFrequency: [1, 3], minDaysBetweenHeavy: 1, evaluation: ["risultato su WOD ripetuti", "tempo/round a parita' di carico", "RPE"], progression: { variable: "density", weeklyStep: 0.05, note: "stesso WOD ripetuto con piu' lavoro nello stesso tempo (+5%)" } },
    forza: { label: "Forza generale", weeklyFrequency: [2, 4], minDaysBetweenHeavy: 2, evaluation: ["carico a RPE fissato", "volume per pattern"], progression: { variable: "volume", weeklyStep: 0.1, note: "doppia progressione: prima ripetizioni, poi carico" } },
  },
  metabolic: { amrapMinutes: [6, 15], emomMinutes: [8, 20], forTimeCapMinutes: [8, 20], intervalWorkSec: [20, 240], intervalRestRatio: [0.5, 2], rpe: [6, 9] },
  warmup: { minutes: [8, 15], rounds: [2, 3] },
  periodization: {
    deloadEveryWeeks: 4,
    deloadVolumeFactor: 0.6,
    deloadIntensityDropPct: 10,
    weeklyVolumeIncrease: 0.05,
    maxPctCeiling: { beginner: 82, intermediate: 90, advanced: 95 },
    maxRpeCeiling: { beginner: 7.5, intermediate: 9, advanced: 9.5 },
  },
  limits: { maxSessionsPerWeek: 7, maxBlocksPerSession: 8, maxHeavySessionsPerWeek: { beginner: 2, intermediate: 3, advanced: 4 }, maxSetsPerMovementPerSession: 10 },
};

export type MethodOverrides = { [K in keyof MethodConfig]?: K extends "version" ? string : Partial<MethodConfig[K]> | MethodConfig[K] };

function deepMerge<T>(base: T, over: unknown): T {
  if (over === undefined || over === null) return base;
  if (Array.isArray(base) || typeof base !== "object" || base === null) return (over as T) ?? base;
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const k of Object.keys(over as object)) {
    const bv = (base as Record<string, unknown>)[k];
    out[k] = bv !== undefined ? deepMerge(bv, (over as Record<string, unknown>)[k]) : (over as Record<string, unknown>)[k];
  }
  return out as T;
}

export function mergeMethod(overrides?: MethodOverrides | null): MethodConfig {
  return deepMerge(DEFAULT_METHOD, overrides ?? undefined);
}

const okRange = (r: Range, lo: number, hi: number) => Array.isArray(r) && r.length === 2 && Number.isFinite(r[0]) && Number.isFinite(r[1]) && r[0] <= r[1] && r[0] >= lo && r[1] <= hi;

// Validazione: un metodo personalizzato che viola questi vincoli viene rifiutato (si resta sul default).
export function validateMethod(m: MethodConfig): string[] {
  const issues: string[] = [];
  for (const lvl of ["beginner", "intermediate", "advanced"] as Level[]) {
    for (const dim of ["neurale", "muscolare"] as const) {
      const r = m.strength[lvl]?.[dim];
      const tag = `strength.${lvl}.${dim}`;
      if (!r) { issues.push(`${tag}: mancante`); continue; }
      if (!okRange(r.sets, 1, 12)) issues.push(`${tag}.sets fuori intervallo (1-12)`);
      if (!okRange(r.reps, 1, 30)) issues.push(`${tag}.reps fuori intervallo (1-30)`);
      if (!okRange(r.pct, 30, 100)) issues.push(`${tag}.pct fuori intervallo (30-100)`);
      if (!okRange(r.rpe, 1, 10)) issues.push(`${tag}.rpe fuori intervallo (1-10)`);
      if (!okRange(r.restSec, 0, 600)) issues.push(`${tag}.restSec fuori intervallo (0-600)`);
      if (m.periodization.maxPctCeiling[lvl] < r.pct[1]) issues.push(`${tag}: %1RM massimo oltre il tetto del livello`);
      if (m.periodization.maxRpeCeiling[lvl] < r.rpe[1]) issues.push(`${tag}: RPE massimo oltre il tetto del livello`);
    }
  }
  const p = m.periodization;
  if (!(p.deloadVolumeFactor > 0 && p.deloadVolumeFactor <= 1)) issues.push("periodization.deloadVolumeFactor deve essere in (0,1]");
  if (!(p.deloadEveryWeeks >= 2 && p.deloadEveryWeeks <= 8)) issues.push("periodization.deloadEveryWeeks deve essere 2-8");
  if (!(p.weeklyVolumeIncrease >= 0 && p.weeklyVolumeIncrease <= 0.2)) issues.push("periodization.weeklyVolumeIncrease deve essere 0-0,2");
  for (const [k, d] of Object.entries(m.domains)) if (!okRange(d.weeklyFrequency, 0, 7)) issues.push(`domains.${k}.weeklyFrequency non valida`);
  return issues;
}

export function dimensionOfDomain(domain: EngineDomain): Dimension[] {
  // Dimensioni TIPICAMENTE sollecitate dal lavoro principale del dominio (per scegliere la sequenza delle sedute; la classificazione
  // della singola prescrizione resta quella numerica di taxonomy.classifyPrescription).
  switch (domain) {
    case "powerlifting": return ["neurale", "muscolare"];
    case "weightlifting": return ["neurale", "muscolare"];
    case "ginnastica": return ["neurale", "muscolare"];
    case "endurance": return ["metabolica"];
    case "metcon": return ["metabolica"];
    default: return ["muscolare", "neurale"];
  }
}
