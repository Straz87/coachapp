import { AREA_LABEL, ASSESSMENT_CATALOG, KIND_LABEL, UNIT_LABEL, compareLatest, dueRetests, initialCoverage, definitionOf, type Assessment, type AssessmentArea } from "@/lib/assessment";
import type { AssessmentData } from "@/lib/assessmentData";
import AssessmentForm from "@/components/AssessmentForm";

const fmt = (metric: string, v: number) => {
  if (metric === "time_sec") {
    const m = Math.floor(v / 60);
    const s = Math.round(v % 60);
    return m > 0 ? `${m}:${String(s).padStart(2, "0")}` : `${s}s`;
  }
  return `${String(Math.round(v * 100) / 100).replace(".", ",")} ${UNIT_LABEL[metric as keyof typeof UNIT_LABEL] ?? ""}`.trim();
};
const TREND: Record<string, { text: string; cls: string }> = {
  improved: { text: "migliorato", cls: "text-green-700" },
  worsened: { text: "peggiorato", cls: "text-amber-700" },
  unchanged: { text: "invariato", cls: "text-gray-600" },
  neutral: { text: "variato", cls: "text-gray-600" },
};
const dateIt = (d: string) => d.split("-").reverse().join("/");

// Server component: storico e confronto in sola lettura + form di inserimento (attivo solo con la migrazione 034).
export default function AssessmentPanel({ clientId, data, today, readOnly = false }: { clientId: string; data: AssessmentData; today: string; readOnly?: boolean }) {
  const list: Assessment[] = data.assessments;
  const cmp = compareLatest(list);
  const cov = initialCoverage(list);
  const due = dueRetests(list, today);

  return (
    <section className="mt-6" data-testid="assessment-panel">
      <h2 className="text-lg font-bold mb-1">Valutazioni</h2>
      <p className="text-gray-500 text-sm mb-3">
        Misure oggettive (valutazione iniziale, test periodici, rivalutazioni). Nessuna interpretazione clinica. Massimali e benchmark restano nella sezione «Massimali».
      </p>
      {data.error && <p className="text-sm text-red-600 mb-2">{data.error}</p>}

      {!data.available ? (
        <div className="card text-sm" data-testid="assessment-unavailable">
          <b>Valutazioni non ancora attive.</b>
          {readOnly
            ? <p className="text-gray-500 mt-1">Il tuo trainer non ha ancora attivato questa sezione.</p>
            : <p className="text-gray-500 mt-1">Serve la migrazione 034 (preparata, in attesa di autorizzazione). Finché non è applicata questa sezione non salva né mostra dati.</p>}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="card">
            <h3 className="font-semibold mb-2">Copertura della valutazione iniziale</h3>
            <ul className="text-sm grid grid-cols-1 sm:grid-cols-2 gap-1">
              {cov.map((c) => (
                <li key={c.area} className={c.covered ? "text-green-700" : "text-gray-500"}>
                  {c.covered ? "✓" : "○"} {AREA_LABEL[c.area as AssessmentArea]} {c.covered ? `(${c.items} ${c.items === 1 ? "misura" : "misure"})` : "— non misurata"}
                </li>
              ))}
            </ul>
          </div>

          {due.length > 0 && (
            <div className="card" data-testid="assessment-due">
              <h3 className="font-semibold mb-1">Test da ripetere</h3>
              <ul className="text-sm">{due.map((d) => <li key={d.item_id}>{d.label} — ultima misura {d.ageDays} giorni fa</li>)}</ul>
            </div>
          )}

          <div className="card">
            <h3 className="font-semibold mb-2">Ultima misura e variazione</h3>
            {cmp.length === 0 ? (
              <p className="text-sm text-gray-500">Nessuna valutazione registrata.</p>
            ) : (
              <table className="text-sm w-full" data-testid="assessment-compare">
                <thead><tr className="text-left text-gray-500"><th>Test</th><th>Ultima</th><th>Precedente</th><th>Variazione</th></tr></thead>
                <tbody>
                  {cmp.map((c) => (
                    <tr key={c.item_id + (c.side || "")}>
                      <td>{c.label}{c.side ? ` (${c.side})` : ""}</td>
                      <td>{fmt(c.metric, c.current.value)} <span className="text-xs text-gray-500">{dateIt(c.current.date)}</span></td>
                      <td>{c.previous ? fmt(c.metric, c.previous.value) : "—"}</td>
                      <td>
                        {c.trend ? (
                          <span className={TREND[c.trend].cls}>
                            {TREND[c.trend].text} ({(c.delta as number) > 0 ? "+" : ""}{fmt(c.metric, c.delta as number)}{c.pctChange != null ? `, ${c.pctChange > 0 ? "+" : ""}${String(c.pctChange).replace(".", ",")}%` : ""})
                          </span>
                        ) : (
                          <span className="text-gray-500 text-xs">{c.reason}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div className="card">
            <h3 className="font-semibold mb-2">Storico</h3>
            {list.length === 0 ? (
              <p className="text-sm text-gray-500">Nessuna valutazione.</p>
            ) : (
              <ul className="text-sm space-y-2">
                {list.map((a) => (
                  <li key={a.id}>
                    <b>{dateIt(a.assessed_on)}</b> · {KIND_LABEL[a.kind]} · {a.results.length} {a.results.length === 1 ? "misura" : "misure"}
                    {a.notes ? <span className="text-gray-500"> — {a.notes}</span> : null}
                    <div className="text-xs text-gray-600">
                      {a.results.map((r) => { const d = definitionOf(r); return d ? `${d.label}${r.side ? ` ${r.side}` : ""}: ${fmt(d.metric, r.value)}` : r.item_id; }).join(" · ")}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {!readOnly && <AssessmentForm clientId={clientId} catalog={ASSESSMENT_CATALOG.map((i) => ({ id: i.id, label: i.label, area: i.area, metric: i.metric, bilateral: !!i.bilateral, protocol: i.protocol }))} />}
        </div>
      )}
    </section>
  );
}
