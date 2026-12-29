import { requireTrainer } from "@/lib/auth";
import FinanceDashboard from "@/components/FinanceDashboard";
import BusinessPanel from "@/components/BusinessPanel";
import { loadBusinessSnapshot } from "@/lib/businessData";

export default async function FinanzaPage() {
  const { supabase, profile } = await requireTrainer();
  const snap = await loadBusinessSnapshot(supabase, profile.id);

  return (
    <div className="max-w-3xl">
      <h1 className="text-2xl font-bold mb-1">Finanza</h1>
      <p className="text-gray-500 text-sm mb-5">Incassi, prezzi, storico dei pagamenti, pacchetti e sconti.</p>
      <FinanceDashboard />
      <BusinessPanel snap={snap} />
    </div>
  );
}
