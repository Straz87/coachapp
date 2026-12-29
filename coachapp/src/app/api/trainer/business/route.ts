import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { todayRome } from "@/lib/businessData";
import { localDay } from "@/lib/agenda";
import { APPOINTMENT_STATUSES, consumesLesson, validateAppointmentInput, validateLessonInput, validatePackageInput, validatePaymentInput } from "@/lib/businessInput";

const isMissingTable = (e: any) => !!e && (e.code === "42P01" || e.code === "PGRST205" || /does not exist|schema cache/i.test(e.message || ""));
const NOT_ACTIVE = "Funzione non ancora attiva: migrazione 033 non applicata";

// POST /api/trainer/business   { action, ...campi }
// Azioni: create_package · record_payment · record_lesson · create_appointment · set_appointment_status
// Sicurezza: sessione trainer, client RLS (nessuna service key), proprieta' di cliente/pacchetto/appuntamento verificata.
// Prima della migrazione 033 risponde 501 e non scrive nulla. I pagamenti inseriti qui sono sempre di fonte «manual».
export async function POST(req: Request) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Non autorizzato" }, { status: 401 });
  const { data: profile } = await supabase.from("profiles").select("id, role").eq("id", user.id).single();
  if (!profile || profile.role !== "trainer") return NextResponse.json({ error: "Non autorizzato" }, { status: 403 });

  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Richiesta non valida" }, { status: 400 }); }
  const today = todayRome();
  const trainerId = profile.id as string;
  const bad = (errors: string[]) => NextResponse.json({ error: "Dati non validi", details: errors }, { status: 422 });
  const fail = (e: any) => (isMissingTable(e) ? NextResponse.json({ error: NOT_ACTIVE }, { status: 501 }) : NextResponse.json({ error: "Operazione non riuscita" }, { status: 500 }));
  const ownsClient = async (id: string | null) => !id || !!(await supabase.from("clients").select("id").eq("id", id).eq("trainer_id", trainerId).maybeSingle()).data;
  const packageOf = async (id: string | null) => (id ? (await supabase.from("service_packages").select("id, client_id").eq("id", id).eq("trainer_id", trainerId).maybeSingle()).data : null);

  switch (body?.action) {
    case "create_package": {
      const v = validatePackageInput(body);
      if (!v.ok || !v.value) return bad(v.errors);
      if (!(await ownsClient(v.value.client_id))) return NextResponse.json({ error: "Cliente non trovato" }, { status: 404 });
      const r = await supabase.from("service_packages").insert({ trainer_id: trainerId, ...v.value }).select("id").single();
      return r.error ? fail(r.error) : NextResponse.json({ ok: true, id: r.data.id });
    }
    case "record_payment": {
      const v = validatePaymentInput(body, today);
      if (!v.ok || !v.value) return bad(v.errors);
      if (!(await ownsClient(v.value.client_id))) return NextResponse.json({ error: "Cliente non trovato" }, { status: 404 });
      if (v.value.package_id) {
        const p = await packageOf(v.value.package_id);
        if (!p || p.client_id !== v.value.client_id) return bad(["il pacchetto non appartiene a questo cliente"]);
      }
      const r = await supabase.from("payments").insert({ trainer_id: trainerId, ...v.value }).select("id").single();
      return r.error ? fail(r.error) : NextResponse.json({ ok: true, id: r.data.id });
    }
    case "record_lesson": {
      const v = validateLessonInput(body, today);
      if (!v.ok || !v.value) return bad(v.errors);
      if (!(await packageOf(v.value.package_id))) return NextResponse.json({ error: "Pacchetto non trovato" }, { status: 404 });
      const r = await supabase.from("package_lessons").insert({ trainer_id: trainerId, ...v.value }).select("id").single();
      return r.error ? fail(r.error) : NextResponse.json({ ok: true, id: r.data.id });
    }
    case "create_appointment": {
      const v = validateAppointmentInput(body);
      if (!v.ok || !v.value) return bad(v.errors);
      if (!(await ownsClient(v.value.client_id))) return NextResponse.json({ error: "Cliente non trovato" }, { status: 404 });
      if (v.value.group_id && !(await supabase.from("workout_groups").select("id").eq("id", v.value.group_id).eq("trainer_id", trainerId).maybeSingle()).data) return NextResponse.json({ error: "Gruppo non trovato" }, { status: 404 });
      if (v.value.package_id) {
        const p = await packageOf(v.value.package_id);
        if (!p || (v.value.client_id && p.client_id !== v.value.client_id)) return bad(["il pacchetto non appartiene a questo cliente"]);
      }
      // Le sovrapposizioni vengono SEGNALATE al trainer (campo `conflicts`), non bloccano e non vengono risolte da sole.
      const near = await supabase.from("appointments").select("id, client_id, group_id, kind, status, starts_at, ends_at, title").eq("trainer_id", trainerId).lt("starts_at", v.value.ends_at).gt("ends_at", v.value.starts_at).neq("status", "cancelled");
      if (near.error && isMissingTable(near.error)) return NextResponse.json({ error: NOT_ACTIVE }, { status: 501 });
      const r = await supabase.from("appointments").insert({ trainer_id: trainerId, ...v.value }).select("id").single();
      return r.error ? fail(r.error) : NextResponse.json({ ok: true, id: r.data.id, conflicts: (near.data || []).length });
    }
    case "set_appointment_status": {
      const status = body?.status;
      if (!(APPOINTMENT_STATUSES as readonly string[]).includes(status) || typeof body?.id !== "string") return bad(["stato o appuntamento non validi"]);
      const cur = await supabase.from("appointments").select("id, client_id, kind, status, starts_at, package_id").eq("id", body.id).eq("trainer_id", trainerId).maybeSingle();
      if (cur.error) return fail(cur.error);
      if (!cur.data) return NextResponse.json({ error: "Appuntamento non trovato" }, { status: 404 });
      const up = await supabase.from("appointments").update({ status, updated_at: new Date().toISOString() }).eq("id", body.id).eq("trainer_id", trainerId);
      if (up.error) return fail(up.error);
      let lessonConsumed = false;
      if (consumesLesson({ ...(cur.data as any), status })) {
        const ins = await supabase.from("package_lessons").insert({ trainer_id: trainerId, package_id: cur.data.package_id, kind: "consumed", used_at: localDay(cur.data.starts_at) ?? today, appointment_id: cur.data.id, note: "" });
        // indice unico (appointment_id) → una sola lezione per appuntamento: il doppio click e' innocuo
        if (!ins.error) lessonConsumed = true;
        else if (ins.error.code !== "23505") return fail(ins.error);
      }
      return NextResponse.json({ ok: true, lessonConsumed });
    }
    default:
      return NextResponse.json({ error: "Azione non riconosciuta" }, { status: 400 });
  }
}
