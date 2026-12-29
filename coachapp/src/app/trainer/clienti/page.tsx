import Link from "next/link";
import { requireTrainer } from "@/lib/auth";
import ClientList, { ClientRow } from "@/components/ClientList";
import PublicLinkManager from "@/components/PublicLinkManager";
import TeamWeek from "@/components/TeamWeek";
import GroupManager from "@/components/GroupManager";

// Stesse soglie usate dal job dei promemoria automatici (/api/cron/reminders),
// così l'indicatore "da contattare" qui coincide con quando parte l'avviso.
const INACTIVITY_DAYS = 5;
const EXPIRY_DAYS = 5;

// Schede "Clienti | Gruppi": i gruppi sono un modo di organizzare i clienti, non un'area separata.
function ClientiTabs({ vista }: { vista: "clienti" | "gruppi" }) {
  const base = "rounded-xl px-4 py-2 text-sm font-bold transition";
  return (
    <nav aria-label="Vista clienti" className="mb-5 flex gap-2" data-testid="clienti-tabs">
      <Link href="/trainer/clienti" className={`${base} ${vista === "clienti" ? "bg-slate-900 text-brand" : "border border-slate-200 text-slate-600 hover:bg-slate-50"}`}>Clienti</Link>
      <Link href="/trainer/clienti?vista=gruppi" className={`${base} ${vista === "gruppi" ? "bg-slate-900 text-brand" : "border border-slate-200 text-slate-600 hover:bg-slate-50"}`}>Gruppi</Link>
    </nav>
  );
}

export default async function TrainerClienti({ searchParams }: { searchParams: { vista?: string } }) {
  const { supabase, profile } = await requireTrainer();

  if (searchParams?.vista === "gruppi") {
    const [{ data: grp }, { data: cl }] = await Promise.all([
      supabase
        .from("workout_groups")
        .select("id, name, description, show_in_vetrina, created_at, public, price, trial_days, group_members(client_id)")
        .eq("trainer_id", profile.id)
        .order("created_at", { ascending: false }),
      supabase
        .from("clients")
        .select("id, profiles:profile_id(full_name)")
        .eq("trainer_id", profile.id)
        .order("created_at", { ascending: false }),
    ]);
    const clientOptions = (cl || []).map((c: any) => ({ id: c.id, name: c.profiles?.full_name || "Cliente" }));
    const groupsView = (grp || []).map((g: any) => ({
      id: g.id,
      name: g.name,
      description: g.description,
      showInVetrina: g.show_in_vetrina,
      memberIds: (g.group_members || []).map((m: any) => m.client_id),
      public: !!g.public,
      price: g.price,
      trialDays: g.trial_days || 0,
    }));
    return (
      <div className="mx-auto max-w-[1680px] space-y-2 pb-8">
        <div className="mb-4">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-lime-700">Gestione clienti</p>
          <h1 className="text-3xl font-black tracking-tight sm:text-4xl">Gruppi</h1>
          <p className="mt-1 max-w-3xl text-sm text-gray-500">
            Un gruppo e un insieme di clienti che segue la stessa programmazione (es. CrossFit con 8 partecipanti). La programmazione comune si assegna e si
            modifica da Programmazione: vale per tutti, mentre risultati, carichi e storico restano individuali per ogni atleta.
          </p>
        </div>
        <ClientiTabs vista="gruppi" />
        <GroupManager trainerId={profile.id} clients={clientOptions} initialGroups={groupsView} />
      </div>
    );
  }

  const { data: clients } = await supabase
    .from("clients")
    .select(
      "id, status, price, expiry_date, start_date, created_at, profiles:profile_id(full_name, email)"
    )
    .eq("trainer_id", profile.id)
    .order("created_at", { ascending: false });

  const baseRows = (clients || []) as unknown as (ClientRow & {
    start_date: string | null;
    created_at: string;
  })[];

  const clientIds = baseRows.map((c) => c.id);

  // Ultima attività per cliente: come nel job dei promemoria, il massimo tra
  // allenamento individuale e di gruppo completato.
  const { data: individualDone } = await supabase
    .from("workout_assignments")
    .select("client_id, completed_at")
    .eq("trainer_id", profile.id)
    .eq("completed", true)
    .not("completed_at", "is", null);

  const { data: groupDone } =
    clientIds.length > 0
      ? await supabase
          .from("group_workout_scores")
          .select("client_id, completed_at")
          .in("client_id", clientIds)
          .eq("completed", true)
          .not("completed_at", "is", null)
      : { data: [] as { client_id: string; completed_at: string }[] };

  const lastActivity = new Map<string, string>();
  for (const row of [...(individualDone || []), ...(groupDone || [])]) {
    const prev = lastActivity.get(row.client_id);
    if (!prev || row.completed_at > prev) lastActivity.set(row.client_id, row.completed_at);
  }

  const now = Date.now();
  const rows: ClientRow[] = baseRows.map((c) => {
    const last = lastActivity.get(c.id) || null;
    const daysInactive = last ? Math.floor((now - new Date(last).getTime()) / 86400000) : null;
    const joinedAt = c.start_date ? new Date(`${c.start_date}T00:00:00`) : new Date(c.created_at);
    const daysSinceJoined = Math.floor((now - joinedAt.getTime()) / 86400000);
    const inactive = last ? daysInactive! >= INACTIVITY_DAYS : daysSinceJoined >= INACTIVITY_DAYS;

    const daysToExpiry = c.expiry_date
      ? Math.ceil((new Date(`${c.expiry_date}T00:00:00`).getTime() - now) / 86400000)
      : null;
    const expiring = daysToExpiry !== null && daysToExpiry >= 0 && daysToExpiry <= EXPIRY_DAYS;

    return {
      id: c.id,
      status: c.status,
      price: c.price,
      expiry_date: c.expiry_date,
      profiles: c.profiles,
      last_activity: last,
      days_inactive: last ? daysInactive : null,
      days_to_expiry: daysToExpiry,
      needs_attention: inactive || expiring,
    };
  });

  const counts = {
    totale: rows.length,
    attivi: rows.filter((c) => c.status === "attivo").length,
    in_scadenza: rows.filter((c) => c.status === "in_scadenza").length,
    scaduti: rows.filter((c) => c.status === "scaduto").length,
    da_contattare: rows.filter((c) => c.needs_attention).length,
    allenati_oggi: rows.filter((c) => c.days_inactive === 0).length,
  };

  // Gruppi del trainer, per poter collegare il link pubblico di iscrizione
  // a un gruppo (es. "CF Training") direttamente dalla dashboard.
  const { data: groupsData } = await supabase
    .from("workout_groups")
    .select("id, name")
    .eq("trainer_id", profile.id)
    .order("created_at", { ascending: false });

  const todayLabel = new Date().toLocaleDateString("it-IT", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });

  return (
    <div className="mx-auto max-w-[1680px] space-y-6 pb-8">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-lime-700">Gestione clienti</p>
          <h1 className="text-3xl font-black tracking-tight sm:text-4xl">Clienti</h1>
          <p className="text-gray-500 text-sm first-letter:uppercase">{todayLabel} · La tua attività, organizzata in un unico spazio.</p>
        </div>
        <Link href="/trainer/nuovo-cliente" className="btn-primary">
          + Aggiungi cliente
        </Link>
      </div>

      <ClientiTabs vista="clienti" />

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 mb-5">
        <div className="card border-blue-100 bg-gradient-to-br from-white to-blue-50">
          <p className="text-xs font-medium text-gray-500">Clienti attivi</p>
          <p className="mt-1 text-3xl font-bold text-gray-900">{counts.attivi}</p>
          <p className="text-xs text-blue-700">{counts.totale} clienti totali</p>
        </div>
        <div className="card border-lime-100 bg-gradient-to-br from-white to-lime-50">
          <p className="text-xs font-medium text-gray-500">Clienti da seguire</p>
          <p className="mt-1 text-3xl font-bold text-gray-900">{counts.da_contattare}</p>
          <p className="text-xs text-lime-800">Attenzione e follow-up</p>
        </div>
        <Link href="/trainer/clienti?vista=gruppi" className="card border-violet-100 bg-gradient-to-br from-white to-violet-50 hover:shadow-md transition">
          <p className="text-xs font-medium text-gray-500">Gruppi attivi</p>
          <p className="mt-1 text-3xl font-bold text-gray-900">{(groupsData || []).length}</p>
          <p className="text-xs text-violet-700">Gestione gruppi →</p>
        </Link>
        <div className="card border-amber-100 bg-gradient-to-br from-white to-amber-50">
          <p className="text-xs font-medium text-gray-500">Allenati oggi</p>
          <p className="mt-1 text-3xl font-bold text-gray-900">{counts.allenati_oggi}</p>
          <p className="text-xs text-amber-700">Clienti con attività registrata</p>
        </div>
      </div>

      <div className="grid md:grid-cols-2 gap-3 mb-6">
        <Link href="/trainer/programmazione" className="card group flex items-center gap-4 hover:border-lime-300 hover:shadow-md transition">
          <span className="w-12 h-12 rounded-2xl bg-lime-100 text-lime-700 flex items-center justify-center text-2xl">▦</span>
          <span className="min-w-0 flex-1"><strong className="block">Programmazione</strong><span className="text-sm text-gray-500">Crea e organizza i tuoi cicli di allenamento.</span></span>
          <span className="text-lime-700 font-semibold">Apri →</span>
        </Link>
        <Link href="/trainer/calendario" className="card group flex items-center gap-4 hover:border-lime-300 hover:shadow-md transition">
          <span className="w-12 h-12 rounded-2xl bg-blue-100 text-blue-700 flex items-center justify-center text-2xl">▣</span>
          <span className="min-w-0 flex-1"><strong className="block">Calendario clienti</strong><span className="text-sm text-gray-500">Gestisci le schede assegnate a clienti e gruppi.</span></span>
          <span className="text-blue-700 font-semibold">Apri →</span>
        </Link>
      </div>

      <TeamWeek
        clients={rows
          .filter((c) => c.status === "attivo" || c.status === "in_scadenza")
          .map((c) => ({ id: c.id, name: c.profiles?.full_name || "Cliente" }))}
      />

      <section className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-xl font-extrabold tracking-tight">I tuoi clienti</h2><p className="mt-1 text-sm text-gray-500">Stato, attività recente e prossime scadenze.</p></div><span className="rounded-full border border-gray-200 bg-white px-3 py-1.5 text-xs font-semibold text-gray-600">{counts.totale} profili</span></div>
        <ClientList clients={rows} />
      </section>

      <details className="card group !p-0">
        <summary className="flex cursor-pointer list-none items-center justify-between px-5 py-4 text-sm font-bold"><span>Link di iscrizione pubblico</span><span className="text-gray-400 transition group-open:rotate-180">⌄</span></summary>
        <div className="border-t border-gray-100 p-4 sm:p-5">
          <PublicLinkManager trainerId={profile.id} groups={groupsData || []} />
        </div>
      </details>
    </div>
  );
}
