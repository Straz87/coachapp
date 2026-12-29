import Link from "next/link";
import { requireClientRole } from "@/lib/auth";
import { loadAthleteHub } from "@/lib/athleteData";
import { completedHistory } from "@/lib/athleteHub";
import { todayRome } from "@/lib/businessData";
import ExerciseHistoryCharts from "@/components/ExerciseHistoryCharts";

export default async function StoricoPage() {
  const { supabase, profile } = await requireClientRole();
  const data = await loadAthleteHub(supabase, profile, todayRome());
  if (!data) return <p className="text-gray-400">Il tuo trainer non ti ha ancora collegato ad un profilo.</p>;
  const rows = completedHistory(data.hub.records);
  return (
    <div className="max-w-xl space-y-6">
      <h1 className="text-2xl font-bold">Storico</h1>
      {data.hub.error && <p className="text-sm text-red-600">{data.hub.error}</p>}
      <section>
        <h2 className="font-semibold mb-2">Progressi per esercizio</h2>
        <ExerciseHistoryCharts sessions={data.hub.historySessions} />
      </section>
      <section data-testid="athlete-history">
        <h2 className="font-semibold mb-2">Allenamenti completati</h2>
        {rows.length === 0 ? <p className="text-sm text-gray-500">Non hai ancora completato allenamenti.</p> : (
          <ul className="card !p-0 divide-y divide-gray-100">
            {rows.map((r) => (
              <li key={r.key}>
                <Link href={r.href} className="flex justify-between gap-2 p-3 text-sm min-h-[44px]">
                  <span>{r.title}{r.source === "gruppo" ? " · gruppo" : ""}</span>
                  <span className="text-gray-500">{(r.completedOn || r.date).split("-").reverse().join("/")}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        <p className="text-[11px] text-gray-400 mt-2">Ultime 16 settimane.</p>
      </section>
    </div>
  );
}
