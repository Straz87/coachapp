// Dati della scheda cliente (server, SOLA LETTURA). Riusa buildRecords e suggestAdjustments, gli stessi dell'Analisi:
// sedute individuali + di gruppo del cliente, massimali registrati, fatica di seduta.
import type { SupabaseClient } from "@supabase/supabase-js";
import { buildRecords, type GroupScoreRow, type GroupWorkoutRow, type IndividualRow, type MaxRow, type SessionRecord } from "./analytics";
import { suggestAdjustments, type Suggestion } from "./engine";
import { addDays, clientCommercialSummary, type ClientCommercialSummary, type LessonEntry, type Payment, type ServicePackage } from "./business";
import type { HistorySession } from "./exerciseLog";

const isMissingTable = (e: any) => !!e && (e.code === "42P01" || e.code === "PGRST205" || /does not exist|schema cache/i.test(e.message || ""));
export const HUB_WEEKS_BACK = 16;
export const HUB_WEEKS_AHEAD = 4;

export interface ClientHub {
  records: SessionRecord[];
  historySessions: HistorySession[]; // solo cio' che serve ai grafici (nessun testo libero)
  suggestions: Suggestion[];
  commercial: { available: boolean; summary: ClientCommercialSummary | null };
  error: string | null;
}

export async function loadClientHub(supabase: SupabaseClient, trainerId: string, client: { id: string; name: string }, today: string, opts: { suggestions?: boolean } = {}): Promise<ClientHub> {
  const from = addDays(today, -7 * HUB_WEEKS_BACK)!;
  const to = addDays(today, 7 * HUB_WEEKS_AHEAD)!;
  const empty: ClientHub = { records: [], historySessions: [], suggestions: [], commercial: { available: false, summary: null }, error: null };

  const [ind, mem, mx] = await Promise.all([
    supabase.from("workout_assignments").select("id, client_id, date, title, blocks, completed, completed_at, client_scores, fatigue").eq("trainer_id", trainerId).eq("client_id", client.id).gte("date", from).lte("date", to),
    supabase.from("group_members").select("group_id, joined_at").eq("client_id", client.id),
    supabase.from("client_maxes").select("client_id, exercise_name, value_kg, time_seconds, reps, category, recorded_at").eq("client_id", client.id),
  ]);
  if (ind.error || mem.error || mx.error) return { ...empty, error: "Storico allenamenti non caricato completamente" };

  const members = (mem.data || []) as { group_id: string; joined_at: string | null }[];
  const groupIds = members.map((m) => m.group_id);
  let gw: (GroupWorkoutRow & { group_workout_scores?: GroupScoreRow[] | null })[] = [];
  if (groupIds.length) {
    const g = await supabase.from("group_workouts").select("id, group_id, date, title, blocks, group_workout_scores(group_workout_id, client_id, client_scores, completed, completed_at)").eq("trainer_id", trainerId).in("group_id", groupIds).gte("date", from).lte("date", to);
    if (g.error) return { ...empty, error: "Sedute di gruppo non caricate" };
    gw = (g.data || []) as any;
  }
  const groupScores = gw.flatMap((w) => w.group_workout_scores || []).filter((s) => s.client_id === client.id);
  const individual = (ind.data || []) as IndividualRow[];
  const records = buildRecords({
    athletes: [{ id: client.id, name: client.name, groupIds, active: true, joined: Object.fromEntries(members.map((m) => [m.group_id, m.joined_at])) }],
    individual, groupWorkouts: gw as GroupWorkoutRow[], groupScores,
  });

  const maxRows = ((mx.data || []) as (MaxRow & { client_id: string })[]);
  const fatigue = individual.filter((r) => r.completed && typeof r.fatigue === "number").map((r) => r.fatigue as number);
  // Le soglie di adattamento sono quelle PROPOSTE di default (configurabili): i suggerimenti restano proposte per il trainer.
  const suggestions = opts.suggestions === false ? [] : suggestAdjustments({ records, maxRows, todayIso: today, fatigue });

  const slim = (blocks: any[] | null) => (blocks || []).map((b) => ({ meta: { exercises: b?.meta?.exercises || [] } }));
  const historySessions: HistorySession[] = [
    ...individual.map((r) => ({ date: r.date, blocks: slim(r.blocks), client_scores: (r.client_scores as any) ?? null, completed: r.completed })),
    ...gw.map((w) => {
      const sc = (w.group_workout_scores || []).find((s) => s.client_id === client.id);
      return { date: w.date, blocks: slim(w.blocks), client_scores: (sc?.client_scores as any) ?? null, completed: sc?.completed ?? null };
    }),
  ].filter((s) => s.client_scores);

  // Parte commerciale (033): graceful.
  const pk = await supabase.from("service_packages").select("*").eq("trainer_id", trainerId).eq("client_id", client.id);
  let commercial = empty.commercial;
  if (!pk.error) {
    const pkgs = (pk.data || []) as ServicePackage[];
    const ids = pkgs.map((p) => p.id);
    const [le, pa] = await Promise.all([
      ids.length ? supabase.from("package_lessons").select("*").eq("trainer_id", trainerId).in("package_id", ids) : Promise.resolve({ data: [], error: null }),
      supabase.from("payments").select("*").eq("trainer_id", trainerId).eq("client_id", client.id),
    ]);
    if (!le.error && !pa.error) {
      const payments = ((pa.data || []) as any[]).map((p) => ({ ...p, amount: p.amount == null ? null : Number(p.amount) })) as Payment[];
      commercial = { available: true, summary: clientCommercialSummary(client.id, pkgs, (le.data || []) as LessonEntry[], payments, today) };
    }
  } else if (!isMissingTable(pk.error)) return { records, historySessions, suggestions, commercial, error: "Pacchetti non caricati" };

  return { records, historySessions, suggestions, commercial, error: null };
}
