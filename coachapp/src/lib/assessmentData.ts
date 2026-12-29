// Lettura valutazioni (server, sola lettura). Prima della migrazione 034 `available` e' false: nessun errore a schermo.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Assessment, AssessmentKind, AssessmentResult } from "./assessment";

export interface AssessmentData {
  available: boolean;
  assessments: Assessment[];
  error: string | null;
}

const isMissingTable = (e: any) => !!e && (e.code === "42P01" || e.code === "PGRST205" || /does not exist|schema cache/i.test(e.message || ""));

export async function loadAssessments(supabase: SupabaseClient, trainerId: string, clientId: string): Promise<AssessmentData> {
  const a = await supabase.from("athlete_assessments").select("id, client_id, assessed_on, kind, notes").eq("trainer_id", trainerId).eq("client_id", clientId).order("assessed_on", { ascending: false });
  if (a.error) return isMissingTable(a.error) ? { available: false, assessments: [], error: null } : { available: false, assessments: [], error: "Valutazioni non caricate" };
  const ids = (a.data || []).map((x: any) => x.id as string);
  let results: any[] = [];
  if (ids.length) {
    const r = await supabase.from("assessment_results").select("assessment_id, item_id, label, area, metric, better_when, value, side, note").eq("trainer_id", trainerId).in("assessment_id", ids);
    if (r.error) return { available: true, assessments: [], error: "Risultati delle valutazioni non caricati" };
    results = r.data || [];
  }
  const by = new Map<string, AssessmentResult[]>();
  for (const r of results) {
    const list = by.get(r.assessment_id) || [];
    list.push({ item_id: r.item_id, label: r.label, area: r.area, metric: r.metric, better_when: r.better_when, value: Number(r.value), side: r.side, note: r.note });
    by.set(r.assessment_id, list);
  }
  return {
    available: true,
    error: null,
    assessments: (a.data || []).map((x: any) => ({ id: x.id, client_id: x.client_id, assessed_on: x.assessed_on, kind: x.kind as AssessmentKind, notes: x.notes, results: by.get(x.id) || [] })),
  };
}
