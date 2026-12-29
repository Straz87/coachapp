// Validazione DETERMINISTICA di una programmazione (generata dal motore, proposta dall'AI o modificata): controlla i tetti di sicurezza
// del metodo. L'AI non puo' aggirarli perche' il controllo gira dopo di lei, lato server e lato client.

import type { Block } from "@/lib/workoutTypes";
import { parsePct } from "@/lib/loadCalc";
import { classifyPrescription } from "@/lib/engine/taxonomy";
import type { Level, MethodConfig } from "@/lib/engine/method";

export type Issue = { severity: "error" | "warning"; code: string; message: string; week?: number; dayIndex?: number };
export type SessionLike = { weekNumber: number; dayIndex: number; blocks: Block[] };

const isHeavy = (blocks: Block[]) => blocks.some((b) => (b.meta?.exercises || []).some((r) => classifyPrescription(r)?.dimension === "neurale"));

export function checkProposal(sessions: SessionLike[], level: Level, method: MethodConfig, totalWeeks?: number): Issue[] {
  const issues: Issue[] = [];
  const p = method.periodization;
  const L = method.limits;
  const seen = new Set<string>();
  const byWeek = new Map<number, SessionLike[]>();
  for (const s of sessions) {
    const key = `${s.weekNumber}:${s.dayIndex}`;
    if (seen.has(key)) issues.push({ severity: "error", code: "duplicate_day", message: `Due sedute nello stesso giorno (settimana ${s.weekNumber}).`, week: s.weekNumber, dayIndex: s.dayIndex });
    seen.add(key);
    (byWeek.get(s.weekNumber) || byWeek.set(s.weekNumber, []).get(s.weekNumber)!).push(s);
    if (s.blocks.length > L.maxBlocksPerSession) issues.push({ severity: "error", code: "too_many_blocks", message: `Piu' di ${L.maxBlocksPerSession} blocchi in una seduta.`, week: s.weekNumber, dayIndex: s.dayIndex });
    for (const b of s.blocks) {
      if (b.rpe != null && (b.rpe < 1 || b.rpe > 10)) issues.push({ severity: "error", code: "rpe_range", message: "RPE fuori scala 1-10.", week: s.weekNumber, dayIndex: s.dayIndex });
      for (const r of b.meta?.exercises || []) {
        const pct = parsePct(r.pct);
        if (pct != null && pct > 100) issues.push({ severity: "error", code: "pct_over_100", message: `${r.name}: ${pct}% del 1RM oltre il 100%.`, week: s.weekNumber, dayIndex: s.dayIndex });
        else if (pct != null && pct > p.maxPctCeiling[level]) issues.push({ severity: "warning", code: "pct_ceiling", message: `${r.name}: ${pct}% oltre il tetto del livello ${level} (${p.maxPctCeiling[level]}%).`, week: s.weekNumber, dayIndex: s.dayIndex });
        const rpe = r.rpe ? Number(String(r.rpe).replace(",", ".").split("-").pop()) : null;
        if (rpe != null && Number.isFinite(rpe) && rpe > p.maxRpeCeiling[level] && r.kind !== "metcon" && r.kind !== "endurance") issues.push({ severity: "warning", code: "rpe_ceiling", message: `${r.name}: RPE ${rpe} oltre il tetto del livello ${level} (${p.maxRpeCeiling[level]}).`, week: s.weekNumber, dayIndex: s.dayIndex });
        const sets = Number(r.sets);
        if (Number.isFinite(sets) && sets > L.maxSetsPerMovementPerSession) issues.push({ severity: "warning", code: "too_many_sets", message: `${r.name}: ${sets} serie in una seduta (massimo ${L.maxSetsPerMovementPerSession}).`, week: s.weekNumber, dayIndex: s.dayIndex });
      }
    }
  }
  for (const [week, list] of byWeek) {
    if (list.length > L.maxSessionsPerWeek) issues.push({ severity: "error", code: "too_many_sessions", message: `Settimana ${week}: oltre ${L.maxSessionsPerWeek} sedute.`, week });
    const heavy = list.filter((s) => isHeavy(s.blocks)).sort((a, b) => a.dayIndex - b.dayIndex);
    if (heavy.length > L.maxHeavySessionsPerWeek[level]) issues.push({ severity: "warning", code: "too_many_heavy", message: `Settimana ${week}: ${heavy.length} sedute ad alta intensita' neurale (massimo consigliato ${L.maxHeavySessionsPerWeek[level]} per il livello ${level}).`, week });
    for (let i = 1; i < heavy.length; i++) {
      if (heavy[i].dayIndex - heavy[i - 1].dayIndex < 2) issues.push({ severity: "warning", code: "heavy_consecutive", message: `Settimana ${week}: due sedute ad alta intensita' in giorni consecutivi.`, week, dayIndex: heavy[i].dayIndex });
    }
  }
  if (totalWeeks && totalWeeks >= p.deloadEveryWeeks) {
    // Almeno una settimana a volume ridotto: confronto serie totali per settimana.
    const vol = [...byWeek.entries()].sort(([a], [b]) => a - b).map(([w, l]) => ({ w, sets: l.reduce((a, s) => a + s.blocks.reduce((x, b) => x + (b.meta?.exercises || []).reduce((y, r) => y + (Number(r.sets) || 0), 0), 0), 0) }));
    const max = Math.max(...vol.map((v) => v.sets), 0);
    if (max > 0 && !vol.some((v, i) => i > 0 && v.sets <= max * 0.75)) issues.push({ severity: "warning", code: "no_deload", message: `Programma di ${totalWeeks} settimane senza una settimana di scarico riconoscibile.` });
  }
  return issues;
}
