// Privacy delle sedute di gruppo: cosa un compagno di gruppo puo' vedere dei punteggi altrui.
// Specchio ESATTO della funzione SQL public.group_scores_sanitize (migrazione 037): stessi criteri, verificati dai test.
//  - tolte le note di blocco  (chiavi "n{i}")
//  - tolto il feedback di seduta (chiave "x:feedback")
//  - azzerata la nota dentro i log per esercizio (chiavi "x…:id")
//  - punteggi di blocco ("3", "3:1") invariati: servono alla classifica
export function sanitizeGroupScores(scores: Record<string, unknown> | null | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(scores || {})) {
    if (/^n/.test(k) || k === "x:feedback") continue;
    if (/^x/.test(k) && v && typeof v === "object" && !Array.isArray(v)) out[k] = { ...(v as Record<string, unknown>), note: "" };
    else out[k] = v;
  }
  return out;
}

export interface BoardRow {
  client_id: string;
  client_scores: Record<string, unknown>;
  clients: { profile_id: string; profiles: { full_name: string } | null } | null;
}

type Db = { from: (t: string) => any; rpc: (fn: string, args: Record<string, unknown>) => any };
const isMissingFn = (e: any) => !!e && (e.code === "42883" || e.code === "PGRST202" || /does not exist|schema cache|Could not find the function/i.test(e.message || ""));

// Tabellone di gruppo per l'ATLETA. Con la migrazione 037 usa group_board() (nessun testo libero altrui nemmeno nel database).
// Senza la 037 legge come prima ma sanifica comunque in codice: l'atleta non vede mai note altrui dall'interfaccia.
// `profileIdOf` mappa client_id -> profile_id (serve a riconoscere "te stesso" nella classifica).
export async function loadGroupBoard(db: Db, groupWorkoutId: string, selfClientId: string, selfProfileId: string): Promise<BoardRow[]> {
  const rpc = await db.rpc("group_board", { p_group_workout_id: groupWorkoutId });
  if (!rpc.error) {
    return ((rpc.data || []) as { client_id: string; full_name: string; client_scores: Record<string, unknown> }[]).map((r) => ({
      client_id: r.client_id,
      client_scores: r.client_scores || {},
      clients: { profile_id: r.client_id === selfClientId ? selfProfileId : `client:${r.client_id}`, profiles: { full_name: r.full_name } },
    }));
  }
  if (!isMissingFn(rpc.error)) return [];
  const { data } = await db.from("group_workout_scores").select("client_id, client_scores, clients(profile_id, profiles(full_name))").eq("group_workout_id", groupWorkoutId);
  return ((data || []) as any[]).map((r) => ({
    client_id: r.client_id,
    client_scores: r.client_id === selfClientId ? r.client_scores || {} : sanitizeGroupScores(r.client_scores),
    clients: r.clients ?? null,
  }));
}
