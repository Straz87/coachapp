import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";

// Link corto per gli inviti personali: /i/<primi 12 caratteri del token>
// al posto di /iscriviti/invito/<token intero>.
export default async function ShortInvitePage({ params }: { params: { code: string } }) {
  const code = (params.code || "").toLowerCase();
  if (!/^[0-9a-f]{12}$/.test(code)) redirect("/");

  const admin = createAdminClient();
  const { data: invite } = await admin
    .from("client_invites")
    .select("token")
    .like("token", `${code}%`)
    .limit(1)
    .maybeSingle();

  if (invite?.token) redirect(`/iscriviti/invito/${invite.token}`);
  redirect("/");
}
