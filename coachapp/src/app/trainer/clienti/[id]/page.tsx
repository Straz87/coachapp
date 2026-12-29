import Link from "next/link";
import { notFound } from "next/navigation";
import { requireTrainer } from "@/lib/auth";
import ClientEditForm from "@/components/ClientEditForm";
import ProgressChart from "@/components/ProgressChart";
import ClientMaxes from "@/components/ClientMaxes";
import CategoryMaxes from "@/components/CategoryMaxes";
import ProgressTracking from "@/components/ProgressTracking";
import ClientMonth from "@/components/ClientMonth";
import ClientDati from "@/components/ClientDati";
import AssessmentPanel from "@/components/AssessmentPanel";
import { loadAssessments } from "@/lib/assessmentData";
import { todayRome } from "@/lib/businessData";
import { dueRetests } from "@/lib/assessment";
import { loadClientHub } from "@/lib/clientHubData";
import { loadClientBusiness } from "@/lib/clientBusinessData";
import { buildClientOverview } from "@/lib/clientOverview";
import { loggedExercises } from "@/lib/exerciseLog";
import ClientOverview, { ClientSectionNav } from "@/components/ClientOverview";
import ClientNextSteps from "@/components/ClientNextSteps";
import ClientPackages from "@/components/ClientPackages";
import ClientFeedback from "@/components/ClientFeedback";
import ExerciseHistoryCharts from "@/components/ExerciseHistoryCharts";

export default async function ClientDetailPage({ params }: { params: { id: string } }) {
  const { supabase, profile } = await requireTrainer();

  const { data: client } = await supabase
    .from("clients")
    .select("*, profiles:profile_id(full_name, email, phone)")
    .eq("id", params.id)
    .eq("trainer_id", profile.id)
    .single();

  if (!client) notFound();

  const today = todayRome();
  const clientName = (client.profiles?.full_name as string) || "Cliente";
  // Tutti i caricamenti sono in sola lettura e indipendenti: in parallelo. Le parti che dipendono da migrazioni non applicate degradano senza errori.
  const [assessmentData, hub, business] = await Promise.all([
    loadAssessments(supabase, profile.id, client.id),
    loadClientHub(supabase, profile.id, { id: client.id, name: clientName }, today),
    loadClientBusiness(supabase, profile.id, client.id, today),
  ]);
  const overview = buildClientOverview({
    today,
    records: hub.records,
    assessments: {
      available: assessmentData.available,
      count: assessmentData.assessments.length,
      lastOn: assessmentData.assessments.map((a) => a.assessed_on).sort().slice(-1)[0] ?? null,
      dueRetests: dueRetests(assessmentData.assessments, today).length,
    },
    expiryDate: client.expiry_date ?? null,
    commercial: hub.commercial,
    loggedExercises: loggedExercises(hub.historySessions).length,
  });

  // Nota privata del trainer: vive in client_private_notes (non leggibile dal cliente).
  // Il fallback sulla vecchia colonna serve solo finche' non viene eliminata (fase 2 della migrazione).
  const { data: privateNote } = await supabase
    .from("client_private_notes")
    .select("internal_note")
    .eq("client_id", params.id)
    .maybeSingle();

  const { data: progress } = await supabase
    .from("progress_logs")
    .select("date, weight_kg, note, photo_url")
    .eq("client_id", params.id)
    .order("date", { ascending: true });

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <Link href="/trainer/clienti" className="text-sm text-gray-500 hover:underline">
          ← Torna ai clienti
        </Link>
        <h1 className="text-2xl font-bold mt-1">{client.profiles?.full_name}</h1>
        <p className="text-gray-500 text-sm">{client.profiles?.email}</p>
      </div>

      <div className="flex flex-wrap gap-3">
        <Link href={`/trainer/calendario?cliente=${client.id}`} className="btn-secondary">
          📅 Settimana e schede
        </Link>
        <Link href="/trainer/agenda" className="btn-secondary">
          Agenda
        </Link>
        <Link href={`/trainer/analisi?ctx=cliente&id=${client.id}`} className="btn-secondary">
          Analisi
        </Link>
        <Link href={`/trainer/clienti/${client.id}/dieta`} className="btn-secondary">
          🥗 Piano alimentare
        </Link>
        <Link href={`/trainer/chat/${client.profile_id}`} className="btn-secondary">
          💬 Scrivi un messaggio
        </Link>
      </div>

      <ClientSectionNav />
      {hub.error && <p className="text-sm text-red-600">{hub.error}</p>}
      <ClientOverview items={overview} />

      <section id="allenamenti" className="scroll-mt-14 space-y-6">
        <div>
          <h2 className="font-semibold mb-3">Calendario allenamenti</h2>
          <ClientMonth clientId={client.id} />
        </div>
        <div>
          <h2 className="font-semibold mb-3">Andamento allenamenti</h2>
          <ProgressTracking clientId={client.id} coach />
        </div>
      </section>

      <section id="storico-esercizi" className="scroll-mt-14">
        <h2 className="font-semibold mb-3">Storico esercizi</h2>
        <ExerciseHistoryCharts sessions={hub.historySessions} />
      </section>

      <div id="valutazioni" className="scroll-mt-14 space-y-4">
        <AssessmentPanel clientId={client.id} data={assessmentData} today={today} />
        <ClientMaxes clientId={client.id} />
        <CategoryMaxes clientId={client.id} categoryKey="monostructural" label="Monostructural" valueType="time" />
        <CategoryMaxes clientId={client.id} categoryKey="gymnastics" label="Gymnastics" valueType="reps" />
      </div>

      <ClientNextSteps suggestions={hub.suggestions} clientId={client.id} />

      <ClientFeedback records={hub.records} profileId={client.profile_id} />

      <ClientPackages clientId={client.id} data={business} />

      <section id="anagrafica" className="scroll-mt-14 space-y-6">
        <ClientDati clientId={client.id} email={client.profiles?.email} />

        <ClientEditForm
          clientId={client.id}
          initial={{
            status: client.status,
            price: client.price,
            expiry_date: client.expiry_date,
            billing_note: client.billing_note,
            internal_note: privateNote?.internal_note ?? (client as any).internal_note ?? null,
            payment_managed_by_stripe: client.payment_managed_by_stripe,
            last_payment_at: client.last_payment_at,
          }}
        />
      </section>

      <div className="card">
        <h2 className="font-semibold mb-3">Andamento peso</h2>
        <ProgressChart data={progress || []} />
      </div>

      <div className="card">
        <h2 className="font-semibold mb-3">Ultime registrazioni</h2>
        {progress && progress.length > 0 ? (
          <ul className="divide-y divide-gray-100">
            {[...progress].reverse().slice(0, 8).map((p, i) => (
              <li key={i} className="py-2 flex justify-between text-sm">
                <span>{new Date(p.date).toLocaleDateString("it-IT")}</span>
                <span>{p.weight_kg ? `${p.weight_kg} kg` : "—"}</span>
                <span className="text-gray-400">{p.note || ""}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-gray-400 text-sm">Il cliente non ha ancora registrato progressi.</p>
        )}
      </div>
    </div>
  );
}
