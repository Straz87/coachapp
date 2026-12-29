import { requireTrainer } from "@/lib/auth";
import { loadAgenda } from "@/lib/agendaData";
import { todayRome } from "@/lib/businessData";
import AgendaView from "@/components/AgendaView";

export default async function AgendaPage() {
  const { supabase, profile } = await requireTrainer();
  const data = await loadAgenda(supabase, profile.id, todayRome());
  return (
    <div className="max-w-3xl">
      <h1 className="text-2xl font-bold mb-1">Agenda</h1>
      <p className="text-gray-500 text-sm mb-4">Appuntamenti e sedute in un&apos;unica vista, senza duplicati. Le sedute collegate a un appuntamento compaiono una volta sola.</p>
      <AgendaView data={data} />
    </div>
  );
}
