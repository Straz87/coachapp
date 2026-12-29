import Link from "next/link";
import { requireTrainer } from "@/lib/auth";
import ClientSelector from "@/components/ClientSelector";
import GroupSelector from "@/components/GroupSelector";
import WeekCalendar from "@/components/WeekCalendar";
import GroupWeekCalendar from "@/components/GroupWeekCalendar";
import ClientProgrammingProfile from "@/components/ClientProgrammingProfile";
import CalendarOverview from "@/components/CalendarOverview";
import { loadCalendarOverview } from "@/lib/calendarData";
import { todayRome } from "@/lib/businessData";

export default async function CalendarioPage({
  searchParams,
}: {
  searchParams: { cliente?: string; gruppo?: string; data?: string; modifica?: string; mese?: string };
}) {
  const { supabase, profile } = await requireTrainer();

  // clients e groups sono indipendenti tra loro: in parallelo invece che in
  // sequenza si dimezza il tempo di attesa della rete prima di poter
  // disegnare la pagina.
  const [{ data: clients }, { data: groups }] = await Promise.all([
    supabase
      .from("clients")
      .select("id, profiles:profile_id(full_name)")
      .eq("trainer_id", profile.id)
      .order("created_at", { ascending: false }),
    supabase
      .from("workout_groups")
      .select("id, name")
      .eq("trainer_id", profile.id)
      .order("created_at", { ascending: false }),
  ]);

  const clientOptions = (clients || []).map((c: any) => ({
    id: c.id,
    name: c.profiles?.full_name || "Cliente",
  }));

  const groupOptions = (groups || []).map((g: any) => ({
    id: g.id,
    name: g.name,
  }));

  const selectedClientId = searchParams.cliente || null;
  const selectedGroupId = searchParams.gruppo || null;
  const initialDate = searchParams.data || null;
  // L'editor si apre da solo solo se lo chiedi esplicitamente (?modifica=1);
  // con la sola data si vede la settimana di quel giorno.
  const openEditor = searchParams.modifica === "1";

  const selectedClientName = clientOptions.find((c) => c.id === selectedClientId)?.name;
  const selectedGroupName = groupOptions.find((g) => g.id === selectedGroupId)?.name;
  const trainerName = (profile as any).full_name || "Coach";

  // Riepilogo del mese (sedute, appuntamenti, valutazioni, scadenze): non si mostra per un gruppo, che ha la sua vista.
  const today = todayRome();
  const ym = /^\d{4}-(0[1-9]|1[0-2])$/.test(searchParams.mese || "") ? (searchParams.mese as string) : (initialDate && /^\d{4}-\d{2}-\d{2}$/.test(initialDate) ? initialDate.slice(0, 7) : today.slice(0, 7));
  const overview = selectedGroupId ? null : await loadCalendarOverview(supabase, profile.id, { ym, clientId: selectedClientId, today });

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <h1 className="text-2xl font-bold">Calendario allenamenti</h1>
        <Link href="/trainer/agenda" className="text-sm text-gray-500 hover:underline">Agenda appuntamenti →</Link>
      </div>
      <div className="mb-6 flex flex-col sm:flex-row gap-4">
        <div>
          <p className="text-xs text-gray-400 mb-1">Cliente singolo</p>
          <ClientSelector clients={clientOptions} selected={selectedClientId} />
        </div>
        <div>
          <p className="text-xs text-gray-400 mb-1">Gruppo (allenamento condiviso)</p>
          <GroupSelector groups={groupOptions} selected={selectedGroupId} />
        </div>
      </div>

      {overview && <CalendarOverview data={overview} clientId={selectedClientId} baseQuery={selectedClientId ? { cliente: selectedClientId } : {}} />}

      {selectedGroupId ? (
        <GroupWeekCalendar
          groupId={selectedGroupId}
          trainerId={profile.id}
          groupName={selectedGroupName}
          trainerName={trainerName}
          initialDate={initialDate}
        />
      ) : selectedClientId ? (
        <>
          <ClientProgrammingProfile clientId={selectedClientId} clientName={selectedClientName || "Cliente"} />
          <WeekCalendar
            clientId={selectedClientId}
            trainerId={profile.id}
            clientName={selectedClientName}
            trainerName={trainerName}
            initialDate={initialDate}
            openEditor={openEditor}
          />
        </>
      ) : (
        <p className="text-gray-400">
          Seleziona un cliente per una scheda individuale, oppure un gruppo per assegnare lo stesso
          allenamento a tutti i suoi membri.
        </p>
      )}
    </div>
  );
}
