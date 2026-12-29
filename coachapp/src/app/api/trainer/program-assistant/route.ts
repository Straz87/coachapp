import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  AI_MAX_BODY_BYTES,
  containsHealthDetails,
  generateOpenAIProposal,
  isValidProgramRequest,
} from "@/lib/programAssistantAI";
import type { AssistantProfile } from "@/lib/programAssistant";
import type { MaxInput } from "@/lib/engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const RATE_WINDOW_MS = 60_000;
const MAX_REQUESTS_PER_WINDOW = 5;
const requestsByTrainer = new Map<string, { startedAt: number; count: number }>();

function limited(trainerId: string) {
  const now = Date.now();
  for (const [key, record] of requestsByTrainer) {
    if (now - record.startedAt >= RATE_WINDOW_MS) requestsByTrainer.delete(key);
  }
  if (requestsByTrainer.size > 2000) requestsByTrainer.clear();
  const record = requestsByTrainer.get(trainerId);
  if (!record || now - record.startedAt >= RATE_WINDOW_MS) {
    requestsByTrainer.set(trainerId, { startedAt: now, count: 1 });
    return false;
  }
  if (record.count >= MAX_REQUESTS_PER_WINDOW) return true;
  record.count += 1;
  return false;
}

export async function POST(request: Request) {
  const supabase = createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Sessione non valida." }, { status: 401 });

  const { data: profile } = await supabase
    .from("profiles")
    .select("id, role")
    .eq("id", user.id)
    .maybeSingle();
  if (!profile || profile.role !== "trainer") {
    return NextResponse.json({ error: "Accesso riservato al trainer." }, { status: 403 });
  }

  const contentLength = Number(request.headers.get("content-length") || 0);
  if (contentLength > AI_MAX_BODY_BYTES) return NextResponse.json({ error: "Richiesta troppo grande." }, { status: 413 });
  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).byteLength > AI_MAX_BODY_BYTES) {
    return NextResponse.json({ error: "Richiesta troppo grande." }, { status: 413 });
  }
  let body: unknown;
  try { body = JSON.parse(rawBody); } catch {
    return NextResponse.json({ error: "Formato della richiesta non valido." }, { status: 400 });
  }
  if (!isValidProgramRequest(body)) {
    return NextResponse.json({ error: "Parametri di programmazione non validi." }, { status: 400 });
  }
  if (containsHealthDetails(body.goal)) {
    return NextResponse.json({ error: "L’obiettivo contiene dettagli sanitari. Rimuovili per usare OpenAI oppure continua con il generatore locale.", code: "sensitive_input" }, { status: 422 });
  }
  if (limited(profile.id)) {
    return NextResponse.json({ error: "Hai raggiunto il limite temporaneo di generazioni AI. Riprova tra un minuto o usa il generatore locale.", code: "rate_limited" }, { status: 429, headers: { "Retry-After": "60" } });
  }

  if (!process.env.OPENAI_API_KEY) {
    return NextResponse.json({ error: "OpenAI non è configurato. Puoi continuare con il generatore locale.", code: "ai_not_configured" }, { status: 503 });
  }

  const { data: client, error: clientError } = await supabase
    .from("clients")
    .select("id, induction_goal, induction_secondary_goals, induction_experience, induction_sports_background, induction_days_per_week, induction_session_duration_minutes, induction_availability_notes, induction_equipment, induction_preferences, induction_dislikes, induction_limitations, induction_progression_notes")
    .eq("id", body.clientId)
    .eq("trainer_id", profile.id)
    .maybeSingle();
  if (clientError) return NextResponse.json({ error: "Non riesco a leggere il profilo cliente." }, { status: 500 });
  if (!client) return NextResponse.json({ error: "Cliente non trovato o non associato al trainer." }, { status: 404 });
  const clientProfile = client as AssistantProfile;
  if (containsHealthDetails(clientProfile.induction_goal || "") || containsHealthDetails(clientProfile.induction_secondary_goals || "")) {
    return NextResponse.json({ error: "Il profilo contiene informazioni sanitarie negli obiettivi. Per privacy, usa il generatore locale per questo cliente.", code: "sensitive_profile" }, { status: 422 });
  }

  // Storico completato (con fatica e data di completamento) e massimali registrati: servono al motore deterministico.
  // Limitazioni e note di progressione sono lette SOLO per il promemoria booleano al trainer e non lasciano mai il server.
  const [historyRes, maxesRes] = await Promise.all([
    supabase
      .from("workout_assignments")
      .select("date, activity_type, blocks, completed, completed_at, client_scores, fatigue")
      .eq("client_id", body.clientId)
      .eq("trainer_id", profile.id)
      .eq("completed", true)
      .order("date", { ascending: false })
      .limit(40),
    supabase
      .from("client_maxes")
      .select("exercise_name, value_kg, time_seconds, reps, category, recorded_at")
      .eq("client_id", body.clientId),
  ]);
  if (historyRes.error) return NextResponse.json({ error: "Non riesco a leggere lo storico delle sedute completate." }, { status: 500 });
  if (maxesRes.error) return NextResponse.json({ error: "Non riesco a leggere i massimali registrati." }, { status: 500 });
  const historyRows = historyRes.data;

  try {
    const proposal = await generateOpenAIProposal({
      goal: body.goal.trim(),
      weeks: body.weeks,
      sessionsPerWeek: body.sessionsPerWeek,
      profile: clientProfile,
      historyRows: historyRows || [],
      maxRows: (maxesRes.data || []) as MaxInput[],
    });
    return NextResponse.json(proposal, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const code = error instanceof Error ? error.message : "unknown";
    if (code === "ai_not_configured") {
      return NextResponse.json({ error: "OpenAI non è configurato. Puoi continuare con il generatore locale.", code }, { status: 503 });
    }
    if (code === "invalid_model_config") {
      return NextResponse.json({ error: "La configurazione del modello AI non è valida.", code: "ai_configuration_error" }, { status: 503 });
    }
    return NextResponse.json({ error: "La generazione AI non è riuscita. Riprova o continua con il generatore locale.", code: "ai_unavailable" }, { status: 502 });
  }
}
