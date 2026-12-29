// Approvazione del programma: logica PURA che decide cosa salvare nel calendario. Il salvataggio vero lo fa il chiamante, solo dopo
// una conferma esplicita del trainer. Non sovrascrive mai sedute esistenti: le date gia' occupate vengono saltate e segnalate.

import type { Block } from "@/lib/workoutTypes";

export function mondayOfIso(value: string): string {
  if (!value) return value;
  const d = new Date(`${value}T12:00:00Z`);
  if (!Number.isFinite(d.getTime())) return value;
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

export function sessionDateFor(startDate: string, weekNumber: number, dayIndex: number): string {
  const d = new Date(`${mondayOfIso(startDate)}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + (weekNumber - 1) * 7 + dayIndex);
  return d.toISOString().slice(0, 10);
}

export type ApprovableSession = { weekNumber: number; dayIndex: number; title: string; activityType: string; blocks: Block[] };
export type ExistingDay = { date: string; title?: string | null; completed?: boolean | null; hasScores?: boolean };
export type ApprovalPlan = {
  toSave: { key: string; date: string; title: string; activityType: string; blocks: Block[] }[];
  skipped: { key: string; date: string; reason: "occupata" | "gia_salvata" | "con_risultati" | "passata" | "non_selezionata" | "vuota"; existingTitle?: string | null }[];
};

export const sessionKey = (s: { weekNumber: number; dayIndex: number }) => `${s.weekNumber}:${s.dayIndex}`;

export function planApproval(args: { sessions: ApprovableSession[]; startDate: string; selected: Set<string>; existing: ExistingDay[]; todayIso: string }): ApprovalPlan {
  const byDate = new Map(args.existing.map((e) => [e.date, e]));
  const plan: ApprovalPlan = { toSave: [], skipped: [] };
  const usedDates = new Set<string>();
  for (const s of args.sessions) {
    const key = sessionKey(s);
    const date = sessionDateFor(args.startDate, s.weekNumber, s.dayIndex);
    if (!args.selected.has(key)) { plan.skipped.push({ key, date, reason: "non_selezionata" }); continue; }
    if (!s.blocks.length) { plan.skipped.push({ key, date, reason: "vuota" }); continue; }
    if (date < args.todayIso) { plan.skipped.push({ key, date, reason: "passata" }); continue; }
    const ex = byDate.get(date);
    if (ex) {
      // Stessa seduta gia' presente (es. approvazione ripetuta): lo si dice, invece di un generico "occupato".
      const same = !!ex.title && ex.title === s.title;
      plan.skipped.push({ key, date, reason: ex.completed || ex.hasScores ? "con_risultati" : same ? "gia_salvata" : "occupata", existingTitle: ex.title ?? null });
      continue;
    }
    if (usedDates.has(date)) { plan.skipped.push({ key, date, reason: "occupata" }); continue; }
    usedDates.add(date);
    plan.toSave.push({ key, date, title: s.title, activityType: s.activityType, blocks: s.blocks });
  }
  return plan;
}

export const SKIP_LABEL: Record<ApprovalPlan["skipped"][number]["reason"], string> = {
  occupata: "giorno gia' occupato da un'altra seduta",
  gia_salvata: "questa seduta e' gia' nel calendario (approvazione precedente)",
  con_risultati: "contiene risultati dell'atleta",
  passata: "data passata",
  non_selezionata: "non selezionata",
  vuota: "seduta vuota",
};
