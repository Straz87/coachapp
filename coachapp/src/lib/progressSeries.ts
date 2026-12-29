// Serie di progressione per esercizio (carichi, ripetizioni, RPE, tempi). Modulo PURO.
// Usa SOLO dati registrati dall'atleta (exerciseHistory): nessuna interpolazione, nessun giudizio sul "migliore".
// Il tempo e' mostrato com'e': non si assume che un tempo piu' basso sia sempre meglio (dipende dall'esercizio).
import type { HistoryPoint } from "./exerciseLog";

export type SeriesMetric = "load" | "reps" | "rpe" | "time";
export const METRIC_LABEL: Record<SeriesMetric, string> = { load: "Carico massimo", reps: "Ripetizioni", rpe: "RPE", time: "Miglior tempo" };
export const METRIC_UNIT: Record<SeriesMetric, string> = { load: "kg", reps: "rip.", rpe: "RPE", time: "" };

export interface SeriesPoint { date: string; value: number }

const pick: Record<SeriesMetric, (p: HistoryPoint) => number | null> = {
  load: (p) => p.topLoadKg,
  reps: (p) => (p.totalReps > 0 ? p.totalReps : null),
  rpe: (p) => p.rpe,
  time: (p) => p.bestTimeSec,
};

// Un punto per seduta registrata; le sedute "non eseguite" e i valori mancanti non generano punti (mai zero inventati).
export function buildSeries(points: HistoryPoint[], metric: SeriesMetric): SeriesPoint[] {
  const out: SeriesPoint[] = [];
  for (const p of points) {
    if (p.skipped) continue;
    const v = pick[metric](p);
    if (v == null || !Number.isFinite(v)) continue;
    out.push({ date: p.date, value: v });
  }
  return out;
}

// Metriche con almeno un dato: l'interfaccia mostra solo quelle.
export function availableMetrics(points: HistoryPoint[]): SeriesMetric[] {
  return (["load", "reps", "rpe", "time"] as SeriesMetric[]).filter((m) => buildSeries(points, m).length > 0);
}

export interface SeriesSummary { n: number; first: SeriesPoint; last: SeriesPoint; min: number; max: number; delta: number | null }
export function summarizeSeries(series: SeriesPoint[]): SeriesSummary | null {
  if (!series.length) return null;
  const vals = series.map((s) => s.value);
  const first = series[0], last = series[series.length - 1];
  return { n: series.length, first, last, min: Math.min(...vals), max: Math.max(...vals), delta: series.length > 1 ? Math.round((last.value - first.value) * 100) / 100 : null };
}

export const formatSeconds = (sec: number): string => {
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return m > 0 ? `${m}:${String(s).padStart(2, "0")}` : `${s}s`;
};
export const formatMetric = (metric: SeriesMetric, v: number): string =>
  metric === "time" ? formatSeconds(v) : `${String(Math.round(v * 100) / 100).replace(".", ",")}${METRIC_UNIT[metric] && metric !== "rpe" ? " " + METRIC_UNIT[metric] : ""}`;

// Geometria SVG: asse X proporzionale al tempo reale (non equidistante), asse Y con margine; con un solo punto resta centrato.
export function chartGeometry(series: SeriesPoint[], w: number, h: number, pad = 28): { points: { x: number; y: number; date: string; value: number }[]; path: string; yMin: number; yMax: number } {
  if (!series.length) return { points: [], path: "", yMin: 0, yMax: 0 };
  const t = (d: string) => Date.parse(`${d}T00:00:00Z`);
  const t0 = t(series[0].date), t1 = t(series[series.length - 1].date);
  const vals = series.map((s) => s.value);
  let yMin = Math.min(...vals), yMax = Math.max(...vals);
  if (yMin === yMax) { yMin -= 1; yMax += 1; }
  const span = yMax - yMin;
  yMin -= span * 0.1; yMax += span * 0.1;
  const iw = w - pad * 2, ih = h - pad * 2;
  const points = series.map((s) => ({
    x: Math.round((pad + (t1 === t0 ? iw / 2 : ((t(s.date) - t0) / (t1 - t0)) * iw)) * 10) / 10,
    y: Math.round((pad + ih - ((s.value - yMin) / (yMax - yMin)) * ih) * 10) / 10,
    date: s.date, value: s.value,
  }));
  return { points, path: points.map((p, i) => `${i ? "L" : "M"}${p.x} ${p.y}`).join(" "), yMin, yMax };
}
