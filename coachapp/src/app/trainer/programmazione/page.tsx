import { requireTrainer } from "@/lib/auth";
import ProgrammazioneWorkspace from "@/components/ProgrammazioneWorkspace";
import { crossfitOpenMonth1, type ProgramSession } from "@/lib/crossfitOpenMonth1";

export default async function ProgrammazionePage() {
  const { supabase, profile } = await requireTrainer();

  // La programmazione generale usa tabelle dedicate. Se la migrazione non è
  // ancora stata applicata, la pagina resta consultabile con il planning base.
  const { data: cycles } = await supabase
    .from("training_cycles")
    .select("id, name, subtitle, start_date, week_count, goals, notes")
    .eq("trainer_id", profile.id)
    .order("created_at", { ascending: false })
    .limit(1);

  const cycle = cycles?.[0];
  let savedSessions: ProgramSession[] | undefined;
  if (cycle) {
    const { data: rows } = await supabase
      .from("training_sessions")
      .select("id, session_date, week_number, domain, title, duration, notes, sections")
      .eq("cycle_id", cycle.id)
      .eq("trainer_id", profile.id)
      .order("session_date", { ascending: true });
    savedSessions = (rows || []).map((row: any) => ({
      id: row.id,
      date: row.session_date,
      week: row.week_number,
      domain: row.domain,
      title: row.title,
      duration: row.duration,
      notes: row.notes || "",
      sections: Array.isArray(row.sections) ? row.sections : [],
    }));
  }

  const initialCycle = cycle
    ? {
        id: cycle.id,
        title: cycle.name,
        subtitle: cycle.subtitle,
        startDate: cycle.start_date,
        weekCount: cycle.week_count,
        goals: Array.isArray(cycle.goals) ? cycle.goals : crossfitOpenMonth1.goals,
        notes: cycle.notes || "",
      }
    : undefined;

  return (
    <ProgrammazioneWorkspace
      trainerId={profile.id}
      initialCycle={initialCycle}
      initialSessions={savedSessions?.length ? savedSessions : undefined}
    />
  );
}
