import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { sendPushToProfile } from "@/lib/push";

// POST /api/notifications/workout-completed
// Body: { kind: "individual" | "group", workoutId: string }
//
// Chiamata da AllenamentoGiorno.tsx quando un cliente segna un
// allenamento (individuale o di gruppo) come completato. Risolve il
// trainer_id a partire dall'utente autenticato e invia una notifica push.
export async function POST(request: Request) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Non autorizzato" }, { status: 401 });
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("role, full_name")
    .eq("id", user.id)
    .maybeSingle();
  if (profile?.role !== "client") {
    return NextResponse.json({ error: "Non autorizzato" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const workoutId = typeof body?.workoutId === "string" ? body.workoutId : "";
  const kind = body?.kind;

  if (!workoutId || (kind !== "individual" && kind !== "group")) {
    return NextResponse.json({ error: "Allenamento non valido" }, { status: 400 });
  }

  const { data: client } = await supabase
    .from("clients")
    .select("id, trainer_id")
    .eq("profile_id", user.id)
    .maybeSingle();

  if (!client?.trainer_id) {
    return NextResponse.json({ ok: false });
  }

  let workoutTitle: string | undefined;
  if (kind === "individual") {
    const { data: workout } = await supabase
      .from("workout_assignments")
      .select("title")
      .eq("id", workoutId)
      .eq("client_id", client.id)
      .eq("completed", true)
      .maybeSingle();
    if (!workout) return NextResponse.json({ error: "Allenamento non completato" }, { status: 404 });
    workoutTitle = workout.title;
  } else {
    const { data: score } = await supabase
      .from("group_workout_scores")
      .select("group_workout_id")
      .eq("group_workout_id", workoutId)
      .eq("client_id", client.id)
      .eq("completed", true)
      .maybeSingle();
    if (!score) return NextResponse.json({ error: "Allenamento non completato" }, { status: 404 });

    const { data: workout } = await supabase
      .from("group_workouts")
      .select("title")
      .eq("id", score.group_workout_id)
      .maybeSingle();
    workoutTitle = workout?.title;
  }

  const clientName = profile.full_name || "Un cliente";
  await sendPushToProfile(client.trainer_id, {
    title: "Allenamento completato",
    body: workoutTitle
      ? clientName + " ha completato: " + workoutTitle
      : clientName + " ha completato l'allenamento di oggi",
    url: "/trainer/clienti/" + client.id,
  });

  return NextResponse.json({ ok: true });
}
