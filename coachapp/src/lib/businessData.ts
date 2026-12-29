// Lettura dei dati commerciali (server). SOLA LETTURA.
// Funziona anche prima della migrazione 033: se le tabelle nuove non esistono, `available` e' false
// e il pannello lo dice chiaramente (nessun dato inventato, nessun errore a schermo).
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  clientCommercialSummary,
  clientLifecycle,
  lessonsReport,
  overduePayments,
  packageAlerts,
  packageBalance,
  renewalCandidates,
  revenueReport,
  type LessonEntry,
  type Payment,
  type ServicePackage,
} from "./business";

export interface BusinessSnapshot {
  available: boolean; // tabelle 033 presenti
  today: string;
  clients: { id: string; name: string; status: string }[];
  legacyManual: { count: number; amount: number }; // manual_payments esistente (registrato a mano, NON verificato)
  report: ReturnType<typeof revenueReport> | null;
  lessons: ReturnType<typeof lessonsReport> | null;
  alerts: ReturnType<typeof packageAlerts>;
  renewals: ReturnType<typeof renewalCandidates>;
  overdue: Payment[];
  summaries: ReturnType<typeof clientCommercialSummary>[];
  lifecycle: { clientId: string; state: string; reason: string }[];
  error: string | null;
}

export function todayRome(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

const isMissingTable = (e: any) => !!e && (e.code === "42P01" || e.code === "PGRST205" || /does not exist|schema cache/i.test(e.message || ""));

export async function loadBusinessSnapshot(supabase: SupabaseClient, trainerId: string, today = todayRome()): Promise<BusinessSnapshot> {
  const empty: BusinessSnapshot = {
    available: false,
    today,
    clients: [],
    legacyManual: { count: 0, amount: 0 },
    report: null,
    lessons: null,
    alerts: [],
    renewals: [],
    overdue: [],
    summaries: [],
    lifecycle: [],
    error: null,
  };

  const { data: cl, error: clErr } = await supabase
    .from("clients")
    .select("id, status, profiles:profile_id(full_name)")
    .eq("trainer_id", trainerId);
  if (clErr) return { ...empty, error: "Clienti non caricati" };
  const clients = ((cl || []) as any[]).map((c) => ({ id: c.id as string, name: (c.profiles?.full_name as string) || "Cliente", status: (c.status as string) || "attivo" }));
  empty.clients = clients;

  // Storico esistente: pagamenti registrati a mano (dichiarati dal trainer).
  const { data: man } = await supabase.from("manual_payments").select("amount").eq("trainer_id", trainerId);
  if (man) {
    empty.legacyManual = {
      count: man.length,
      amount: Math.round(man.reduce((n: number, m: any) => n + (Number(m.amount) || 0), 0) * 100) / 100,
    };
  }

  const pk = await supabase.from("service_packages").select("*").eq("trainer_id", trainerId);
  if (pk.error) return isMissingTable(pk.error) ? empty : { ...empty, error: "Pacchetti non caricati" };
  const [le, pa] = await Promise.all([
    supabase.from("package_lessons").select("*").eq("trainer_id", trainerId),
    supabase.from("payments").select("*").eq("trainer_id", trainerId),
  ]);
  if (le.error || pa.error) return { ...empty, available: true, error: "Lezioni o pagamenti non caricati" };

  const packages = (pk.data || []) as ServicePackage[];
  const entries = (le.data || []) as LessonEntry[];
  const payments = ((pa.data || []) as any[]).map((p) => ({ ...p, amount: p.amount == null ? null : Number(p.amount) })) as Payment[];
  const ids = clients.map((c) => c.id);

  // Ultima attivita' reale: ultimo allenamento completato (giorno Europe/Rome).
  const { data: done } = await supabase
    .from("workout_assignments")
    .select("client_id, completed_at")
    .eq("trainer_id", trainerId)
    .eq("completed", true)
    .not("completed_at", "is", null)
    .order("completed_at", { ascending: false })
    .limit(3000);
  const lastActivity = new Map<string, string>();
  for (const r of (done || []) as any[]) {
    if (!lastActivity.has(r.client_id)) lastActivity.set(r.client_id, todayRome(new Date(r.completed_at)));
  }

  const balances = new Map(packages.map((p) => [p.id, packageBalance(p, entries, today)]));
  const usable = new Set(packages.filter((p) => balances.get(p.id)?.state === "active").map((p) => p.client_id));

  return {
    ...empty,
    available: true,
    report: revenueReport(payments, packages),
    lessons: lessonsReport(packages, entries, today),
    alerts: packageAlerts(packages, entries, today),
    renewals: renewalCandidates(ids, packages, entries, today),
    overdue: overduePayments(payments, today),
    summaries: ids.map((id) => clientCommercialSummary(id, packages, entries, payments, today)),
    lifecycle: clients.map((c) => ({
      clientId: c.id,
      ...clientLifecycle({ status: c.status, today, lastActivityDay: lastActivity.get(c.id) ?? null, hasUsablePackage: usable.has(c.id) }),
    })),
  };
}
