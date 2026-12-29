// Dati dell'Agenda (server, SOLA LETTURA). Senza la migrazione 033 `available` e' false: la pagina lo dichiara e non mostra errori.
import type { SupabaseClient } from "@supabase/supabase-js";
import { findConflicts, mergeAgenda, proposeReminders, type Appointment, type AgendaItem, type Conflict, type Reminder, type WorkoutRef } from "./agenda";
import { addDays, overduePayments, packageAlerts, packageBalance, type LessonEntry, type Payment, type ServicePackage } from "./business";

const isMissingTable = (e: any) => !!e && (e.code === "42P01" || e.code === "PGRST205" || /does not exist|schema cache/i.test(e.message || ""));
export const AGENDA_DAYS_BACK = 7;
export const AGENDA_DAYS_AHEAD = 21;

export interface AgendaData {
  available: boolean;
  today: string;
  from: string;
  to: string;
  clients: { id: string; label: string }[];
  groups: { id: string; label: string }[];
  packages: { id: string; label: string; clientId: string }[];
  items: AgendaItem[];
  conflicts: Conflict[];
  reminders: Reminder[];
  completed: Record<string, boolean>; // workout id -> completata
  appointmentsById: Record<string, Appointment>;
  error: string | null;
}

export async function loadAgenda(supabase: SupabaseClient, trainerId: string, today: string): Promise<AgendaData> {
  const from = addDays(today, -AGENDA_DAYS_BACK)!;
  const to = addDays(today, AGENDA_DAYS_AHEAD)!;
  const out: AgendaData = { available: false, today, from, to, clients: [], groups: [], packages: [], items: [], conflicts: [], reminders: [], completed: {}, appointmentsById: {}, error: null };

  const [cl, gr, wk] = await Promise.all([
    supabase.from("clients").select("id, profiles:profile_id(full_name)").eq("trainer_id", trainerId),
    supabase.from("workout_groups").select("id, name").eq("trainer_id", trainerId),
    supabase.from("workout_assignments").select("id, client_id, date, title, completed").eq("trainer_id", trainerId).gte("date", from).lte("date", to),
  ]);
  if (cl.error || gr.error || wk.error) return { ...out, error: "Agenda non caricata completamente" };
  out.clients = ((cl.data || []) as any[]).map((c) => ({ id: c.id, label: c.profiles?.full_name || "Cliente" }));
  out.groups = ((gr.data || []) as any[]).map((g) => ({ id: g.id, label: g.name }));
  const names = new Map(out.clients.map((c) => [c.id, c.label]));
  const workouts: WorkoutRef[] = ((wk.data || []) as any[]).map((w) => ({ id: w.id, client_id: w.client_id, date: w.date, title: w.title }));
  out.completed = Object.fromEntries(((wk.data || []) as any[]).map((w) => [w.id, !!w.completed]));

  const ap = await supabase.from("appointments").select("id, client_id, group_id, kind, status, starts_at, ends_at, package_id, workout_assignment_id, title").eq("trainer_id", trainerId).gte("starts_at", `${from}T00:00:00Z`).lte("starts_at", `${addDays(to, 1)}T00:00:00Z`).order("starts_at", { ascending: true });
  if (ap.error) {
    if (isMissingTable(ap.error)) return { ...out, items: workouts.map((w) => ({ type: "workout", workout: w }) as AgendaItem) };
    return { ...out, error: "Appuntamenti non caricati" };
  }
  out.available = true;
  const appointments = (ap.data || []) as Appointment[];
  out.appointmentsById = Object.fromEntries(appointments.map((a) => [a.id, a]));
  out.items = mergeAgenda(appointments, workouts).items;
  out.conflicts = findConflicts(appointments);

  const [pk, py] = await Promise.all([
    supabase.from("service_packages").select("*").eq("trainer_id", trainerId),
    supabase.from("payments").select("*").eq("trainer_id", trainerId),
  ]);
  if (!pk.error && !py.error) {
    const pkgs = (pk.data || []) as ServicePackage[];
    const ids = pkgs.map((p) => p.id);
    const le = ids.length ? await supabase.from("package_lessons").select("*").eq("trainer_id", trainerId).in("package_id", ids) : { data: [], error: null };
    const entries = ((le.data || []) as LessonEntry[]);
    out.packages = pkgs.filter((p) => packageBalance(p, entries, today).state === "active").map((p) => ({ id: p.id, clientId: p.client_id, label: `${names.get(p.client_id) || "Cliente"} · ${p.name}` }));
    const payments = ((py.data || []) as any[]).map((p) => ({ ...p, amount: p.amount == null ? null : Number(p.amount) })) as Payment[];
    out.reminders = proposeReminders({
      today, appointments,
      expiringPackages: packageAlerts(pkgs, entries, today).filter((a) => a.kind !== "low_lessons").map((a) => ({ packageId: a.packageId, clientId: a.clientId, daysToExpiry: a.daysToExpiry })),
      overduePaymentIds: overduePayments(payments, today).map((p) => ({ paymentId: p.id, clientId: p.client_id })),
    });
  }
  return out;
}
