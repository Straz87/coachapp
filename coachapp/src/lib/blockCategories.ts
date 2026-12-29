import { Block, getTimerSets, totalTimerSeconds, htmlToLines } from "@/lib/workoutTypes";

// Categorie di blocco della panoramica seduta. Colori statici (Tailwind non vede classi dinamiche).
export type BlockCatKey = "warmup" | "mobility" | "skill" | "strength" | "weightlifting" | "powerlifting" | "endurance" | "metcon" | "cooldown" | "nota" | "altro";

export type BlockCat = { key: BlockCatKey; label: string; hex: string; card: string; chip: string; bar: string; dot: string };

export const BLOCK_CATS: Record<BlockCatKey, BlockCat> = {
  warmup: { key: "warmup", label: "Warm-up", hex: "#f59e0b", card: "border-l-amber-400 bg-amber-50/70", chip: "bg-amber-100 text-amber-800", bar: "bg-amber-400", dot: "bg-amber-400" },
  mobility: { key: "mobility", label: "Mobility", hex: "#a3a3a3", card: "border-l-stone-400 bg-stone-50", chip: "bg-stone-200 text-stone-700", bar: "bg-stone-400", dot: "bg-stone-400" },
  skill: { key: "skill", label: "Skill / Ginnastica", hex: "#eab308", card: "border-l-yellow-400 bg-yellow-50/70", chip: "bg-yellow-100 text-yellow-800", bar: "bg-yellow-400", dot: "bg-yellow-400" },
  strength: { key: "strength", label: "Strength", hex: "#38bdf8", card: "border-l-sky-400 bg-sky-50/70", chip: "bg-sky-100 text-sky-800", bar: "bg-sky-400", dot: "bg-sky-400" },
  weightlifting: { key: "weightlifting", label: "Weightlifting", hex: "#a78bfa", card: "border-l-violet-400 bg-violet-50/70", chip: "bg-violet-100 text-violet-800", bar: "bg-violet-400", dot: "bg-violet-400" },
  powerlifting: { key: "powerlifting", label: "Powerlifting", hex: "#fb7185", card: "border-l-rose-400 bg-rose-50/70", chip: "bg-rose-100 text-rose-800", bar: "bg-rose-400", dot: "bg-rose-400" },
  endurance: { key: "endurance", label: "Endurance", hex: "#22d3ee", card: "border-l-cyan-400 bg-cyan-50/70", chip: "bg-cyan-100 text-cyan-800", bar: "bg-cyan-400", dot: "bg-cyan-400" },
  metcon: { key: "metcon", label: "Metcon / WOD", hex: "#e879f9", card: "border-l-fuchsia-400 bg-fuchsia-50/70", chip: "bg-fuchsia-100 text-fuchsia-800", bar: "bg-fuchsia-400", dot: "bg-fuchsia-400" },
  cooldown: { key: "cooldown", label: "Cooldown", hex: "#34d399", card: "border-l-emerald-400 bg-emerald-50/70", chip: "bg-emerald-100 text-emerald-800", bar: "bg-emerald-400", dot: "bg-emerald-400" },
  nota: { key: "nota", label: "Nota", hex: "#fbbf24", card: "border-l-amber-300 bg-amber-50", chip: "bg-amber-100 text-amber-800", bar: "bg-amber-300", dot: "bg-amber-300" },
  altro: { key: "altro", label: "Altro", hex: "#94a3b8", card: "border-l-slate-300 bg-slate-50", chip: "bg-slate-200 text-slate-700", bar: "bg-slate-400", dot: "bg-slate-400" },
};

export function blockCategory(type: string): BlockCatKey {
  const t = (type || "").trim().toLowerCase();
  if (!t) return "altro";
  if (t.includes("nota")) return "nota";
  if (t.includes("warm") || t.includes("riscald")) return "warmup";
  if (t.includes("mobil")) return "mobility";
  if (t.includes("cool") || t.includes("defat") || t.includes("stretch")) return "cooldown";
  if (t.includes("power")) return "powerlifting";
  if (t.includes("weightlift") || t.includes("sollev") || t.includes("olimp")) return "weightlifting";
  if (t.includes("skill") || t.includes("ginnast") || t.includes("gym")) return "skill";
  if (t.includes("endur") || t.includes("aerob") || t.includes("cardio") || t.includes("corsa")) return "endurance";
  if (t.includes("wod") || t.includes("metcon")) return "metcon";
  if (t.includes("strength") || t.includes("forza") || t.includes("movemax") || t.includes("bodybuilding") || t.includes("braccia") || t.includes("addomin")) return "strength";
  return "altro";
}

// Minuti di un blocco: durata esplicita, altrimenti timer, altrimenti sconosciuta (null).
export function blockMinutes(b: Block): number | null {
  const d = parseFloat(String(b.meta?.duration || "").replace(",", "."));
  if (!isNaN(d) && d > 0) return d;
  if (b.timer) {
    try {
      const secs = totalTimerSeconds(getTimerSets(b.timer));
      if (secs > 0) return Math.round(secs / 60);
    } catch {}
    const m = (b.timer.minutes ?? 0) + (b.timer.seconds ?? 0) / 60;
    if (m > 0) return Math.round(m);
  }
  return null;
}

export function intensityOf(b: Block): string | null {
  if (b.meta?.intensity) return b.meta.intensity;
  if (b.rpe !== null && b.rpe !== undefined) return b.rpe >= 9 ? "Massimale" : b.rpe >= 7 ? "Alta" : b.rpe >= 5 ? "Media" : "Bassa";
  return null;
}

const INT_ORDER = ["Bassa", "Media", "Alta", "Massimale"];

export type SessionStats = {
  blockCount: number; // note escluse
  minutes: number; // somma dei blocchi con durata nota
  allKnown: boolean;
  categories: BlockCatKey[];
  intensity: string | null; // la piu' alta tra i blocchi
  focus: string[];
};

export function sessionStats(blocks: Block[], activity?: string | null): SessionStats {
  const real = blocks.filter((b) => blockCategory(b.type) !== "nota");
  let minutes = 0;
  let known = 0;
  for (const b of real) {
    const m = blockMinutes(b);
    if (m !== null) { minutes += m; known += 1; }
  }
  const cats = Array.from(new Set(real.map((b) => blockCategory(b.type))));
  let top = -1;
  for (const b of real) {
    const i = INT_ORDER.indexOf(intensityOf(b) || "");
    if (i > top) top = i;
  }
  const focus = [activity, ...real.map((b) => b.meta?.focus)].filter((x): x is string => !!x && x.trim() !== "");
  return { blockCount: real.length, minutes, allKnown: real.length > 0 && known === real.length, categories: cats, intensity: top >= 0 ? INT_ORDER[top] : null, focus: Array.from(new Set(focus)) };
}

export function blockLines(b: Block): string[] {
  return htmlToLines(b.description);
}
