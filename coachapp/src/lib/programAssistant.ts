// Generatore locale del Program Assistant: e' il motore deterministico Hybridmethod (src/lib/engine), senza AI e senza servizi esterni.
// Questa facciata mantiene i tipi e la firma storici usati dal pannello e dai test.

import type { Block } from "@/lib/workoutTypes";
import { buildAthleteProfile, generateProgram, findMovement, type EngineProposal, type EngineSession, type AssessmentInput, type MaxInput, type HistoryInput, type Questionnaire } from "@/lib/engine";

export type AssistantProfile = Questionnaire & {
  induction_recovery_notes?: string | null; // mai letto dal motore
};

export type AssistantHistory = {
  date: string;
  title: string;
  activity_type: string | null;
  blocks: Block[];
  completed: boolean;
  completed_at?: string | null;
  fatigue?: number | null;
};

export type ProposedSession = Omit<EngineSession, "rationale" | "dimension" | "domain" | "phase" | "deload" | "movementIds" | "needsMax"> & Partial<Pick<EngineSession, "rationale" | "dimension" | "domain" | "phase" | "deload" | "movementIds" | "needsMax">>;

export type LocalProposal = Omit<EngineProposal, "sessions" | "source" | "engineVersion" | "macro" | "issues" | "profile"> & {
  sessions: ProposedSession[];
  source?: "local" | "openai";
  engineVersion?: string;
  macro?: EngineProposal["macro"];
  issues?: EngineProposal["issues"];
  profile?: EngineProposal["profile"];
};

const todayRome = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

export function recentMovementIds(history: AssistantHistory[]): string[] {
  const ids = new Set<string>();
  for (const h of history.slice(0, 12)) for (const b of h.blocks || []) {
    const m = findMovement(b.exerciseName);
    if (m) ids.add(m.id);
  }
  return [...ids];
}

export function generateLocalProposal(input: {
  goal: string;
  weeks: number;
  sessionsPerWeek: number;
  profile: AssistantProfile;
  history: AssistantHistory[];
  maxes?: MaxInput[];
  assessments?: AssessmentInput[];
  todayIso?: string;
}): LocalProposal {
  const todayIso = input.todayIso ?? todayRome();
  const history: HistoryInput[] = input.history.map((h) => ({ date: h.date, completed: !!h.completed, completedOn: h.completed_at ? h.completed_at.slice(0, 10) : null, fatigue: h.fatigue ?? null, activity_type: h.activity_type, title: h.title }));
  const profile = buildAthleteProfile({ questionnaire: input.profile, maxes: input.maxes, history, assessments: input.assessments, todayIso });
  return generateProgram({ goal: input.goal, weeks: input.weeks, sessionsPerWeek: input.sessionsPerWeek, profile, recentMovementIds: recentMovementIds(input.history), todayIso });
}
