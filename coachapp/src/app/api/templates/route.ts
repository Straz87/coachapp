import { NextResponse } from "next/server";
import { requireTrainer } from "@/lib/auth";

// Compatibilita' di schema: nel database reale la tabella workout_templates ha la colonna `title`
// (senza `name` / `activity_type`), mentre la migrazione 016 del repo ne descrive un'altra versione.
// Leggiamo con select("*") e normalizziamo, e in scrittura proviamo prima lo schema 016 poi quello reale.
function normalizeTemplate(row: any) {
  return {
    id: row.id,
    name: row.name ?? row.title ?? "Template",
    activity_type: row.activity_type ?? null,
    blocks: Array.isArray(row.blocks) ? row.blocks : [],
    created_at: row.created_at,
  };
}

// GET /api/templates
// Elenco dei template di allenamento salvati dal trainer, usato dal
// selettore "Carica da template" nell'editor scheda.
export async function GET() {
  const { supabase, profile } = await requireTrainer();

  const { data, error } = await supabase
    .from("workout_templates")
    .select("*")
    .eq("trainer_id", profile.id)
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({ templates: (data || []).map(normalizeTemplate) });
}

// POST /api/templates
// Salva la scheda che si sta modificando come template riutilizzabile.
export async function POST(request: Request) {
  const { supabase, profile } = await requireTrainer();

  const body = await request.json().catch(() => null);
  const name = (body?.name || "").trim();
  const blocks = Array.isArray(body?.blocks) ? body.blocks : [];
  const activityType = body?.activityType || null;

  if (!name) {
    return NextResponse.json({ error: "Dai un nome al template." }, { status: 400 });
  }
  if (blocks.length === 0) {
    return NextResponse.json(
      { error: "La scheda è vuota, non c'è niente da salvare." },
      { status: 400 }
    );
  }

  let res = await supabase
    .from("workout_templates")
    .insert({ trainer_id: profile.id, name, activity_type: activityType, blocks })
    .select("*")
    .single();

  if (res.error && /column .* does not exist|schema cache/i.test(res.error.message)) {
    res = await supabase
      .from("workout_templates")
      .insert({ trainer_id: profile.id, title: name, blocks })
      .select("*")
      .single();
  }

  if (res.error || !res.data) {
    return NextResponse.json({ error: res.error?.message || "Errore nel salvataggio" }, { status: 400 });
  }

  return NextResponse.json({ template: normalizeTemplate(res.data) });
}
