import { requireClientRole } from "@/lib/auth";
import ClientCalendar from "@/components/athlete/ClientCalendar";

export default async function ClienteCalendario() {
  const { supabase, profile } = await requireClientRole();

  const { data: client } = await supabase
    .from("clients")
    .select("id")
    .eq("profile_id", profile.id)
    .single();

  if (!client) {
    return <p className="text-gray-400">Il tuo trainer non ti ha ancora collegato ad un profilo.</p>;
  }

  return (
    <div className="mx-auto max-w-5xl">
      <h1 className="mb-4 text-[2rem] font-black leading-tight">Calendario</h1>
      <ClientCalendar clientId={client.id} />
    </div>
  );
}
