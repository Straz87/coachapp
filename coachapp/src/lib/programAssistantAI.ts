import OpenAI from "openai";
import { normalizeEntry, getBlockScoresRaw, BLOCK_TYPES, type Block } from "@/lib/workoutTypes";
import type { AssistantProfile, LocalProposal } from "@/lib/programAssistant";
import { buildAthleteProfile, generateProgram, isAvailable, MOVEMENTS, movementById, findMovement, movementsIn, MAX_ENGINE_WEEKS, ENGINE_VERSION, type EngineProposal, type MaxInput, type HistoryInput } from "@/lib/engine";
import { recentMovementIds } from "@/lib/programAssistant";

export const AI_MAX_BODY_BYTES = 4096;
export const AI_MAX_OUTPUT_TOKENS = 12000;

export type ProgramAssistantRequest = {
  clientId: string;
  goal: string;
  weeks: number;
  sessionsPerWeek: number;
};

export type SafeHistorySession = {
  recentIndex: number;
  daysAgo: number | null;
  activityType: string;
  completed: true;
  fatigue: number | null;
  blocks: Array<{
    type: string;
    exercise: string;
    prescribedRpe: number | null;
    results: Array<{ metric: string; values: number[] }>;
  }>;
};

export type ProgramAssistantContext = {
  goalCategories: string[];
  requestedWeeks: number;
  requestedSessionsPerWeek: number;
  profile: {
    primaryGoalCategories: string[];
    secondaryGoalCategories: string[];
    experience: "beginner" | "intermediate" | "advanced" | "unknown";
    sportsBackground: string[];
    sessionsPerWeek: number | null;
    minutesPerSession: number | null;
    availableDays: string[];
    equipment: string[];
    preferredExercises: string[];
    dislikedExercises: string[];
  };
  recentCompletedTraining: SafeHistorySession[];
};

const GOAL_TAGS: Array<[string, string[]]> = [
  ["strength", ["forza", "strength", "massimale", "alzata", "powerlifting"]],
  ["power", ["potenza", "power", "esplosiv"]],
  ["hypertrophy", ["ipertrofia", "massa", "muscolo", "bodybuilding"]],
  ["conditioning", ["condizionamento", "metcon", "fiato", "conditioning", "capacità di lavoro"]],
  ["endurance", ["resistenza", "endurance", "corsa", "running", "ciclismo", "cycling", "nuoto", "swimming"]],
  ["technical skill", ["tecnica", "abilità", "skill", "ginnastica", "weightlifting"]],
  ["mobility", ["mobilità", "mobility", "flessibilità", "flexibility"]],
  ["body composition", ["composizione corporea", "dimagr", "perdere peso", "peso corporeo"]],
  ["CrossFit competition", ["crossfit", "open", "gara", "competizione"]],
];

const SPORT_TAGS: Array<[string, string[]]> = [
  ["strength training", ["pesi", "forza", "powerlifting", "bodybuilding"]],
  ["CrossFit", ["crossfit", "cross fit"]],
  ["running", ["corsa", "running", "atletica"]],
  ["cycling", ["ciclismo", "bicicletta", "cycling"]],
  ["swimming", ["nuoto", "swimming"]],
  ["gymnastics", ["ginnastica", "gymnastics"]],
  ["combat sport", ["boxe", "pugilato", "arti marziali", "judo", "karate"]],
  ["team sport", ["calcio", "basket", "pallavolo", "rugby", "football", "volley"]],
];

const HEALTH_TERMS = /\b(infortun\w*|dolor\w*|patolog\w*|malatt\w*|diagnos\w*|terapi\w*|farmac\w*|medicazion\w*|chirurg\w*|operazion\w*|riabilit\w*|gravid\w*|intervent\w*|injur\w*|pain|disease|diagnos\w*|medication|surgery|rehab\w*|pregnan\w*)\b/i;

function normalized(value: string) {
  return value.toLocaleLowerCase("it-IT").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function hasAny(value: string, terms: string[]) {
  const text = normalized(value);
  return terms.some((term) => text.includes(normalized(term)));
}

export function containsHealthDetails(value: string) {
  return HEALTH_TERMS.test(value);
}

export function isValidProgramRequest(value: unknown): value is ProgramAssistantRequest {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const body = value as Record<string, unknown>;
  if (Object.keys(body).some((key) => !["clientId", "goal", "weeks", "sessionsPerWeek"].includes(key))) return false;
  return typeof body.clientId === "string"
    && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.clientId)
    && typeof body.goal === "string" && body.goal.trim().length >= 2 && body.goal.trim().length <= 300
    && Number.isInteger(body.weeks) && Number(body.weeks) >= 1 && Number(body.weeks) <= MAX_ENGINE_WEEKS
    && Number.isInteger(body.sessionsPerWeek) && Number(body.sessionsPerWeek) >= 1 && Number(body.sessionsPerWeek) <= 7;
}

function goalCategories(value: string | null | undefined) {
  if (!value) return [];
  return GOAL_TAGS.filter(([, words]) => hasAny(value, words)).map(([tag]) => tag);
}

function safeMovementTags(value: string | null | undefined) {
  if (!value) return [];
  return movementsIn(value).map((m) => m.name);
}

function experienceLevel(value: string | null | undefined): ProgramAssistantContext["profile"]["experience"] {
  if (!value) return "unknown";
  if (hasAny(value, ["principiante", "inizio", "base", "meno di un anno"])) return "beginner";
  if (hasAny(value, ["avanzat", "agonist", "competitiv", "oltre 5 anni"])) return "advanced";
  if (hasAny(value, ["intermedio", "intermediate", "1-5 anni", "da 1 a 5 anni"])) return "intermediate";
  return "unknown";
}

function safeEquipment(value: string | null | undefined) {
  if (!value) return [];
  const equipment: Array<[string, string[]]> = [
    ["barbell", ["bilanciere", "barbell"]],
    ["dumbbells", ["manubri", "dumbbell"]],
    ["kettlebells", ["kettlebell", "kb"]],
    ["machines", ["macchine", "machine", "cavi", "palestra completa"]],
    ["bodyweight", ["corpo libero", "bodyweight"]],
    ["rower", ["rower", "remoergometro"]],
    ["bike", ["bike", "cyclette", "airbike"]],
    ["running track", ["tapis roulant", "track", "pista"]],
  ];
  return equipment.filter(([, words]) => hasAny(value, words)).map(([tag]) => tag);
}

function safeDays(value: string | null | undefined) {
  if (!value) return [];
  const days: Array<[string, string[]]> = [
    ["monday", ["lunedì", "lunedi"]], ["tuesday", ["martedì", "martedi"]],
    ["wednesday", ["mercoledì", "mercoledi"]], ["thursday", ["giovedì", "giovedi"]],
    ["friday", ["venerdì", "venerdi"]], ["saturday", ["sabato"]], ["sunday", ["domenica"]],
  ];
  return days.filter(([, words]) => hasAny(value, words)).map(([day]) => day);
}

function validActivityType(value: unknown) {
  return value === "Palestra" || value === "Metcon" || value === "Sollevamento pesi" ? value : "Altro";
}

function safeBlockType(value: unknown) {
  return typeof value === "string" && BLOCK_TYPES.includes(value) ? value : "Altro";
}

function numericResult(value: unknown) {
  if (typeof value !== "string" || value.length > 32) return null;
  // Keep only an observed numeric value. Never pass client-entered free text.
  const match = value.trim().match(/^(-?\d{1,6}(?:[.,]\d{1,3})?)(?:\s*(?:kg|lb|rep(?:s)?|rounds?|giri|m|min|sec|w|kcal))?$/i);
  return match ? Number(match[1].replace(",", ".")) : null;
}

function safeHistory(rows: unknown[]): SafeHistorySession[] {
  const today = new Date();
  const sessions: SafeHistorySession[] = [];
  rows.forEach((rawRow, rowIndex) => {
    const row = rawRow as Record<string, unknown>;
    if (row.completed !== true) return;
    const date = typeof row.date === "string" ? new Date(`${row.date}T12:00:00Z`) : null;
    const daysAgo = date && Number.isFinite(date.getTime()) ? Math.max(0, Math.min(365, Math.floor((today.getTime() - date.getTime()) / 86400000))) : null;
    const rawBlocks = Array.isArray(row.blocks) ? row.blocks.slice(0, 12) : [];
    const scoreObject = row.client_scores && typeof row.client_scores === "object" ? row.client_scores as Record<string, unknown> : {};
    const blocks = rawBlocks.flatMap((rawBlock, blockIndex) => {
      if (!rawBlock || typeof rawBlock !== "object") return [];
      const source = rawBlock as Partial<Block>;
      const movement = typeof source.exerciseName === "string" ? findMovement(source.exerciseName)?.name : undefined;
      if (!movement) return [];
      const results: SafeHistorySession["blocks"][number]["results"] = [];
      const scoreConfigs = getBlockScoresRaw(source as Block).slice(0, 3);
      scoreConfigs.forEach((score, scoreIndex) => {
        const key = scoreIndex === 0 ? String(blockIndex) : `${blockIndex}:${scoreIndex}`;
        const entry = normalizeEntry(scoreObject[key]);
        const values = (entry?.values || []).map(numericResult).filter((value): value is number => value !== null).slice(0, 10);
        if (values.length) {
          const metric = ["peso", "for_time", "amrap", "amrap_rep", "reps", "calorie", "distanza", "watt", "feedback"].includes(score.type) ? score.type : "numeric result";
          results.push({ metric, values });
        }
      });
      const rpe = typeof source.rpe === "number" && source.rpe >= 1 && source.rpe <= 10 ? source.rpe : null;
      return [{ type: safeBlockType(source.type), exercise: movement, prescribedRpe: rpe, results }];
    });
    if (!blocks.length) return;
    sessions.push({
      recentIndex: rowIndex + 1,
      daysAgo,
      activityType: validActivityType(row.activity_type),
      completed: true,
      fatigue: typeof row.fatigue === "number" && row.fatigue >= 0 && row.fatigue <= 10 ? row.fatigue : null,
      blocks,
    });
  });
  return sessions.slice(0, 12);
}

export function buildSafeProgramContext(input: {
  goal: string;
  weeks: number;
  sessionsPerWeek: number;
  profile: AssistantProfile;
  historyRows: unknown[];
}): ProgramAssistantContext {
  const experience = [experienceLevel(input.profile.induction_experience), experienceLevel(input.profile.induction_sports_background)];
  const strongestExperience = experience.includes("advanced") ? "advanced" : experience.includes("intermediate") ? "intermediate" : experience.includes("beginner") ? "beginner" : "unknown";
  return {
    goalCategories: goalCategories(input.goal),
    requestedWeeks: input.weeks,
    requestedSessionsPerWeek: input.sessionsPerWeek,
    profile: {
      primaryGoalCategories: goalCategories(input.profile.induction_goal),
      secondaryGoalCategories: goalCategories(input.profile.induction_secondary_goals),
      experience: strongestExperience,
      sportsBackground: SPORT_TAGS.filter(([, words]) => hasAny(input.profile.induction_sports_background || "", words)).map(([tag]) => tag),
      sessionsPerWeek: typeof input.profile.induction_days_per_week === "number" && input.profile.induction_days_per_week >= 1 && input.profile.induction_days_per_week <= 7 ? input.profile.induction_days_per_week : null,
      minutesPerSession: typeof input.profile.induction_session_duration_minutes === "number" && input.profile.induction_session_duration_minutes >= 20 && input.profile.induction_session_duration_minutes <= 180 ? input.profile.induction_session_duration_minutes : null,
      availableDays: safeDays(input.profile.induction_availability_notes),
      equipment: safeEquipment(input.profile.induction_equipment),
      preferredExercises: safeMovementTags(input.profile.induction_preferences),
      dislikedExercises: safeMovementTags(input.profile.induction_dislikes),
    },
    recentCompletedTraining: safeHistory(input.historyRows),
  };
}

const METHOD_INSTRUCTIONS = `Sei il selettore di movimenti dell'AI Engine Hybridmethod (metodo versione ${ENGINE_VERSION}, vedi docs/AI_ENGINE.md).
Le regole di programmazione sono DETERMINISTICHE e gia' applicate dal motore: periodizzazione, dimensioni neurale/muscolare/metabolica, serie, ripetizioni, %1RM, RPE, recuperi, scarichi. Tu NON le modifichi e NON scrivi prescrizioni.
Il tuo compito, per ciascuna seduta della bozza che ti viene data:
- scegliere da 1 a 3 movementIds ESCLUSIVAMENTE dall'elenco allowedMovementIds, coerenti con dominio, dimensione e pattern della seduta (puoi tenere quelli gia' proposti), variando rispetto allo storico recente e rispettando preferenze e movimenti da evitare;
- scrivere una motivazione breve (massimo 280 caratteri) del perche' di quella scelta per questo atleta, basata solo sui dati del contesto;
- fornire un riepilogo (massimo 600 caratteri) e al massimo 6 note di revisione per il trainer (assunzioni, dati mancanti).
Vincoli: non inventare carichi, massimali, risultati o capacita' non presenti nel contesto; non indicare kg ne' percentuali; non usare ne' dedurre dati sanitari; il trainer approva e modifica tutto prima del salvataggio. Restituisci solo JSON conforme allo schema.`;

export const AI_SELECTION_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    summary: { type: "string" },
    reviewNotes: { type: "array", items: { type: "string" } },
    sessions: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          weekNumber: { type: "integer", minimum: 1, maximum: MAX_ENGINE_WEEKS },
          dayIndex: { type: "integer", minimum: 0, maximum: 6 },
          movementIds: { type: "array", items: { type: "string" } },
          rationale: { type: "string" },
        },
        required: ["weekNumber", "dayIndex", "movementIds", "rationale"],
      },
    },
  },
  required: ["summary", "reviewNotes", "sessions"],
};

const LOAD_CLAIM = /\b\d+(?:[.,]\d+)?\s*(?:kg|lb|chilogrammi?)\b|\b\d+(?:[.,]\d+)?\s*%\s*(?:del\s+)?(?:1\s*rm|massimale)?/i;

export type AISelection = { summary: string; reviewNotes: string[]; sessions: { weekNumber: number; dayIndex: number; movementIds: string[]; rationale: string }[] };

// Valida la risposta dell'AI contro la bozza deterministica: stesse sedute (settimana/giorno), movimenti solo dal catalogo ammesso,
// nessun carico o percentuale nel testo. Qualunque scostamento -> errore (il chiamante ricade sul motore locale).
export function parseAndValidateSelection(raw: string, draft: Pick<EngineProposal, "sessions">, allowed: Set<string>): AISelection {
  let value: unknown;
  try { value = JSON.parse(raw); } catch { throw new Error("invalid_json"); }
  if (!value || typeof value !== "object") throw new Error("invalid_output");
  const data = value as Record<string, unknown>;
  if (typeof data.summary !== "string" || data.summary.length > 1200 || !Array.isArray(data.reviewNotes) || data.reviewNotes.length > 12 || !Array.isArray(data.sessions)) throw new Error("invalid_output");
  if (LOAD_CLAIM.test(data.summary)) throw new Error("invented_load");
  if (data.sessions.length !== draft.sessions.length) throw new Error("invalid_session_count");
  const expected = new Set(draft.sessions.map((s) => `${s.weekNumber}:${s.dayIndex}`));
  const seen = new Set<string>();
  const sessions = data.sessions.map((rawSession) => {
    if (!rawSession || typeof rawSession !== "object") throw new Error("invalid_session");
    const x = rawSession as Record<string, unknown>;
    if (!Number.isInteger(x.weekNumber) || !Number.isInteger(x.dayIndex)) throw new Error("invalid_session");
    const key = `${x.weekNumber}:${x.dayIndex}`;
    if (!expected.has(key)) throw new Error("unknown_session");
    if (seen.has(key)) throw new Error("duplicate_session_day");
    seen.add(key);
    if (!Array.isArray(x.movementIds) || x.movementIds.length > 3 || x.movementIds.some((id) => typeof id !== "string" || !allowed.has(id))) throw new Error("movement_not_allowed");
    if (typeof x.rationale !== "string" || x.rationale.length > 400) throw new Error("invalid_session");
    if (LOAD_CLAIM.test(x.rationale)) throw new Error("invented_load");
    return { weekNumber: Number(x.weekNumber), dayIndex: Number(x.dayIndex), movementIds: x.movementIds as string[], rationale: x.rationale.trim() };
  });
  const reviewNotes = data.reviewNotes.map((note) => {
    if (typeof note !== "string" || note.length > 300) throw new Error("invalid_review_note");
    if (LOAD_CLAIM.test(note)) throw new Error("invented_load");
    return note;
  });
  return { summary: data.summary.trim(), reviewNotes, sessions };
}

export function buildEngineDraft(input: { goal: string; weeks: number; sessionsPerWeek: number; profile: AssistantProfile; historyRows: unknown[]; maxRows?: MaxInput[]; todayIso?: string; forcedMovements?: Record<string, string[]> }) {
  const rows = (input.historyRows || []) as Array<Record<string, unknown>>;
  const history: HistoryInput[] = rows.map((r) => ({ date: String(r.date || ""), completed: r.completed === true, completedOn: typeof r.completed_at === "string" ? r.completed_at.slice(0, 10) : null, fatigue: typeof r.fatigue === "number" ? r.fatigue : null }));
  const todayIso = input.todayIso ?? new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const profile = buildAthleteProfile({ questionnaire: input.profile, maxes: input.maxRows, history, todayIso });
  const recent = recentMovementIds(rows.map((r) => ({ date: String(r.date || ""), title: "", activity_type: null, completed: true, blocks: Array.isArray(r.blocks) ? (r.blocks as Block[]) : [] })));
  const draft = generateProgram({ goal: input.goal, weeks: input.weeks, sessionsPerWeek: input.sessionsPerWeek, profile, recentMovementIds: recent, todayIso, forcedMovements: input.forcedMovements });
  return { profile, draft };
}

export async function generateOpenAIProposal(input: {
  goal: string;
  weeks: number;
  sessionsPerWeek: number;
  profile: AssistantProfile;
  historyRows: unknown[];
  maxRows?: MaxInput[];
}): Promise<LocalProposal> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error("ai_not_configured");
  const model = process.env.OPENAI_MODEL?.trim() || "gpt-5.4-mini";
  if (model.length > 100 || !/^[a-zA-Z0-9._-]+$/.test(model)) throw new Error("invalid_model_config");

  // 1) Il motore deterministico costruisce la bozza (struttura, dimensioni, volumi, carichi).
  const { profile, draft } = buildEngineDraft(input);
  const equipment = profile.equipment.value ?? [];
  const disliked = new Set(profile.disliked.value ?? []);
  const allowed = new Set(MOVEMENTS.filter((m) => isAvailable(m, equipment) && !disliked.has(m.id)).map((m) => m.id));

  // 2) L'AI vede solo categorie, esiti numerici anonimi e la bozza: nessun nome, nota libera o dato sanitario. Dei massimali sa solo SE esistono.
  const context = {
    ...buildSafeProgramContext(input),
    engine: {
      version: ENGINE_VERSION,
      recordedMaxMovementIds: (profile.maxes.value ?? []).map((m) => m.movementId).filter((id): id is string => !!id),
      missingData: profile.missing,
      weeks: draft.macro.microcycles.map((m) => ({ week: m.week, phase: m.phase, deload: m.deload })),
      draftSessions: draft.sessions.map((s) => ({ weekNumber: s.weekNumber, dayIndex: s.dayIndex, dimension: s.dimension, domain: s.domain, movementIds: s.movementIds })),
      allowedMovements: [...allowed].map((id) => { const m = movementById(id)!; return { id, domain: m.domain, pattern: m.pattern, role: m.role }; }),
    },
  };
  const output = await new OpenAI({ apiKey, timeout: 45_000, maxRetries: 0 }).responses.create({
    model,
    store: false,
    max_output_tokens: AI_MAX_OUTPUT_TOKENS,
    input: [
      { role: "system", content: `${METHOD_INSTRUCTIONS}\n\nNon ripetere dati identificativi: il contesto non li contiene.` },
      { role: "user", content: JSON.stringify(context) },
    ],
    text: { format: { type: "json_schema", name: "hybridmethod_movement_selection", strict: true, schema: AI_SELECTION_SCHEMA } },
  }, { signal: AbortSignal.timeout(50_000) });

  // 3) La risposta e' validata e RI-APPLICATA dal motore: l'AI sceglie i movimenti, le regole decidono tutto il resto.
  const selection = parseAndValidateSelection(output.output_text || "", draft, allowed);
  const forced: Record<string, string[]> = {};
  for (const s of selection.sessions) if (s.movementIds.length) forced[`${s.weekNumber}:${s.dayIndex}`] = s.movementIds;
  const { draft: final } = buildEngineDraft({ ...input, forcedMovements: forced });
  const byKey = new Map(selection.sessions.map((s) => [`${s.weekNumber}:${s.dayIndex}`, s.rationale]));
  const sessions = final.sessions.map((s) => {
    const note = byKey.get(`${s.weekNumber}:${s.dayIndex}`);
    return note ? { ...s, rationale: [...s.rationale, `Motivazione AI: ${note}`] } : s;
  });
  return {
    ...final,
    sessions,
    summary: `${selection.summary} ${final.summary}`.trim(),
    reviewNotes: [...selection.reviewNotes, ...final.reviewNotes, "Verifica nel profilo le eventuali limitazioni e approva ogni seduta prima di assegnarla."],
    hasLimitationsToReview: final.hasLimitationsToReview,
    source: "openai",
  };
}
