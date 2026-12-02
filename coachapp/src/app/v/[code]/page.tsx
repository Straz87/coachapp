import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";

// Link corto della vetrina pubblica: /v/<primi 8 caratteri dell'id trainer>
// al posto di /vetrina/<id intero>.
export default async function ShortVetrinaPage({ params }: { params: { code: string } }) {
  const code = (params.code || "").toLowerCase();
  if (!/^[0-9a-f]{8}$/.test(code)) redirect("/");

  const admin = createAdminClient();
  const { data: trainer } = await admin
    .from("profiles")
    .select("id")
    .eq("role", "trainer")
    .gte("id", `${code}-0000-0000-0000-000000000000`)
    .lte("id", `${code}-ffff-ffff-ffff-ffffffffffff`)
    .limit(1)
    .maybeSingle();

  if (trainer?.id) redirect(`/vetrina/${trainer.id}`);
  redirect("/");
}
