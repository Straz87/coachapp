import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

// Link corto della vetrina pubblica: /v/<primi 8 caratteri dell'id trainer>
// al posto di /vetrina/<id intero>.
export default async function ShortVetrinaPage({ params }: { params: { code: string } }) {
  const code = (params.code || "").toLowerCase();
  if (!/^[0-9a-f]{8}$/.test(code)) redirect("/");

  const admin = createAdminClient();
  const { data: trainers } = await admin
    .from("profiles")
    .select("id")
    .eq("role", "trainer");

  const match = (trainers || []).find((t: { id: string }) =>
    String(t.id).toLowerCase().startsWith(code)
  );

  if (match?.id) redirect(`/vetrina/${match.id}`);
  redirect("/");
}
