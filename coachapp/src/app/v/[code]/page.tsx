import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

// Link corto della vetrina pubblica: /v/<primi 8 caratteri dell'id trainer>
// al posto di /vetrina/<id intero>.
export default async function ShortVetrinaPage({ params }: { params: { code: string } }) {
  const code = (params.code || "").toLowerCase();
  let target: string | null = null;
  let problem = "";

  if (!/^[0-9a-f]{8}$/.test(code)) {
    problem = "codice non valido";
  } else {
    try {
      const admin = createAdminClient();
      const { data: trainers, error } = await admin
        .from("profiles")
        .select("id, role");
      if (error) problem = "errore: " + error.message;
      const match = (trainers || []).find(
        (t: { id: string; role: string }) =>
          t.role === "trainer" && String(t.id).toLowerCase().startsWith(code)
      );
      if (match?.id) target = `/vetrina/${match.id}`;
      else if (!problem) problem = "trainer non trovato (" + (trainers || []).length + " profili)";
    } catch (e) {
      problem = "eccezione: " + (e instanceof Error ? e.message : String(e));
    }
  }

  if (target) redirect(target);

  return (
    <div className="min-h-screen flex items-center justify-center p-6 bg-gray-50">
      <div className="card max-w-sm text-center">
        <p className="text-gray-500 text-sm">Pagina non disponibile.</p>
        <p className="text-gray-400 text-xs mt-2">{problem}</p>
      </div>
    </div>
  );
}
