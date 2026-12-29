// Scrittura di UNA seduta individuale per giorno, con gestione del conflitto (vincolo unico client_id+date, migrazione 035).
// Prima della 035 il vincolo non esiste: la funzione si comporta come un normale insert e i duplicati restano possibili
// (per questo esiste anche findDuplicateDays, usato dallo script di controllo e dai test).
// Principio: un conflitto NON e' un errore tecnico ma un fatto da spiegare al trainer.
import { ensureBlockIds } from "./workoutTypes";

export interface AssignmentInput {
  client_id: string;
  trainer_id: string;
  date: string;
  title: string;
  blocks: unknown[];
  activity_type?: string | null;
}

export type WriteOutcome =
  | { ok: true; mode: "inserted" | "updated" }
  | { ok: false; conflict: boolean; message: string };

// Minimo indispensabile del client Supabase: tipizzato in modo lasco per poterlo simulare nei test.
type Db = { from: (t: string) => any };
const isUnique = (e: any) => !!e && (e.code === "23505" || /duplicate key|unique constraint/i.test(e.message || ""));
export const CONFLICT_MESSAGE = "In questa data esiste gia' una seduta per questo atleta (creata in un'altra scheda o poco fa). Ricarica il calendario: nulla e' stato sovrascritto.";

// Inserimento semplice: su conflitto NON sovrascrive e lo dice.
export async function insertAssignment(db: Db, row: AssignmentInput): Promise<WriteOutcome> {
  const r = await db.from("workout_assignments").insert({ ...row, blocks: ensureBlockIds(row.blocks as any[]), activity_type: row.activity_type ?? null });
  if (!r.error) return { ok: true, mode: "inserted" };
  return isUnique(r.error) ? { ok: false, conflict: true, message: CONFLICT_MESSAGE } : { ok: false, conflict: false, message: `Salvataggio non riuscito: ${r.error.message}` };
}

// Per i flussi che hanno GIA' chiesto conferma di sovrascrittura (copia settimana, modello): su conflitto aggiorna la seduta esistente
// SOLO se non ha risultati dell'atleta; altrimenti la lascia intatta e lo segnala.
export async function upsertAssignmentConfirmed(db: Db, row: AssignmentInput): Promise<WriteOutcome> {
  const ins = await insertAssignment(db, row);
  if (ins.ok || !ins.conflict) return ins;
  const cur = await db.from("workout_assignments").select("id, completed, client_scores").eq("client_id", row.client_id).eq("date", row.date).maybeSingle();
  if (cur.error || !cur.data) return ins;
  if (cur.data.completed || Object.keys(cur.data.client_scores || {}).length > 0) {
    return { ok: false, conflict: true, message: "La seduta esistente ha gia' risultati dell'atleta: non e' stata sovrascritta." };
  }
  const up = await db.from("workout_assignments").update({ title: row.title, blocks: ensureBlockIds(row.blocks as any[]), activity_type: row.activity_type ?? null }).eq("id", cur.data.id).eq("trainer_id", row.trainer_id);
  return up.error ? { ok: false, conflict: false, message: `Salvataggio non riuscito: ${up.error.message}` } : { ok: true, mode: "updated" };
}

// Giorni con piu' sedute per lo stesso cliente (da eseguire PRIMA della migrazione 035). Puro.
export function findDuplicateDays(rows: { client_id: string; date: string; id?: string }[]): { client_id: string; date: string; count: number }[] {
  const m = new Map<string, { client_id: string; date: string; count: number }>();
  for (const r of rows) {
    const k = `${r.client_id}|${r.date}`;
    const e = m.get(k);
    if (e) e.count += 1;
    else m.set(k, { client_id: r.client_id, date: r.date, count: 1 });
  }
  return [...m.values()].filter((x) => x.count > 1).sort((a, b) => (a.date < b.date ? -1 : 1));
}
