// Dati dell'area personale atleta (server, SOLA LETTURA).
// SICUREZZA: l'identita' dell'atleta e' SEMPRE la riga `clients` collegata alla sessione (profile_id = utente); nessun id arriva da URL o form.
// Tutte le query passano dalle RLS dell'atleta (policy gia' presenti per workout_assignments, group_*, 033, 034).
// All'atleta non si inoltrano mai importi, pagamenti o suggerimenti di adattamento del trainer.
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadClientHub, type ClientHub } from "./clientHubData";
import { loadAssessments, type AssessmentData } from "./assessmentData";
import { dueRetests } from "./assessment";
import { addDays, packageBalance, type LessonEntry, type ServicePackage } from "./business";
import type { Appointment } from "./agenda";

const isMissingTable = (e: any) => !!e && (e.code === "42P01" || e.code === "PGRST205" || /does not exist|schema cache/i.test(e.message || ""));

export interface AthleteHubData {
  client: { id: string; trainerId: string; name: string; expiryDate: string | null };
  hub: Pick<ClientHub, "records" | "historySessions" | "error">;
  appointments: Appointment[];
  appointmentsAvailable: boolean;
  assessments: AssessmentData;
  retestsDue: number;
  packages: { available: boolean; items: { name: string; remaining: number | null; total: number | null; expiresAt: string | null; daysToExpiry: number | null; state: string }[] };
}

export async function loadAthleteHub(supabase: SupabaseClient, profile: { id: string; full_name?: string | null }, today: string): Promise<AthleteHubData | null> {
  const c = await supabase.from("clients").select("id, trainer_id, expiry_date").eq("profile_id", profile.id).maybeSingle();
  if (c.error || !c.data) return null;
  const client = { id: c.data.id as string, trainerId: c.data.trainer_id as string, name: profile.full_name || "Atleta", expiryDate: (c.data.expiry_date as string | null) ?? null };

  const [hub, assessments, ap, pk] = await Promise.all([
    loadClientHub(supabase, client.trainerId, { id: client.id, name: client.name }, today, { suggestions: false }),
    loadAssessments(supabase, client.trainerId, client.id),
    supabase.from("appointments").select("id, client_id, group_id, kind, status, starts_at, ends_at, package_id, workout_assignment_id, title").eq("client_id", client.id).gte("starts_at", `${today}T00:00:00Z`).lte("starts_at", `${addDays(today, 15)}T00:00:00Z`).order("starts_at", { ascending: true }),
    supabase.from("service_packages").select("*").eq("client_id", client.id),
  ]);

  const packages: AthleteHubData["packages"] = { available: false, items: [] };
  if (!pk.error) {
    packages.available = true;
    const pkgs = (pk.data || []) as ServicePackage[];
    const ids = pkgs.map((p) => p.id);
    const le = ids.length ? await supabase.from("package_lessons").select("*").in("package_id", ids) : { data: [], error: null };
    if (!le.error) {
      packages.items = pkgs.map((p) => ({ p, b: packageBalance(p, (le.data || []) as LessonEntry[], today) }))
        .filter((x) => x.b.state === "active")
        .map(({ p, b }) => ({ name: p.name, remaining: b.remaining, total: b.total, expiresAt: p.expires_at, daysToExpiry: b.daysToExpiry, state: b.state }));
    }
  } else if (!isMissingTable(pk.error)) packages.available = false;

  return {
    client,
    hub: { records: hub.records, historySessions: hub.historySessions, error: hub.error },
    appointments: ap.error ? [] : ((ap.data || []) as Appointment[]),
    appointmentsAvailable: !ap.error,
    assessments,
    retestsDue: dueRetests(assessments.assessments, today).length,
    packages,
  };
}
