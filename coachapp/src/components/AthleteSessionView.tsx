import { Block, TIMER_LABELS, getTimerSets, formatClock, totalTimerSeconds } from "@/lib/workoutTypes";
import { BLOCK_CATS, blockCategory, blockLines, blockMinutes, sessionStats } from "@/lib/blockCategories";
import { KIND_LABEL, SCHEME_LABEL, exerciseSummary } from "@/lib/exerciseModel";

function timerLabel(b: Block): string | null {
  const t = b.timer;
  if (!t) return null;
  try {
    if (t.type === "FOR_TIME") return t.noCap ? "For Time" : `For Time · cap ${formatClock((t.minutes ?? 0) * 60 + (t.seconds ?? 0))}`;
    const sets = getTimerSets(t);
    return `${TIMER_LABELS[t.type] || t.type} ${formatClock(totalTimerSeconds(sets))}`;
  } catch {
    return TIMER_LABELS[t.type] || t.type;
  }
}

// Vista Atleta: leggibile e curata su desktop e smartphone (scura, stile app).
export default function AthleteSessionView({ title, activity, blocks, dateLabel }: { title: string; activity?: string | null; blocks: Block[]; dateLabel?: string }) {
  const st = sessionStats(blocks, activity);
  return (
    <div className="mx-auto w-full max-w-md overflow-hidden rounded-[28px] border border-white/10 bg-[#0a101a] text-slate-100 shadow-2xl">
      <div className="bg-gradient-to-b from-[#16210a] to-[#0a101a] px-5 pb-4 pt-5">
        {dateLabel && <p className="text-[11px] font-bold uppercase tracking-[.16em] text-brand">{dateLabel}</p>}
        <h3 className="mt-1 text-2xl font-black leading-tight text-white">{title}</h3>
        <div className="mt-3 flex flex-wrap gap-2 text-[11px] font-bold">
          {activity && <span className="rounded-full bg-brand px-2.5 py-1 text-brand-dark">{activity}</span>}
          {st.minutes > 0 && <span className="rounded-full bg-white/10 px-2.5 py-1">{st.minutes} min</span>}
          <span className="rounded-full bg-white/10 px-2.5 py-1">{st.blockCount} blocchi</span>
          {st.intensity && <span className="rounded-full bg-white/10 px-2.5 py-1">Intensità {st.intensity.toLowerCase()}</span>}
        </div>
      </div>
      <div className="space-y-3 px-4 pb-5">
        {blocks.map((b, i) => {
          const cat = BLOCK_CATS[blockCategory(b.type)];
          const min = blockMinutes(b);
          const tl = timerLabel(b);
          const ex = b.meta?.exercises?.filter((e) => e.name.trim() || exerciseSummary(e)) || [];
          const lines = blockLines(b);
          const note = blockCategory(b.type) === "nota";
          return (
            <section key={i} className="overflow-hidden rounded-2xl border border-white/10 bg-[#101826]">
              <div className="flex items-center gap-2 border-b border-white/5 px-4 py-2.5">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: cat.hex }} />
                <h4 className="text-sm font-extrabold text-white">{b.type || "Blocco"}</h4>
                <span className="ml-auto flex gap-1.5 text-[11px] font-semibold text-slate-400">
                  {min !== null && <span>{min}′</span>}
                  {tl && <span className="text-brand">⏱ {tl}</span>}
                </span>
              </div>
              <div className="px-4 py-3 text-sm">
                {ex.length > 0 ? (
                  <ul className="space-y-2.5">
                    {ex.map((e) => (
                      <li key={e.id}>
                        <p className="font-bold text-white">{e.name || "Esercizio"} <span className="ml-1 text-[10px] font-semibold uppercase text-slate-500">{KIND_LABEL[e.kind]}{e.scheme !== "standard" ? ` · ${SCHEME_LABEL[e.scheme]}` : ""}</span></p>
                        <p className="text-[13px] text-slate-300">{exerciseSummary(e)}{e.notes ? ` · ${e.notes}` : ""}</p>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <ul className={`space-y-1 ${note ? "italic text-amber-200" : "text-slate-300"}`}>
                    {lines.map((l, li) => <li key={li}>{l}</li>)}
                    {lines.length === 0 && <li className="text-slate-500">—</li>}
                  </ul>
                )}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
