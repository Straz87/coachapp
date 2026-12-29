// Feedback dell'atleta verso il trainer: raccolta in sola lettura da dati GIA' registrati. Modulo PURO.
// Fonti: umore/nota di seduta, nota di blocco (esistente), nota per esercizio con RPE (blocco 2).
import { readBlockNote } from "./workoutTypes";
import { blockRef, readExerciseLog, readSessionFeedback } from "./exerciseLog";
import type { SessionRecord } from "./analytics";

export interface FeedbackItem {
  date: string;
  title: string;
  athleteName: string;
  kind: "seduta" | "blocco" | "esercizio";
  text: string;
  mood?: number | null;
  rpe?: number | null;
  context?: string;
}

export function collectFeedback(records: SessionRecord[], limit = 12): FeedbackItem[] {
  const out: FeedbackItem[] = [];
  for (const r of records) {
    const sc = r.scores as unknown as Record<string, unknown> | null;
    if (!sc) continue;
    const base = { date: r.date, title: r.title, athleteName: r.athleteName };
    const fb = readSessionFeedback(sc);
    if (fb) out.push({ ...base, kind: "seduta", text: fb.text, mood: fb.mood });
    r.blocks.forEach((b, bi) => {
      const note = readBlockNote(r.scores, bi).trim();
      if (note) out.push({ ...base, kind: "blocco", text: note, context: b.type });
      for (const row of b.meta?.exercises || []) {
        const log = readExerciseLog(sc, blockRef(b, bi), row.id);
        if (log && log.note.trim()) out.push({ ...base, kind: "esercizio", text: log.note.trim(), rpe: log.rpe, context: row.name });
      }
    });
  }
  return out.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)).slice(0, limit);
}
