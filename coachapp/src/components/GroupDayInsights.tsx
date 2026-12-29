"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { Block, ClientScores, displayScoreValue, getBlockScores, readClientScoreEntry } from "@/lib/workoutTypes";
import { MaxEntry, ResolvedLoad, resolveDescriptionLoads, resolveExerciseLoad } from "@/lib/loadCalc";
import { htmlToLines } from "@/lib/workoutTypes";

type Member = { id: string; name: string; maxes: MaxEntry[] };
type ScoreRow = { client_id: string; client_scores: ClientScores | null; completed: boolean };

// Pannello sotto la settimana di un gruppo: per la seduta selezionata mostra
//  1) i carichi calcolati sul 1RM personale di ogni partecipante (la prescrizione e' unica);
//  2) i risultati che ogni atleta ha registrato, che restano individuali e non vengono mai toccati
//     quando il trainer modifica la programmazione comune.
export default function GroupDayInsights({
  groupId,
  workout,
}: {
  groupId: string;
  workout: { id: string; date: string; title: string; blocks: Block[] } | undefined;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [members, setMembers] = useState<Member[]>([]);
  const [scores, setScores] = useState<ScoreRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError(null);
      const { data: gm, error: e1 } = await supabase
        .from("group_members")
        .select("client_id, clients:client_id(id, profiles:profile_id(full_name))")
        .eq("group_id", groupId);
      if (e1) {
        if (!cancelled) { setError(e1.message); setLoading(false); }
        return;
      }
      const ids = (gm || []).map((m: any) => m.client_id as string);
      const [{ data: maxRows }, { data: scoreRows }] = await Promise.all([
        ids.length
          ? supabase.from("client_maxes").select("client_id, exercise_name, value_kg, recorded_at").in("client_id", ids)
          : Promise.resolve({ data: [] as any[] }),
        workout && ids.length
          ? supabase.from("group_workout_scores").select("client_id, client_scores, completed").eq("group_workout_id", workout.id)
          : Promise.resolve({ data: [] as any[] }),
      ]);
      if (cancelled) return;
      const byClient: Record<string, MaxEntry[]> = {};
      (maxRows || []).forEach((r: any) => {
        (byClient[r.client_id] ||= []).push({ exercise_name: r.exercise_name, value_kg: r.value_kg, recorded_at: r.recorded_at });
      });
      setMembers(
        (gm || []).map((m: any) => ({
          id: m.client_id,
          name: m.clients?.profiles?.full_name || "Atleta",
          maxes: byClient[m.client_id] || [],
        }))
      );
      setScores((scoreRows || []) as ScoreRow[]);
      setLoading(false);
    }
    load();
    return () => { cancelled = true; };
  }, [supabase, groupId, workout?.id]);

  if (!workout) return null;

  // Prescrizioni con una percentuale, da tutti i blocchi: righe strutturate (esercizio + %) oppure,
  // nei blocchi di testo libero, le righe che contengono una percentuale (es. "Back Squat 5x5 @80%").
  type Presc = { id: string; label: string; resolve: (maxes: MaxEntry[]) => ResolvedLoad | null };
  const prescriptions: Presc[] = workout.blocks.flatMap((b, bi): Presc[] => {
    const rows = (b.meta?.exercises || []).filter((r) => r.name.trim() && r.pct.trim());
    if (rows.length > 0) {
      return rows.map((r) => ({ id: `${bi}:${r.id}`, label: `${r.name} @${r.pct}%`, resolve: (m: MaxEntry[]) => resolveExerciseLoad(r, m) }));
    }
    return htmlToLines(b.description)
      .filter((l) => /\d+(?:[.,]\d+)?\s*%/.test(l))
      .map((l, li) => ({ id: `${bi}:l${li}`, label: l.length > 40 ? `${l.slice(0, 40)}…` : l, resolve: (m: MaxEntry[]) => resolveDescriptionLoads([l], m)[0] || null }));
  });
  const doneCount = scores.filter((s) => s.completed).length;

  return (
    <section className="mt-4 rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5" data-testid="group-day-insights">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-bold">Atleti del gruppo · {workout.title}</h3>
        <span className="text-xs text-gray-500">
          {loading ? "Caricamento…" : `${members.length} partecipanti · ${doneCount} hanno completato`}
        </span>
      </div>
      {error && <p className="text-sm text-red-600">Impossibile caricare i partecipanti: {error}</p>}
      {!loading && members.length === 0 && !error && (
        <p className="text-sm text-gray-500">Il gruppo non ha ancora partecipanti: aggiungili da Clienti → Gruppi.</p>
      )}

      {members.length > 0 && prescriptions.length > 0 && (
        <div className="mb-5">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Carichi calcolati sul 1RM personale</p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[420px] text-sm">
              <thead>
                <tr className="text-left text-xs text-gray-500">
                  <th className="py-1 pr-3 font-medium">Atleta</th>
                  {prescriptions.map((p) => (
                    <th key={p.id} className="py-1 pr-3 font-medium">{p.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {members.map((m) => (
                  <tr key={m.id} className="border-t border-gray-100">
                    <td className="py-1.5 pr-3 font-medium">{m.name}</td>
                    {prescriptions.map((p) => {
                      const l = p.resolve(m.maxes);
                      return (
                        <td key={p.id} className="py-1.5 pr-3">
                          {l ? (
                            <span><strong>{l.kg} kg</strong> <span className="text-xs text-gray-400">(1RM {l.maxKg})</span></span>
                          ) : (
                            <span className="text-xs text-amber-700">1RM mancante</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {members.length > 0 && (
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Risultati individuali della seduta</p>
          <ul className="divide-y divide-gray-100">
            {members.map((m) => {
              const row = scores.find((s) => s.client_id === m.id);
              const parts: string[] = [];
              workout.blocks.forEach((b, bi) => {
                getBlockScores(b).forEach((sc, si) => {
                  const entry = readClientScoreEntry(row?.client_scores, bi, si);
                  if (!entry) return;
                  const v = displayScoreValue(entry, sc.aggregation, sc.type);
                  if (v) parts.push(`${b.exerciseName || b.type}: ${v}${entry.rx ? "" : " (scalato)"}`);
                });
              });
              return (
                <li key={m.id} className="py-2 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium">{m.name}</span>
                    <span className={`rounded-full px-2 py-0.5 text-xs ${row?.completed ? "bg-green-100 text-green-700" : "bg-gray-100 text-gray-500"}`}>
                      {row?.completed ? "Completata" : parts.length ? "In corso" : "Non iniziata"}
                    </span>
                  </div>
                  {parts.length > 0 && <p className="mt-0.5 text-xs text-gray-600">{parts.join(" · ")}</p>}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
