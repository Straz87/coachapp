import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { validateResult, type ResultInput } from "@/lib/assessment";

const isMissingTable = (e: any) => !!e && (e.code === "42P01" || e.code === "PGRST205" || /does not exist|schema cache/i.test(e.message || ""));

// POST /api/trainer/assessments
// Crea una valutazione con i suoi risultati. Validazione completa lato server (stessa libreria del form).
// Usa il client con RLS del trainer (nessuna service key): la policy impedisce di scrivere su clienti altrui.
// Prima della migrazione 034 risponde 501 con un messaggio chiaro e non scrive nulla.
export async function POST(req: Request) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Non autorizzato" }, { status: 401 });
  const { data: profile } = await supabase.from("profiles").select("id, role").eq("id", user.id).single();
  if (!profile || profile.role !== "trainer") return NextResponse.json({ error: "Non autorizzato" }, { status: 403 });

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Richiesta non valida" }, { status: 400 });
  }
  const clientId = typeof body?.clientId === "string" ? body.clientId : "";
  const assessedOn = typeof body?.assessedOn === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.assessedOn) ? body.assessedOn : "";
  const kind = ["iniziale", "periodica", "rivalutazione"].includes(body?.kind) ? body.kind : "";
  const notes = typeof body?.notes === "string" ? body.notes.trim().slice(0, 1000) : "";
  const items: ResultInput[] = Array.isArray(body?.results) ? body.results : [];
  if (!clientId || !assessedOn || !kind) return NextResponse.json({ error: "Cliente, data e tipo sono obbligatori" }, { status: 400 });
  if (items.length === 0 || items.length > 60) return NextResponse.json({ error: "Inserisci da 1 a 60 misure" }, { status: 400 });
  // la data non puo' essere nel futuro (tolleranza di un giorno per i fusi)
  if (Date.parse(`${assessedOn}T00:00:00Z`) > Date.now() + 86400000) return NextResponse.json({ error: "La data non puo' essere nel futuro" }, { status: 400 });

  const valid: NonNullable<ReturnType<typeof validateResult>["value"]>[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();
  items.forEach((it, i) => {
    const v = validateResult(it);
    if (!v.ok || !v.value) {
      errors.push(`Misura ${i + 1}: ${v.errors.join(", ")}`);
      return;
    }
    const k = `${v.value.item_id}|${v.value.side ?? ""}`;
    if (seen.has(k)) errors.push(`Misura ${i + 1}: test duplicato nella stessa valutazione`);
    seen.add(k);
    valid.push(v.value);
  });
  if (errors.length) return NextResponse.json({ error: "Dati non validi", details: errors }, { status: 422 });

  const { data: client } = await supabase.from("clients").select("id").eq("id", clientId).eq("trainer_id", profile.id).maybeSingle();
  if (!client) return NextResponse.json({ error: "Cliente non trovato" }, { status: 404 });

  const ins = await supabase.from("athlete_assessments").insert({ trainer_id: profile.id, client_id: clientId, assessed_on: assessedOn, kind, notes }).select("id").single();
  if (ins.error) {
    if (isMissingTable(ins.error)) return NextResponse.json({ error: "Valutazioni non ancora attive: migrazione 034 non applicata" }, { status: 501 });
    return NextResponse.json({ error: "Salvataggio non riuscito" }, { status: 500 });
  }
  const rows = valid.map((r) => ({ trainer_id: profile.id, assessment_id: ins.data.id, item_id: r.item_id, label: r.label ?? null, area: r.area ?? null, metric: r.metric ?? null, better_when: r.better_when ?? null, value: r.value, side: r.side ?? null, note: r.note ?? null }));
  const res = await supabase.from("assessment_results").insert(rows);
  if (res.error) {
    // PostgREST non offre transazioni multi-tabella: se i risultati falliscono, la valutazione vuota viene rimossa.
    await supabase.from("athlete_assessments").delete().eq("id", ins.data.id).eq("trainer_id", profile.id);
    return NextResponse.json({ error: "Salvataggio non riuscito" }, { status: 500 });
  }
  return NextResponse.json({ ok: true, id: ins.data.id, saved: rows.length });
}
