// Generatore deterministico di programmazione: profilo -> macrociclo -> microcicli -> sedute, con motivazioni e validazione.
// Non chiama l'AI e non scrive nel database. L'AI (programAssistantAI) puo' solo scegliere tra movimenti del catalogo e spiegare;
// la prescrizione (serie, rip., %1RM, RPE, recuperi) esce sempre da qui.

import type { Block } from "@/lib/workoutTypes";
import { buildAthleteProfile, effective, primaryDomains, type AthleteProfile } from "@/lib/engine/profile";
import { DEFAULT_METHOD, validateMethod, type Level, type MethodConfig } from "@/lib/engine/method";
import { allocateDimensions, planMacrocycle, PHASE_LABEL, type Macrocycle } from "@/lib/engine/periodization";
import { buildSession } from "@/lib/engine/sessionBuilder";
import { checkProposal, type Issue } from "@/lib/engine/validate";
import { DIMENSION_LABEL, type Dimension, type EngineDomain } from "@/lib/engine/taxonomy";

export const ENGINE_VERSION = "1.0";
export const MAX_ENGINE_WEEKS = 12;

export type EngineSession = {
  weekNumber: number;
  dayIndex: number;
  focus: string;
  title: string;
  activityType: string;
  blocks: Block[];
  // Aggiunte del motore (il trainer le vede nel pannello; non vengono salvate nella seduta):
  rationale: string[];
  dimension: Dimension;
  domain: EngineDomain;
  phase: string;
  deload: boolean;
  movementIds: string[];
  needsMax: string[];
};

export type EngineProposal = {
  summary: string;
  reviewNotes: string[];
  hasLimitationsToReview: boolean;
  historyCount: number;
  sessions: EngineSession[];
  source: "local" | "openai";
  engineVersion: string;
  macro: Macrocycle;
  issues: Issue[];
  profile: ProfileSnapshot;
};

// Cio' che il trainer vede del profilo: provenienza di ogni dato, senza testo libero ne' dati sensibili.
export type ProfileSnapshot = {
  level: { status: string; value: Level | null };
  goals: { status: string; value: string[] | null };
  daysPerWeek: { status: string; value: number | null };
  minutesPerSession: { status: string; value: number | null };
  equipment: { status: string; value: string[] | null };
  maxesRecorded: number;
  testsRecorded: number;
  completedSessions: number;
  recordedFrequencyPerWeek: number | null;
  avgFatigue: number | null;
  assessments: { count: number; lastOn: string | null; hasInitial: boolean; missingAreas: string[]; dueRetests: number };
  missing: string[];
  assumptions: string[];
};

export function snapshotProfile(p: AthleteProfile): ProfileSnapshot {
  return {
    level: { status: p.level.status, value: p.level.value },
    goals: { status: p.goals.status, value: p.goals.value as string[] | null },
    daysPerWeek: { status: p.daysPerWeek.status, value: p.daysPerWeek.value },
    minutesPerSession: { status: p.minutesPerSession.status, value: p.minutesPerSession.value },
    equipment: { status: p.equipment.status, value: p.equipment.value as string[] | null },
    maxesRecorded: p.maxes.value?.length ?? 0,
    testsRecorded: p.tests.value?.length ?? 0,
    completedSessions: p.history.completedSessions,
    recordedFrequencyPerWeek: p.history.recordedFrequencyPerWeek,
    avgFatigue: p.history.avgFatigue,
    assessments: { count: p.assessments.count, lastOn: p.assessments.lastOn, hasInitial: p.assessments.hasInitial, missingAreas: p.assessments.missingAreas, dueRetests: p.assessments.dueRetests.length },
    missing: p.missing,
    assumptions: p.assumptions,
  };
}

const WEEKDAY = ["lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabato", "domenica"];
const STANDARD_DAYS: Record<number, number[]> = { 1: [0], 2: [0, 3], 3: [0, 2, 4], 4: [0, 1, 3, 5], 5: [0, 1, 2, 4, 5], 6: [0, 1, 2, 3, 4, 5], 7: [0, 1, 2, 3, 4, 5, 6] };

// Giorni della settimana: quelli dichiarati disponibili (distanziati), altrimenti lo schema standard.
export function pickDays(count: number, available: number[]): { days: number[]; declared: boolean } {
  if (available.length >= count && count > 0) {
    // sceglie i giorni piu' distanziati tra quelli disponibili
    const sorted = [...available].sort((a, b) => a - b);
    const chosen: number[] = [];
    for (let i = 0; i < count; i++) chosen.push(sorted[Math.min(sorted.length - 1, Math.round((i * (sorted.length - 1)) / Math.max(1, count - 1)))]);
    const uniq = Array.from(new Set(chosen));
    for (const d of sorted) { if (uniq.length >= count) break; if (!uniq.includes(d)) uniq.push(d); }
    return { days: uniq.sort((a, b) => a - b), declared: true };
  }
  return { days: STANDARD_DAYS[count] || STANDARD_DAYS[3], declared: false };
}

// Quali domini servono a quali dimensioni, dall'obiettivo.
function domainForDimension(dim: Dimension, goalDomains: EngineDomain[], rot: number): EngineDomain {
  const strength = goalDomains.filter((d) => ["powerlifting", "weightlifting", "ginnastica", "forza"].includes(d));
  const cond = goalDomains.filter((d) => d === "endurance" || d === "metcon");
  if (dim === "metabolica") return cond.length ? cond[rot % cond.length] : "metcon";
  return strength.length ? strength[rot % strength.length] : "forza";
}

export type GenerateInput = {
  goal: string;
  weeks: number;
  sessionsPerWeek: number;
  profile: AthleteProfile;
  method?: MethodConfig;
  recentMovementIds?: string[];
  forcedMovements?: Record<string, string[]>; // chiave "settimana:giorno" -> id movimenti scelti (es. dall'AI)
  todayIso?: string;
  // Gruppo: la struttura e' condivisa, i carichi si risolvono per atleta dalle percentuali.
  group?: { memberNames: string[]; membersWithoutMax: { name: string; movements: string[] }[] };
};

export function generateProgram(input: GenerateInput): EngineProposal {
  const method = input.method ?? DEFAULT_METHOD;
  const mIssues = validateMethod(method);
  if (mIssues.length) throw new Error(`invalid_method: ${mIssues[0]}`);
  if (!Number.isInteger(input.weeks) || input.weeks < 1 || input.weeks > MAX_ENGINE_WEEKS) throw new Error("invalid_weeks");
  if (!Number.isInteger(input.sessionsPerWeek) || input.sessionsPerWeek < 1 || input.sessionsPerWeek > method.limits.maxSessionsPerWeek) throw new Error("invalid_sessions");
  const goal = (input.goal || "").trim();
  if (!goal) throw new Error("invalid_goal");

  const eff = effective(input.profile);
  const goalDomains = primaryDomains(input.profile, goal);
  const mainDomain: EngineDomain = goalDomains[0] ?? "forza";
  const macro = planMacrocycle({ totalWeeks: input.weeks, level: eff.level, domain: mainDomain, method });
  const { days, declared } = pickDays(input.sessionsPerWeek, eff.days);
  const recent = new Set(input.recentMovementIds ?? []);
  const fatigueHigh = (input.profile.history.avgFatigue ?? 0) >= 7.5 && input.profile.history.fatigueSamples >= 3;

  const sessions: EngineSession[] = [];
  for (const micro of macro.microcycles) {
    const dims = allocateDimensions(micro.emphasis, input.sessionsPerWeek);
    dims.forEach((dim, i) => {
      const domain = domainForDimension(dim, goalDomains, micro.week + i);
      const dayIndex = days[i];
      const built = buildSession({
        method, level: eff.level, equipment: eff.equipment, minutes: eff.minutes,
        maxByMovement: eff.maxByMovement as Map<string, { kg: number }>,
        preferred: input.profile.preferred.value ?? [], disliked: input.profile.disliked.value ?? [],
        micro, fatigueHigh, sessionIndex: i, recentMovements: recent,
        forced: input.forcedMovements?.[`${micro.week}:${dayIndex}`],
      }, domain, dim);
      built.blocks.forEach((b, bi) => (b.meta?.exercises || []).forEach((r, ri) => { r.id = `eng-${micro.week}-${dayIndex}-${bi}-${ri}`; })); // id stabili: stesso input, stesso output
      const suffix = micro.deload ? " · Scarico" : ` · W${micro.week}`;
      sessions.push({
        weekNumber: micro.week, dayIndex, focus: built.focus,
        title: `${built.title}${suffix}`.slice(0, 95),
        activityType: built.activityType, blocks: built.blocks,
        rationale: [`${PHASE_LABEL[micro.phase]} · ${DIMENSION_LABEL[built.dimension]}: ${micro.note}.`, ...built.why],
        dimension: built.dimension, domain, phase: micro.phase, deload: micro.deload, movementIds: built.movementIds, needsMax: built.needsMax,
      });
    });
  }
  sessions.sort((a, b) => a.weekNumber - b.weekNumber || a.dayIndex - b.dayIndex);

  const issues = checkProposal(sessions, eff.level, method, input.weeks);
  const p = input.profile;
  const reviewNotes: string[] = [];
  for (const a of p.assumptions) reviewNotes.push(a);
  if (!declared) reviewNotes.push(`Giorni non indicati: distribuzione provvisoria ${days.map((d) => WEEKDAY[d]).join(", ")}.`);
  const declaredDays = p.daysPerWeek.value;
  if (declaredDays && input.sessionsPerWeek > declaredDays) reviewNotes.push(`Richieste ${input.sessionsPerWeek} sedute a settimana, ma l'atleta ha dichiarato ${declaredDays} giorni.`);
  const rec = p.history.recordedFrequencyPerWeek;
  if (rec != null && input.sessionsPerWeek > Math.ceil(rec) + 1 && p.history.weeksObserved >= 3) reviewNotes.push(`Frequenza registrata ${rec}/settimana: la proposta ne chiede ${input.sessionsPerWeek}. Valuta un avvio piu' graduale.`);
  const needs = Array.from(new Set(sessions.flatMap((s) => s.needsMax)));
  if (needs.length) reviewNotes.push(`Nessun massimale registrato per: ${needs.join(", ")}. Le sedute usano RPE, non percentuali: registra un test per sbloccare i carichi in %1RM.`);
  if (p.hasLimitationsNote) reviewNotes.push("Nel profilo ci sono note su limitazioni: il motore non le legge. Controllale e adatta la proposta prima di approvarla.");
  if (input.group) {
    reviewNotes.push("Gruppo: la struttura e' condivisa; i carichi in % si calcolano sul massimale di ciascun atleta e i risultati restano individuali.");
    for (const m of input.group.membersWithoutMax) if (m.movements.length) reviewNotes.push(`${m.name}: senza massimale per ${m.movements.join(", ")} (vedra' solo RPE).`);
  }
  for (const i of issues) reviewNotes.push(`Controllo metodo: ${i.message}`);

  const lvlTxt = p.level.status === "declared" ? `livello ${eff.level}` : "livello non dichiarato (prudente)";
  const dimCount = sessions.reduce((a, s) => { a[s.dimension] += 1; return a; }, { neurale: 0, muscolare: 0, metabolica: 0 } as Record<Dimension, number>);
  const summary = `Programmazione di ${input.weeks} ${input.weeks === 1 ? "settimana" : "settimane"}, ${input.sessionsPerWeek} sedute a settimana (${lvlTxt}, dominio ${method.domains[mainDomain].label}). Sedute: ${dimCount.neurale} neurali, ${dimCount.muscolare} muscolari, ${dimCount.metabolica} metaboliche. ${macro.rationale.join(" ")}`;

  return {
    summary, reviewNotes, hasLimitationsToReview: p.hasLimitationsNote, historyCount: p.history.completedSessions, sessions,
    source: "local", engineVersion: ENGINE_VERSION, macro, issues, profile: snapshotProfile(p),
  };
}

export { buildAthleteProfile };
