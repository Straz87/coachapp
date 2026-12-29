// Pacchetti, lezioni e pagamenti di UN cliente (server, SOLA LETTURA). Senza la 033 `available` e' false.
import type { SupabaseClient } from "@supabase/supabase-js";
import { packageBalance, type LessonEntry, type PackageBalance, type Payment, type ServicePackage } from "./business";

const isMissingTable = (e: any) => !!e && (e.code === "42P01" || e.code === "PGRST205" || /does not exist|schema cache/i.test(e.message || ""));

export interface ClientBusiness {
  available: boolean;
  packages: { pkg: ServicePackage; balance: PackageBalance }[];
  payments: Payment[]; // piu' recenti per primi
  error: string | null;
}

export async function loadClientBusiness(supabase: SupabaseClient, trainerId: string, clientId: string, today: string): Promise<ClientBusiness> {
  const none: ClientBusiness = { available: false, packages: [], payments: [], error: null };
  const pk = await supabase.from("service_packages").select("*").eq("trainer_id", trainerId).eq("client_id", clientId).order("purchased_at", { ascending: false });
  if (pk.error) return isMissingTable(pk.error) ? none : { ...none, error: "Pacchetti non caricati" };
  const pkgs = (pk.data || []) as ServicePackage[];
  const ids = pkgs.map((p) => p.id);
  const [le, pa] = await Promise.all([
    ids.length ? supabase.from("package_lessons").select("*").eq("trainer_id", trainerId).in("package_id", ids) : Promise.resolve({ data: [], error: null }),
    supabase.from("payments").select("*").eq("trainer_id", trainerId).eq("client_id", clientId).order("created_at", { ascending: false }).limit(20),
  ]);
  if (le.error || pa.error) return { ...none, available: true, error: "Lezioni o pagamenti non caricati" };
  const entries = (le.data || []) as LessonEntry[];
  return {
    available: true,
    packages: pkgs.map((pkg) => ({ pkg, balance: packageBalance(pkg, entries, today) })),
    payments: ((pa.data || []) as any[]).map((p) => ({ ...p, amount: p.amount == null ? null : Number(p.amount) })) as Payment[],
    error: null,
  };
}
