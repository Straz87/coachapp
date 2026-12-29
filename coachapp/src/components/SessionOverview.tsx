import { Block, TIMER_LABELS, getBlockScoresRaw, getTimerSets, formatClock, totalTimerSeconds, scoreLabel } from "@/lib/workoutTypes";
import { BLOCK_CATS, blockCategory, blockLines, blockMinutes, intensityOf, sessionStats } from "@/lib/blockCategories";
import { KIND_LABEL, SCHEME_LABEL, exerciseSummary } from "@/lib/exerciseModel";

function timerLabel(b: Block): string | null {
  const t = b.timer;
  if (!t) return null;
  try {
    if (t.type === "FOR_TIME") return t.noCap ? "For Time · senza limite" : `For Time · cap ${formatClock((t.minutes ?? 0) * 60 + (t.seconds ?? 0))}`;
    const sets = getTimerSets(t);
    const total = formatClock(totalTimerSeconds(sets));
    return sets.length > 1 ? `${sets.length}× ${TIMER_LABELS[t.type] || t.type} · ${total}` : `${TIMER_LABELS[t.type] || t.type} ${total}`;
  } catch {
    return TIMER_LABELS[t.type] || t.type;
  }
}

const INTENSITY_TONE: Record<string, string> = {
  Bassa: "bg-emerald-100 text-emerald-800",
  Media: "bg-amber-100 text-amber-800",
  Alta: "bg-orange-100 text-orange-800",
  Massimale: "bg-rose-100 text-rose-800",
};

function Tile({ label, value, sub }: { label: string; value: React.ReactNode; sub?: string }) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white px-3 py-2.5">
      <p className="text-[10px] font-bold uppercase tracking-wide text-gray-500">{label}</p>
      <p className="mt-0.5 text-lg font-black leading-tight text-gray-900">{value}</p>
      {sub && <p className="text-[11px] text-gray-500">{sub}</p>}
    </div>
  );
}

// Panoramica completa della seduta: durata, blocchi, focus, intensita' e ogni blocco con esercizi e parametri.
export default function SessionOverview({ title, activity, blocks, dateLabel, headerExtra }: { title: string; activity?: string | null; blocks: Block[]; dateLabel?: string; headerExtra?: React.ReactNode }) {
  const st = sessionStats(blocks, activity);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          {dateLabel && <p className="text-xs font-semibold capitalize text-gray-500">{dateLabel}</p>}
          <h3 className="truncate text-xl font-black text-gray-900">{title}</h3>
        </div>
        {headerExtra}
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Tile label="Durata totale" value={st.minutes > 0 ? `${st.minutes} min` : "—"} sub={st.minutes > 0 && !st.allKnown ? "stima parziale" : undefined} />
        <Tile label="Blocchi" value={st.blockCount} />
        <Tile label="Focus" value={<span className="text-sm">{st.focus.length ? st.focus.slice(0, 2).join(" · ") : "—"}</span>} />
        <Tile label="Intensità" value={st.intensity ? <span className={`rounded-full px-2 py-0.5 text-sm ${INTENSITY_TONE[st.intensity] || ""}`}>{st.intensity}</span> : "—"} />
      </div>

      {st.categories.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {st.categories.map((c) => <span key={c} className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${BLOCK_CATS[c].chip}`}>{BLOCK_CATS[c].label}</span>)}
        </div>
      )}

      {blocks.length === 0 && <p className="rounded-xl border border-dashed border-gray-300 p-4 text-center text-sm text-gray-500">Nessun blocco in questa seduta.</p>}

      <div className="space-y-2">
        {blocks.map((b, i) => {
          const cat = BLOCK_CATS[blockCategory(b.type)];
          const min = blockMinutes(b);
          const inten = intensityOf(b);
          const tl = timerLabel(b);
          const ex = b.meta?.exercises?.filter((e) => e.name.trim() || exerciseSummary(e)) || [];
          const lines = blockLines(b);
          const scores = getBlockScoresRaw(b);
          return (
            <section key={i} className={`rounded-xl border border-gray-200 border-l-4 p-3 ${cat.card}`}>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className={`rounded-md px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide ${cat.chip}`}>{cat.label}</span>
                <h4 className="text-sm font-bold text-gray-900">{b.type || "Blocco"}</h4>
                <span className="ml-auto flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-gray-600">
                  {min !== null && <span className="rounded-full bg-white/80 px-2 py-0.5">{min} min</span>}
                  {tl && <span className="rounded-full bg-white/80 px-2 py-0.5">⏱ {tl}</span>}
                  {inten && <span className={`rounded-full px-2 py-0.5 ${INTENSITY_TONE[inten] || "bg-white/80"}`}>{inten}{b.rpe ? ` · RPE ${b.rpe}` : ""}</span>}
                </span>
              </div>
              {b.meta?.focus && <p className="mt-1 text-[11px] font-semibold text-gray-600">Focus: {b.meta.focus}</p>}

              {ex.length > 0 ? (
                <ul className="mt-2 divide-y divide-black/5 overflow-hidden rounded-lg bg-white/70">
                  {ex.map((e) => (
                    <li key={e.id} className="px-2.5 py-1.5 text-xs">
                      <div className="flex flex-wrap items-baseline gap-x-2">
                        <span className="font-bold text-gray-900">{e.name || "Esercizio"}</span>
                        <span className="text-[10px] font-semibold uppercase text-gray-400">{KIND_LABEL[e.kind]}{e.scheme !== "standard" ? ` · ${SCHEME_LABEL[e.scheme]}` : ""}</span>
                      </div>
                      <p className="text-gray-700">{exerciseSummary(e) || "—"}{e.notes ? ` · ${e.notes}` : ""}</p>
                    </li>
                  ))}
                </ul>
              ) : lines.length > 0 ? (
                <ul className="mt-2 space-y-0.5 text-xs leading-relaxed text-gray-700">
                  {lines.map((l, li) => <li key={li}>• {l}</li>)}
                </ul>
              ) : (
                <p className="mt-1 text-xs italic text-gray-400">Blocco vuoto</p>
              )}

              {scores.length > 0 && (
                <p className="mt-2 text-[11px] text-gray-500">Risultato richiesto: {scores.map((s) => `${scoreLabel(s.type)}${s.sets > 1 ? ` ×${s.sets}` : ""}${s.target ? ` (obiettivo ${s.target})` : ""}`).join(", ")}</p>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
