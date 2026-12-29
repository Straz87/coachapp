"use client";

import { useMemo, useState } from "react";
import { exerciseHistory, loggedExercises, type HistorySession } from "@/lib/exerciseLog";
import { availableMetrics, buildSeries, chartGeometry, formatMetric, METRIC_LABEL, summarizeSeries, type SeriesMetric } from "@/lib/progressSeries";

const W = 560, H = 200;
const dateIt = (d: string) => d.split("-").reverse().slice(0, 2).join("/");

// Grafici di progressione per esercizio: solo dati registrati dall'atleta (carichi, ripetizioni, RPE, tempi).
export default function ExerciseHistoryCharts({ sessions }: { sessions: HistorySession[] }) {
  const exercises = useMemo(() => loggedExercises(sessions), [sessions]);
  const [name, setName] = useState<string>(exercises[0]?.name ?? "");
  const [metricPref, setMetricPref] = useState<SeriesMetric>("load");

  const points = useMemo(() => (name ? exerciseHistory(sessions, name) : []), [sessions, name]);
  const metrics = useMemo(() => availableMetrics(points), [points]);
  const metric: SeriesMetric = metrics.includes(metricPref) ? metricPref : metrics[0] ?? "load";
  const series = useMemo(() => buildSeries(points, metric), [points, metric]);
  const sum = summarizeSeries(series);
  const geo = chartGeometry(series, W, H);

  if (!exercises.length) {
    return (
      <div className="card text-sm" data-testid="exercise-history-empty">
        <b>Nessuna registrazione per esercizio.</b>
        <p className="text-gray-500 mt-1">I grafici compaiono quando l&apos;atleta registra serie, ripetizioni, carichi, RPE o tempi dentro un blocco (sezione «Registra» di ogni esercizio).</p>
      </div>
    );
  }

  return (
    <div className="card" data-testid="exercise-history">
      <div className="flex flex-wrap gap-3 items-end mb-3">
        <label className="text-sm">
          <span className="block text-xs text-gray-500">Esercizio</span>
          <select className="input" value={name} onChange={(e) => setName(e.target.value)} aria-label="Esercizio">
            {exercises.map((e) => <option key={e.name} value={e.name}>{e.name} ({e.sessions} sedute)</option>)}
          </select>
        </label>
        <div className="flex gap-1" role="tablist" aria-label="Metrica">
          {metrics.map((m) => (
            <button key={m} role="tab" aria-selected={m === metric} onClick={() => setMetricPref(m)} className={`rounded-lg px-3 py-1.5 text-sm ${m === metric ? "bg-brand text-brand-dark" : "text-gray-600 hover:bg-gray-50"}`}>{METRIC_LABEL[m]}</button>
          ))}
        </div>
      </div>

      {!series.length ? (
        <p className="text-sm text-gray-500">Per questo esercizio non ci sono valori registrati per questa metrica.</p>
      ) : (
        <>
          <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label={`${METRIC_LABEL[metric]} · ${name}`} data-testid="exercise-chart">
            <line x1="28" y1={H - 28} x2={W - 28} y2={H - 28} stroke="#e5e7eb" />
            <line x1="28" y1="28" x2="28" y2={H - 28} stroke="#e5e7eb" />
            <text x="4" y="32" fontSize="10" fill="#6b7280">{formatMetric(metric, geo.yMax)}</text>
            <text x="4" y={H - 30} fontSize="10" fill="#6b7280">{formatMetric(metric, Math.max(0, geo.yMin))}</text>
            {geo.points.length > 1 && <path d={geo.path} fill="none" stroke="#2563eb" strokeWidth="2" />}
            {geo.points.map((p) => (
              <g key={p.date + p.value}>
                <circle cx={p.x} cy={p.y} r="4" fill="#2563eb"><title>{`${dateIt(p.date)}: ${formatMetric(metric, p.value)}`}</title></circle>
              </g>
            ))}
            <text x="28" y={H - 10} fontSize="10" fill="#6b7280">{dateIt(series[0].date)}</text>
            <text x={W - 28} y={H - 10} fontSize="10" fill="#6b7280" textAnchor="end">{dateIt(series[series.length - 1].date)}</text>
          </svg>
          {sum && (
            <p className="text-sm text-gray-600" data-testid="exercise-summary">
              {sum.n} {sum.n === 1 ? "registrazione" : "registrazioni"} · prima {formatMetric(metric, sum.first.value)} · ultima {formatMetric(metric, sum.last.value)}
              {sum.delta != null && ` · variazione ${sum.delta > 0 ? "+" : ""}${formatMetric(metric, sum.delta)}`}
            </p>
          )}
        </>
      )}
      <p className="text-[11px] text-gray-400 mt-2">Dati inseriti dall&apos;atleta, mostrati senza interpretazione. Per il tempo non si assume che «più basso» sia sempre meglio.</p>
    </div>
  );
}
