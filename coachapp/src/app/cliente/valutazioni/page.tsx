import { requireClientRole } from "@/lib/auth";
import { loadAthleteHub } from "@/lib/athleteData";
import { ATHLETE_VISIBILITY } from "@/lib/athleteHub";
import { todayRome } from "@/lib/businessData";
import AssessmentPanel from "@/components/AssessmentPanel";

export default async function ValutazioniPage() {
  const { supabase, profile } = await requireClientRole();
  const today = todayRome();
  const data = await loadAthleteHub(supabase, profile, today);
  if (!data) return <p className="text-gray-400">Il tuo trainer non ti ha ancora collegato ad un profilo.</p>;
  if (!ATHLETE_VISIBILITY.assessments) return <p className="text-gray-500">Questa sezione non è abilitata.</p>;
  return (
    <div className="max-w-xl">
      <h1 className="text-2xl font-bold mb-2">Test e valutazioni</h1>
      <AssessmentPanel clientId={data.client.id} data={data.assessments} today={today} readOnly />
    </div>
  );
}
