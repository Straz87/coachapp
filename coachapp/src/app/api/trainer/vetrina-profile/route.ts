import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

// Salva la foto, il testo di presentazione e le testimonianze mostrate nella
// vetrina pubblica del trainer. L'upload del file su Storage avviene lato
// client (stesso pattern delle foto progressi in ProgressForm.tsx); qui
// salviamo solo l'URL risultante, il testo e le testimonianze sul profilo,
// con il client admin per non dipendere da policy RLS aggiuntive.

async function requireTrainerContext() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const { data: profile } = await supabase.from("profiles").select("*").eq("id", user.id).single();
  if (!profile || profile.role !== "trainer") return null;
  return { profile };
}

// POST /api/trainer/vetrina-profile
// Body: { bio, photoUrl, testimonials?: { name: string; text: string }[] }
export async function POST(request: Request) {
  const ctx = await requireTrainerContext();
  if (!ctx) {
    return NextResponse.json({ error: "Non autorizzato" }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const bio = typeof body?.bio === "string" ? body.bio.slice(0, 600) : null;
  const photoUrl = typeof body?.photoUrl === "string" ? body.photoUrl : null;

  const update: Record<string, unknown> = { vetrina_bio: bio, vetrina_photo_url: photoUrl };

  if (Array.isArray(body?.testimonials)) {
    update.vetrina_testimonials = body.testimonials
      .map((t: { name?: unknown; text?: unknown }) => ({
        name: typeof t?.name === "string" ? t.name.trim().slice(0, 60) : "",
        text: typeof t?.text === "string" ? t.text.trim().slice(0, 300) : "",
      }))
      .filter((t: { name: string; text: string }) => t.text.length > 0)
      .slice(0, 10);
  }

  const admin = createAdminClient();
  const { error } = await admin.from("profiles").update(update).eq("id", ctx.profile.id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
