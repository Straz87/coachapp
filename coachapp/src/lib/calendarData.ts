// Lettura dati per gli indicatori del calendario (server, SOLA LETTURA).
// Prima delle migrazioni 033/034 le tabelle nuove non esistono: i relativi indicatori risultano "non attivi", senza errori a schermo.
import type { SupabaseClient } from "@supabase/supabase-js";
import { buildMarkers, monthGrid, type DeadlineInput, type Marker } from "./calendarOverview";
import { addDays, packageBalance, type ServicePackage, type LessonEntry } from "./business";
import type { Appointment } from "./agenda";
import { loadAssessments } from "./assessmentData";
import { dueRetests, STALE_AFTER_DAYS } from "./assessment";

const isMissingTable = (e: any) => !!e && (e.code === "42P01" || e.code === "PGRST205" || /does not exist|schema cache/i.test(e.message || ""));

export interface CalendarOverviewData {
  ym: string;
  today: string;
  markers: Marker[];
  appointmentsAvailable: boolean; // 033
  packagesAvailable: boolean; // 033
  assessmentsAvailable: boolean; // 034
  retestsIncluded: boolean; // solo con un cliente selezionato
  error: string | null;
}

export async function loadCalendarOverview(supabase: SupabaseClient, trainerId: string, args: { ym: string; clientId: string | null; today: string }): Promise<CalendarOverviewData> {
  const { ym, clientId, today } = args;
  const grid = monthGrid(ym);
  const from = grid[0]?.[0]?.day ?? `${ym}-01`;
  const to = grid.length ? grid[grid.length - 1][6].day : `${ym}-28`;
  const base: CalendarOverviewData = { ym, today, markers: [], appointmentsAvailable: false, packagesAvailable: false, assessmentsAvailable: false, retestsIncluded: !!clientId, error: null };

  let cq = supabase.from("clients").select("id, expiry_date, status, profiles:profile_id(full_name)").eq("trainer_id", trainerId);
  if (clientId) cq = cq.eq("id", clientId);
  let wq = supabase.from("workout_assignments").select("id, client_id, date, title, completed").eq("trainer_id", trainerId).gte("date", from).lte("date", to);
  if (clientId) wq = wq.eq("client_id", clientId);
  const [cl, wk] = await Promise.all([cq, wq]);
  if (cl.error || wk.error) return { ...base, error: "Calendario non caricato completamente" };
  const clients = (cl.data || []) as any[];
  const names = new Map(clients.map((c) => [c.id as string, (c.profiles?.full_name as string) || "Cliente"]));
  const deadlines: DeadlineInput[] = [];
  for (const c of clients) {
    if (c.expiry_date && c.status !== "sospeso") deadlines.push({ day: c.expiry_date, label: "Scadenza abbonamento", clientId: c.id, type: "client_expiry" });
  }

  // Appuntamenti (033)
  let appointments: Appointment[] = [];
  let aq = supabase.from("appointments").select("id, client_id, group_id, kind, status, starts_at, ends_at, package_id, workout_assignment_id, title").eq("trainer_id", trainerId).gte("starts_at", `${from}T00:00:00Z`).lte("starts_at", `${addDays(to, 1)}T00:00:00Z`);
  if (clientId) aq = aq.eq("client_id", clientId);
  const ap = await aq;
  if (!ap.error) { base.appointmentsAvailable = true; appointments = (ap.data || []) as Appointment[]; }
  else if (!isMissingTable(ap.error)) return { ...base, error: "Appuntamenti non caricati" };

  // Pacchetti e pagamenti attesi (033)
  let pq = supabase.from("service_packages").select("*").eq("trainer_id", trainerId);
  if (clientId) pq = pq.eq("client_id", clientId);
  const pk = await pq;
  if (!pk.error) {
    base.packagesAvailable = true;
    const pkgs = (pk.data || []) as ServicePackage[];
    const ids = pkgs.map((p) => p.id);
    const le = ids.length ? await supabase.from("package_lessons").select("*").eq("trainer_id", trainerId).in("package_id", ids) : { data: [], error: null };
    if (!le.error) {
      for (const p of pkgs) {
        const b = packageBalance(p, (le.data || []) as LessonEntry[], today);
        if (b.state === "active" && p.expires_at) deadlines.push({ day: p.expires_at, label: `Scade «${p.name}»`, clientId: p.client_id, type: "package_expiry" });
      }
    }
    let yq = supabase.from("payments").select("client_id, due_date, status, amount").eq("trainer_id", trainerId).in("status", ["pending", "overdue"]).not("due_date", "is", null);
    if (clientId) yq = yq.eq("client_id", clientId);
    const py = await yq;
    if (!py.error) for (const p of (py.data || []) as any[]) deadlines.push({ day: p.due_date, label: "Pagamento atteso", clientId: p.client_id, type: "payment_due" });
  } else if (!isMissingTable(pk.error)) return { ...base, error: "Pacchetti non caricati" };

  // Valutazioni (034) + ritest proposti (soglia provvisoria)
  let assessments: { id: string; client_id: string; assessed_on: string; kind: string }[] = [];
  if (clientId) {
    const a = await loadAssessments(supabase, trainerId, clientId);
    base.assessmentsAvailable = a.available;
    assessments = a.assessments.filter((x) => x.assessed_on >= from && x.assessed_on <= to).map((x) => ({ id: x.id, client_id: x.client_id, assessed_on: x.assessed_on, kind: x.kind }));
    for (const d of dueRetests(a.assessments, today)) {
      const day = addDays(today, STALE_AFTER_DAYS - d.ageDays);
      if (day) deadlines.push({ day, label: `Ripeti: ${d.label}`, clientId, type: "retest" });
    }
  } else {
    const a = await supabase.from("athlete_assessments").select("id, client_id, assessed_on, kind").eq("trainer_id", trainerId).gte("assessed_on", from).lte("assessed_on", to);
    if (!a.error) { base.assessmentsAvailable = true; assessments = (a.data || []) as any[]; }
  }

  const markers = buildMarkers({
    today,
    workouts: ((wk.data || []) as any[]).map((w) => ({ id: w.id, client_id: w.client_id, date: w.date, title: w.title, completed: w.completed })),
    appointments, assessments, deadlines,
    nameOf: clientId ? undefined : (id) => (id ? names.get(id) || "" : ""),
  });
  return { ...base, markers };
}
