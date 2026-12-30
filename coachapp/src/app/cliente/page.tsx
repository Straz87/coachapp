import Link from "next/link";
import { requireClientRole } from "@/lib/auth";
import OggiCard from "@/components/OggiCard";
import ClientProgramCard from "@/components/ClientProgramCard";
import AthletePanel from "@/components/AthletePanel";
import { loadAthleteHub } from "@/lib/athleteData";
import { todayRome } from "@/lib/businessData";
import { NavIcon } from "@/components/NavIcons";

export default async function ClienteHome() {
  const { supabase, profile } = await requireClientRole();

  const { data: client } = await supabase
    .from("clients")
    .select("id")
    .eq("profile_id", profile.id)
    .single();

  if (!client) {
    return <p className="text-gray-400">Il tuo trainer non ti ha ancora collegato ad un profilo.</p>;
  }

  // Richieste di conferma nuovo prezzo ancora in sospeso: le mostriamo qui
  // sopra come banner, così il cliente non rischia di perderle (oltre
  // all'email che riceve quando il trainer alza il prezzo).
  const { data: pendingPriceChanges } = await supabase
    .from("workout_group_price_changes")
    .select("id, new_price, expires_at, workout_groups:group_id(name)")
    .eq("client_id", client.id)
    .eq("status", "pending")
    .gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false });

  // Ultimo messaggio ricevuto dal coach (dato reale) per la card "Dal tuo coach".
  const { data: lastMsgs } = await supabase
    .from("messages")
    .select("id, content, created_at, read_at")
    .eq("receiver_id", profile.id)
    .order("created_at", { ascending: false })
    .limit(1);
  const lastMsg = (lastMsgs || [])[0] as { id: string; content: string | null; created_at: string; read_at: string | null } | undefined;

  const today = todayRome();
  const athlete = await loadAthleteHub(supabase, profile, today);

  return (
    <div className="mx-auto max-w-2xl space-y-4 pb-8 md:max-w-3xl">
      <header className="mb-2 a-rise">
        <p className="a-eyebrow">Il tuo spazio</p>
        <h1 className="mt-1 text-[2rem] font-black leading-tight">Ciao {profile.full_name.split(" ")[0]}</h1>
      </header>

      {(pendingPriceChanges || []).map((change: any) => (
        <Link
          key={change.id}
          href={`/cliente/prezzo/${change.id}`}
          className="block rounded-2xl border border-amber-200 bg-amber-50 p-4 transition"
        >
          <p className="text-sm text-amber-900">
            ⚠️ Il prezzo di <strong>{change.workout_groups?.name || "un tuo gruppo"}</strong> sta cambiando a{" "}
            <strong>{Number(change.new_price)}€/mese</strong>. Tocca qui per accettare o rifiutare.
          </p>
        </Link>
      ))}

      <OggiCard clientId={client.id} programs={<ClientProgramCard clientId={client.id} />} />

      {lastMsg && lastMsg.content && (
        <Link href="/cliente/chat" className="card flex items-start gap-3 !p-4" data-testid="coach-message">
          <span className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full" style={{ background: "var(--a-s2)" }}>
            <NavIcon name="messaggi" className="h-5 w-5" />
            {!lastMsg.read_at && <i className="absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full border-2 bg-red-500" style={{ borderColor: "var(--a-s1)" }} />}
          </span>
          <span className="min-w-0 flex-1">
            <span className="a-eyebrow block">Dal tuo coach</span>
            <span className="mt-0.5 line-clamp-2 block text-sm font-semibold">{lastMsg.content}</span>
          </span>
          <NavIcon name="freccia" className="mt-1 h-4 w-4 shrink-0" />
        </Link>
      )}

      {athlete && <AthletePanel data={athlete} today={today} />}
    </div>
  );
}
