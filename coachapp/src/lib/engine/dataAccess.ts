// Accesso ai dati per il Program Assistant (lato client, con la sessione e le RLS del trainer) e salvataggio del programma approvato.
// Il salvataggio avviene SOLO tramite `saveApprovedProgram`, chiamato dopo la conferma esplicita del trainer.

import { ensureBlockIds } from "@/lib/workoutTypes";
import { planApproval, sessionDateFor, type ApprovableSession, type ApprovalPlan } from "@/lib/engine/approval";
import type { GroupMemberInput } from "@/lib/engine/group";
import type { AssessmentInput, HistoryInput, MaxInput, Questionnaire } from "@/lib/engine/profile";
import type { AssistantHistory } from "@/lib/programAssistant";

// Tipizzazione volutamente lasca: l'oggetto e' il client Supabase (o un finto client nei test).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

const CLIENT_FIELDS = "induction_goal, induction_secondary_goals, induction_experience, induction_sports_background, induction_days_per_week, induction_session_duration_minutes, induction_availability_notes, induction_equipment, induction_preferences, induction_dislikes, induction_progression_notes, induction_limitations";
const MAX_FIELDS = "exercise_name, value_kg, time_seconds, reps, category, recorded_at";

export async function loadAthleteInputs(db: Db, clientId: string, trainerId: string): Promise<{ questionnaire: Questionnaire; maxes: MaxInput[]; history: AssistantHistory[]; assessments: AssessmentInput[] }> {
  const [c, h, m] = await Promise.all([
    db.from("clients").select(CLIENT_FIELDS).eq("id", clientId).eq("trainer_id", trainerId).maybeSingle(),
    db.from("workout_assignments").select("date, title, activity_type, blocks, completed, completed_at, fatigue").eq("client_id", clientId).eq("trainer_id", trainerId).order("date", { ascending: false }).limit(40),
    db.from("client_maxes").select(MAX_FIELDS).eq("client_id", clientId),
  ]);
  if (c.error || !c.data) throw new Error(c.error?.message || "Profilo cliente non disponibile.");
  if (h.error) throw new Error("Non riesco a leggere lo storico delle sedute. Riprova.");
  if (m.error) throw new Error("Non riesco a leggere i massimali registrati. Riprova.");
  return { questionnaire: c.data as Questionnaire, maxes: (m.data || []) as MaxInput[], history: (h.data || []) as AssistantHistory[], assessments: await loadAssessmentInputs(db, clientId, trainerId) };
}

// Valutazioni (migrazione 034): lettura best-effort. Tabella assente o errore => nessuna valutazione, il motore prosegue come prima.
async function loadAssessmentInputs(db: Db, clientId: string, trainerId: string): Promise<AssessmentInput[]> {
  try {
    const a = await db.from("athlete_assessments").select("id, assessed_on, kind").eq("client_id", clientId).eq("trainer_id", trainerId).order("assessed_on", { ascending: false }).limit(20);
    if (a.error || !a.data?.length) return [];
    const ids = (a.data as { id: string }[]).map((x) => x.id);
    const r = await db.from("assessment_results").select("assessment_id, item_id, label, area, metric, better_when, value, side, note").in("assessment_id", ids);
    if (r.error) return [];
    return (a.data as { id: string; assessed_on: string; kind: AssessmentInput["kind"] }[]).map((x) => ({
      assessed_on: x.assessed_on, kind: x.kind,
      results: ((r.data || []) as any[]).filter((y) => y.assessment_id === x.id).map((y) => ({ item_id: y.item_id, label: y.label, area: y.area, metric: y.metric, better_when: y.better_when, value: Number(y.value), side: y.side, note: y.note })),
    }));
  } catch { return []; }
}

export async function loadGroupInputs(db: Db, groupId: string, trainerId: string): Promise<GroupMemberInput[]> {
  const g = await db.from("workout_groups").select("id, group_members(client_id)").eq("id", groupId).eq("trainer_id", trainerId).maybeSingle();
  if (g.error || !g.data) throw new Error("Gruppo non disponibile.");
  const ids: string[] = ((g.data.group_members || []) as { client_id: string }[]).map((x) => x.client_id);
  if (!ids.length) return [];
  const [cs, ms, hs] = await Promise.all([
    db.from("clients").select(`id, status, profiles:profile_id(full_name), ${CLIENT_FIELDS}`).eq("trainer_id", trainerId).in("id", ids),
    db.from("client_maxes").select(`client_id, ${MAX_FIELDS}`).in("client_id", ids),
    db.from("workout_assignments").select("client_id, date, completed, completed_at, fatigue").eq("trainer_id", trainerId).eq("completed", true).in("client_id", ids),
  ]);
  if (cs.error || ms.error || hs.error) throw new Error("Non riesco a leggere i dati dei partecipanti. Riprova.");
  const rows = (cs.data || []) as (Questionnaire & { id: string; status?: string; profiles?: { full_name?: string } | null })[];
  return rows
    .filter((r) => r.status === undefined || r.status === "attivo" || r.status === "in_scadenza") // solo atleti attivi: i sospesi non vincolano la struttura
    .map((r) => ({
      id: r.id,
      name: r.profiles?.full_name || "Atleta",
      questionnaire: r,
      maxes: ((ms.data || []) as (MaxInput & { client_id: string })[]).filter((x) => x.client_id === r.id),
      history: ((hs.data || []) as (HistoryInput & { client_id: string; completed_at?: string | null })[]).filter((x) => x.client_id === r.id).map((x) => ({ date: x.date, completed: true, completedOn: x.completed_at ? x.completed_at.slice(0, 10) : null, fatigue: x.fatigue ?? null })),
    }));
}

export type SaveTarget = { kind: "client"; clientId: string; trainerId: string } | { kind: "group"; groupId: string; trainerId: string };
export type SaveResult = { saved: number; plan: ApprovalPlan; error?: string };
type SaveArgs = { sessions: ApprovableSession[]; startDate: string; selected: Set<string>; todayIso: string };

const emptyPlan = (): ApprovalPlan => ({ toSave: [], skipped: [] });

// Sola LETTURA: stesso controllo del salvataggio (stesso trainer, stesso cliente/gruppo, stessa tabella del calendario, stesso intervallo di date),
// usato sia per l'anteprima prima della conferma sia dal salvataggio. Non scrive nulla.
export async function planProgramSave(db: Db, target: SaveTarget, args: SaveArgs): Promise<{ plan: ApprovalPlan; error?: string }> {
  const dates = args.sessions.map((s) => sessionDateFor(args.startDate, s.weekNumber, s.dayIndex)).sort();
  if (!dates.length) return { plan: emptyPlan() };
  const table = target.kind === "client" ? "workout_assignments" : "group_workouts";
  const owner = target.kind === "client" ? { col: "client_id", id: target.clientId } : { col: "group_id", id: target.groupId };
  const sel = target.kind === "client" ? "date, title, completed, client_scores" : "date, title";
  const ex = await db.from(table).select(sel).eq(owner.col, owner.id).eq("trainer_id", target.trainerId).gte("date", dates[0]).lte("date", dates[dates.length - 1]);
  if (ex.error) return { plan: emptyPlan(), error: "Non riesco a controllare le sedute gia' presenti. Non ho salvato nulla." };
  const existing = ((ex.data || []) as { date: string; title?: string | null; completed?: boolean | null; client_scores?: Record<string, unknown> | null }[]).map((e) => ({ date: e.date, title: e.title ?? null, completed: e.completed, hasScores: Object.keys(e.client_scores || {}).length > 0 }));
  return { plan: planApproval({ sessions: args.sessions, startDate: args.startDate, selected: args.selected, existing, todayIso: args.todayIso }) };
}

export async function saveApprovedProgram(db: Db, target: SaveTarget, args: SaveArgs): Promise<SaveResult> {
  const { plan, error } = await planProgramSave(db, target, args);
  if (error) return { saved: 0, plan, error };
  if (!plan.toSave.length) return { saved: 0, plan };
  const table = target.kind === "client" ? "workout_assignments" : "group_workouts";
  const owner = target.kind === "client" ? { col: "client_id", id: target.clientId } : { col: "group_id", id: target.groupId };
  const rows = plan.toSave.map((s) => ({ [owner.col]: owner.id, trainer_id: target.trainerId, date: s.date, title: s.title, blocks: ensureBlockIds(s.blocks), activity_type: s.activityType }));
  const ins = await db.from(table).insert(rows); // una sola INSERT: o tutte le sedute libere o nessuna
  if (ins.error && (ins.error as { code?: string }).code === "23505") return { saved: 0, plan, error: "Nel frattempo e' stata creata una seduta in uno dei giorni scelti. Non ho salvato nulla: ricarica il calendario e ripeti l'approvazione." };
  if (ins.error) return { saved: 0, plan, error: `Salvataggio non riuscito: ${ins.error.message}. Non e' stato salvato nulla.` };
  return { saved: rows.length, plan };
}
