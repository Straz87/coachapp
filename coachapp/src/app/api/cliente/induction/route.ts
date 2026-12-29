import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

// POST /api/cliente/induction
// Body: { skip: true } oppure risposte facoltative al questionario.
//
// Salva le risposte al popup di benvenuto del cliente, o segna solo che
// e' stato visto se il cliente sceglie "Piu tardi". Identifica il cliente
// dall'utente autenticato e usa il client admin per scrivere sulla tabella
// clients. Il telefono viene salvato anche sul profilo (profiles.phone) così
// il trainer lo vede dove già lo cerca.
export async function POST(request: Request) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Non autorizzato" }, { status: 401 });
  }

  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  if (!profile || profile.role !== "client") {
    return NextResponse.json({ error: "Non autorizzato" }, { status: 401 });
  }

  const { data: client } = await supabase
    .from("clients")
    .select("id")
    .eq("profile_id", user.id)
    .maybeSingle();

  if (!client) {
    return NextResponse.json({ error: "Cliente non trovato" }, { status: 404 });
  }

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Dati non validi" }, { status: 400 });
  }
  const admin = createAdminClient();

  if (body?.skip) {
    await admin.from("clients").update({ induction_onboarded: true }).eq("id", client.id);
    return NextResponse.json({ ok: true });
  }

  const update: Record<string, any> = { induction_onboarded: true };
  const textFields: [string, string, number][] = [
    ["goal", "induction_goal", 200],
    ["experience", "induction_experience", 80],
    ["limitations", "induction_limitations", 2000],
    ["notes", "induction_notes", 2000],
    ["sportsBackground", "induction_sports_background", 500],
    ["availabilityNotes", "induction_availability_notes", 500],
    ["secondaryGoals", "induction_secondary_goals", 500],
    ["equipment", "induction_equipment", 1000],
    ["preferences", "induction_preferences", 500],
    ["dislikes", "induction_dislikes", 500],
    ["progressionNotes", "induction_progression_notes", 500],
    ["recoveryNotes", "induction_recovery_notes", 500],
    ["health", "induction_health", 2000],
  ];
  for (const [bodyKey, column, maxLength] of textFields) {
    if (typeof body[bodyKey] === "string") {
      const value = body[bodyKey].trim();
      if (value.length > maxLength) {
        return NextResponse.json({ error: "Una risposta supera la lunghezza consentita" }, { status: 400 });
      }
      update[column] = value || null;
    }
  }
  if (body?.daysPerWeek !== "" && body?.daysPerWeek != null) {
    const value = Number(body.daysPerWeek);
    if (!Number.isInteger(value) || value < 1 || value > 7) return NextResponse.json({ error: "Giorni di allenamento non validi" }, { status: 400 });
    update.induction_days_per_week = value;
  } else if (body?.daysPerWeek === "") update.induction_days_per_week = null;
  if (body?.sessionDuration !== "" && body?.sessionDuration != null) {
    const value = Number(body.sessionDuration);
    if (![30, 45, 60, 75, 90].includes(value)) return NextResponse.json({ error: "Durata allenamento non valida" }, { status: 400 });
    update.induction_session_duration_minutes = value;
  } else if (body?.sessionDuration === "") update.induction_session_duration_minutes = null;
  if (typeof body?.sex === "string" && body.sex) update.induction_sex = body.sex;
  if (typeof body?.birthDate === "string" && body.birthDate) update.induction_birth_date = body.birthDate;
  if (typeof body?.phone === "string" && body.phone.trim()) update.induction_phone = body.phone.trim();
  if (typeof body?.city === "string" && body.city.trim()) update.induction_city = body.city.trim();
  if (typeof body?.taxCode === "string" && body.taxCode.trim()) update.induction_tax_code = body.taxCode.trim().toUpperCase();
  if (body?.heightCm !== "" && body?.heightCm != null) {
    const value = Number(body.heightCm);
    if (!Number.isFinite(value) || value < 50 || value > 250) return NextResponse.json({ error: "Altezza non valida" }, { status: 400 });
    update.induction_height_cm = value;
  }
  if (body?.weightKg !== "" && body?.weightKg != null) {
    const value = Number(body.weightKg);
    if (!Number.isFinite(value) || value < 20 || value > 400) return NextResponse.json({ error: "Peso non valido" }, { status: 400 });
    update.induction_weight_kg = value;
  }
  update.induction_updated_at = new Date().toISOString();

  const { error: saveError } = await admin.from("clients").update(update).eq("id", client.id);
  if (saveError) return NextResponse.json({ error: "Errore durante il salvataggio del questionario" }, { status: 500 });

  if (update.induction_phone) {
    const { error: profileError } = await admin.from("profiles").update({ phone: update.induction_phone }).eq("id", user.id);
    if (profileError) return NextResponse.json({ error: "Risposte salvate, ma non è stato possibile aggiornare il telefono del profilo" }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
