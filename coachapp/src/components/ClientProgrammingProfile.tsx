"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";

type Profile = {
  induction_onboarded: boolean | null;
  induction_updated_at: string | null;
  induction_goal: string | null;
  induction_secondary_goals: string | null;
  induction_experience: string | null;
  induction_sports_background: string | null;
  induction_days_per_week: number | null;
  induction_session_duration_minutes: number | null;
  induction_availability_notes: string | null;
  induction_equipment: string | null;
  induction_preferences: string | null;
  induction_dislikes: string | null;
  induction_progression_notes: string | null;
  induction_recovery_notes: string | null;
  induction_notes: string | null;
};

const SELECT = "induction_onboarded, induction_updated_at, induction_goal, induction_secondary_goals, induction_experience, induction_sports_background, induction_days_per_week, induction_session_duration_minutes, induction_availability_notes, induction_equipment, induction_preferences, induction_dislikes, induction_progression_notes, induction_recovery_notes, induction_notes";

export default function ClientProgrammingProfile({ clientId, clientName }: { clientId: string; clientName: string }) {
  const supabase = createClient();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      const { data } = await supabase.from("clients").select(SELECT).eq("id", clientId).maybeSingle();
      if (!active) return;
      setProfile((data as Profile) || null);
      setLoading(false);
    })();
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId]);

  if (loading || !profile) return null;
  const rows: [string, string | null | undefined][] = [
    ["Obiettivo", profile.induction_goal],
    ["Obiettivi secondari", profile.induction_secondary_goals],
    ["Esperienza", profile.induction_experience],
    ["Sport praticati", profile.induction_sports_background],
    ["Allenamenti", profile.induction_days_per_week ? `${profile.induction_days_per_week} giorni/settimana` : null],
    ["Durata", profile.induction_session_duration_minutes ? `${profile.induction_session_duration_minutes} min` : null],
    ["Disponibilità", profile.induction_availability_notes],
    ["Attrezzatura", profile.induction_equipment],
    ["Preferenze", profile.induction_preferences],
    ["Da evitare", profile.induction_dislikes],
    ["Progressione", profile.induction_progression_notes],
    ["Recupero", profile.induction_recovery_notes],
    ["Note", profile.induction_notes],
  ];
  const filled = rows.filter(([, value]) => !!value);
  const missing = rows.filter(([, value]) => !value).map(([label]) => label);

  return (
    <details className="mb-5 rounded-2xl border border-gray-200 bg-white shadow-sm">
      <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 px-4 py-3">
        <span className="font-semibold">Profilo per la programmazione · {clientName}</span>
        <span className="text-xs text-gray-500">{filled.length} informazioni disponibili · apri riepilogo</span>
      </summary>
      <div className="border-t border-gray-100 px-4 py-3">
        {!profile.induction_onboarded && <p className="mb-3 text-sm text-amber-700">Questionario iniziale non ancora completato. Il profilo può essere aggiornato dalla scheda cliente.</p>}
        {profile.induction_updated_at && <p className="mb-3 text-xs text-gray-400">Ultimo aggiornamento: {new Date(profile.induction_updated_at).toLocaleDateString("it-IT")}</p>}
        {filled.length ? <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
          {filled.map(([label, value]) => <div key={label} className="min-w-0"><dt className="text-xs text-gray-500">{label}</dt><dd className="break-words text-gray-800">{value}</dd></div>)}
        </dl> : <p className="text-sm text-gray-500">Non ci sono ancora dati di programmazione.</p>}
        {missing.length > 0 && <p className="mt-3 text-xs text-gray-500"><span className="font-medium">Da completare se utile:</span> {missing.join(", ")}.</p>}
        <p className="mt-3 text-xs text-gray-400">Il riepilogo esclude volutamente i dati sanitari. La scelta e l’approvazione della scheda restano al trainer.</p>
        <Link href={`/trainer/clienti/${clientId}`} className="mt-3 inline-block text-sm font-medium text-brand-dark hover:underline">Apri e modifica il profilo cliente →</Link>
      </div>
    </details>
  );
}
