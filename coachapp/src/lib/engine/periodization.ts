// Periodizzazione: macrociclo -> mesocicli -> microcicli (settimane). Deterministica e configurabile via MethodConfig.
// Il macrociclo e' diviso in mesocicli lunghi `deloadEveryWeeks` settimane: nelle prime si costruisce, l'ultima di ogni
// mesociclo COMPLETO e' di scarico. La fase cambia a ogni mesociclo (accumulo -> intensificazione -> realizzazione).

import type { Dimension, EngineDomain } from "@/lib/engine/taxonomy";
import type { Level, MethodConfig } from "@/lib/engine/method";

export type Phase = "accumulo" | "intensificazione" | "realizzazione" | "scarico";
export const PHASE_LABEL: Record<Phase, string> = { accumulo: "Accumulo", intensificazione: "Intensificazione", realizzazione: "Realizzazione", scarico: "Scarico" };

const PHASE_ORDER: Exclude<Phase, "scarico">[] = ["accumulo", "intensificazione", "realizzazione"];
// Peso relativo delle dimensioni per fase (somma 1). Dichiarato e modificabile: serve solo a ripartire le sedute.
export const PHASE_EMPHASIS: Record<Phase, Record<Dimension, number>> = {
  accumulo: { neurale: 0.2, muscolare: 0.5, metabolica: 0.3 },
  intensificazione: { neurale: 0.5, muscolare: 0.25, metabolica: 0.25 },
  realizzazione: { neurale: 0.5, muscolare: 0.15, metabolica: 0.35 },
  scarico: { neurale: 0.3, muscolare: 0.35, metabolica: 0.35 },
};
// Spostamento dell'intensita' (punti %1RM) rispetto alla base di livello, per fase.
const PHASE_INTENSITY_BASE: Record<Phase, number> = { accumulo: -4, intensificazione: 0, realizzazione: 3, scarico: 0 };

export type Microcycle = {
  week: number; // 1..totalWeeks
  mesocycle: number; // 1..n
  weekInMeso: number;
  phase: Phase;
  deload: boolean;
  volumeFactor: number; // moltiplicatore delle serie
  intensityShift: number; // punti %1RM rispetto alla prescrizione base del livello
  rpeShift: number; // spostamento RPE
  emphasis: Record<Dimension, number>;
  note: string;
};
export type Mesocycle = { index: number; weeks: number[]; phase: Phase; label: string };
export type Macrocycle = { totalWeeks: number; mesocycles: Mesocycle[]; microcycles: Microcycle[]; rationale: string[] };

export function planMacrocycle(input: { totalWeeks: number; level: Level; domain: EngineDomain; method: MethodConfig }): Macrocycle {
  const { totalWeeks, level, domain, method } = input;
  if (!Number.isInteger(totalWeeks) || totalWeeks < 1 || totalWeeks > 52) throw new Error("invalid_weeks");
  const p = method.periodization;
  const step = method.domains[domain].progression.weeklyStep;
  const stepPct = method.domains[domain].progression.variable === "pct" ? step : Math.min(step, 2.5);
  const block = p.deloadEveryWeeks;
  const mesocycles: Mesocycle[] = [];
  const micro: Microcycle[] = [];
  const rationale: string[] = [];

  let week = 1;
  let mi = 0;
  while (week <= totalWeeks) {
    const remaining = totalWeeks - week + 1;
    const len = Math.min(block, remaining);
    const complete = len === block && totalWeeks >= block;
    const phase = PHASE_ORDER[mi % PHASE_ORDER.length];
    const weeks = Array.from({ length: len }, (_, i) => week + i);
    mesocycles.push({ index: mi + 1, weeks, phase, label: `Mesociclo ${mi + 1} · ${PHASE_LABEL[phase]}` });
    weeks.forEach((w, k) => {
      const isDeload = complete && k === len - 1;
      const buildIdx = isDeload ? len - 2 : k; // l'intensita' dello scarico si calcola dall'ultima settimana di carico
      const phaseUsed: Phase = isDeload ? "scarico" : phase;
      const baseShift = PHASE_INTENSITY_BASE[phase] + Math.max(0, buildIdx) * stepPct;
      const vol = isDeload ? p.deloadVolumeFactor : phase === "accumulo" ? 1 + p.weeklyVolumeIncrease * k : phase === "intensificazione" ? 1 - 0.05 * k : 0.85;
      const intensityShift = isDeload ? baseShift - p.deloadIntensityDropPct : baseShift;
      micro.push({
        week: w, mesocycle: mi + 1, weekInMeso: k + 1, phase: phaseUsed, deload: isDeload,
        volumeFactor: Math.round(vol * 100) / 100,
        intensityShift: Math.round(intensityShift * 10) / 10,
        rpeShift: isDeload ? -1.5 : Math.round(Math.min(1, buildIdx * 0.5) * 10) / 10,
        emphasis: PHASE_EMPHASIS[phaseUsed],
        note: isDeload ? `Scarico: serie x${p.deloadVolumeFactor}, intensita' -${p.deloadIntensityDropPct} punti %1RM` : `${PHASE_LABEL[phase]} · settimana ${k + 1} di ${len}`,
      });
    });
    week += len;
    mi += 1;
  }
  rationale.push(`Macrociclo di ${totalWeeks} ${totalWeeks === 1 ? "settimana" : "settimane"} in ${mesocycles.length} ${mesocycles.length === 1 ? "mesociclo" : "mesocicli"} da ${block} settimane (livello ${level}).`);
  if (totalWeeks < block) rationale.push(`Durata inferiore a ${block} settimane: nessuna settimana di scarico pianificata, progressione lineare prudente.`);
  else rationale.push(`Una settimana di scarico ogni ${block}: serie x${p.deloadVolumeFactor} e intensita' -${p.deloadIntensityDropPct} punti %1RM.`);
  return { totalWeeks, mesocycles, microcycles: micro, rationale };
}

// Ripartisce `n` sedute settimanali tra le dimensioni secondo l'enfasi della settimana (metodo dei resti maggiori).
// Garantisce che ogni dimensione con enfasi >= 0.25 abbia almeno una seduta quando n >= 3 (copertura minima).
export function allocateDimensions(emphasis: Record<Dimension, number>, n: number): Dimension[] {
  const dims = Object.keys(emphasis) as Dimension[];
  const raw = dims.map((d) => ({ d, q: emphasis[d] * n }));
  const alloc: Record<string, number> = Object.fromEntries(raw.map((r) => [r.d, Math.floor(r.q)]));
  let left = n - Object.values(alloc).reduce((a, b) => a + b, 0);
  for (const r of [...raw].sort((a, b) => (b.q - Math.floor(b.q)) - (a.q - Math.floor(a.q)) || emphasis[b.d] - emphasis[a.d])) {
    if (left <= 0) break;
    alloc[r.d] += 1;
    left -= 1;
  }
  if (n >= 3) {
    for (const d of dims) {
      if (emphasis[d] >= 0.25 && alloc[d] === 0) {
        const donor = dims.filter((x) => alloc[x] > 1).sort((a, b) => alloc[b] - alloc[a])[0];
        if (donor) { alloc[donor] -= 1; alloc[d] += 1; }
      }
    }
  }
  // Ordine nella settimana: alterna per non mettere due sedute ad alta intensita' consecutive.
  const queue: Dimension[] = [];
  const pool = { ...alloc };
  const order: Dimension[] = ["neurale", "metabolica", "muscolare"];
  while (queue.length < n) {
    for (const d of order) if (pool[d] > 0 && queue.length < n && queue[queue.length - 1] !== d) { queue.push(d); pool[d] -= 1; }
    if (!order.some((d) => pool[d] > 0)) break;
    const stuck = order.find((d) => pool[d] > 0 && queue[queue.length - 1] === d);
    if (stuck && order.every((d) => pool[d] === 0 || d === stuck)) { queue.push(stuck); pool[stuck] -= 1; }
  }
  return queue.slice(0, n);
}
