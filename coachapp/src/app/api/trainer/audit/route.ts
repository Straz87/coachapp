import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { loadAudit } from "@/lib/auditData";

// GET /api/trainer/audit?table=payments&rowId=...&limit=50 — storico operazioni commerciali (sola lettura, RLS trainer).
export async function GET(req: Request) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Non autorizzato" }, { status: 401 });
  const { data: profile } = await supabase.from("profiles").select("id, role").eq("id", user.id).single();
  if (!profile || profile.role !== "trainer") return NextResponse.json({ error: "Non autorizzato" }, { status: 403 });
  const u = new URL(req.url);
  const table = u.searchParams.get("table") || undefined;
  if (table && !["service_packages", "payments", "package_lessons", "appointments"].includes(table)) return NextResponse.json({ error: "Tabella non valida" }, { status: 422 });
  const out = await loadAudit(supabase, profile.id as string, { table, rowId: u.searchParams.get("rowId") || undefined, limit: Number(u.searchParams.get("limit")) || 50 });
  return NextResponse.json(out);
}
