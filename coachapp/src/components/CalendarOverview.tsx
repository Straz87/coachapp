import Link from "next/link";
import { attentionList, KIND_TEXT, markersByDay, monthGrid, shiftMonth, type Marker, type MarkerKind } from "@/lib/calendarOverview";
import type { CalendarOverviewData } from "@/lib/calendarData";

const DOT: Record<MarkerKind, string> = { workout: "bg-blue-500", appointment: "bg-purple-500", assessment: "bg-teal-500", deadline: "bg-amber-500" };
const MONTHS = ["Gennaio", "Febbraio", "Marzo", "Aprile", "Maggio", "Giugno", "Luglio", "Agosto", "Settembre", "Ottobre", "Novembre", "Dicembre"];
const dateIt = (d: string) => d.split("-").reverse().slice(0, 2).join("/");
const STATE_TEXT: Record<string, string> = { done: "fatto", planned: "in programma", missed: "non completata", no_show: "assente", overdue: "scaduta", upcoming: "in arrivo", cancelled: "annullato" };

// Server component, sola lettura. Riassume nel mese: sedute, appuntamenti, valutazioni e scadenze.
export default function CalendarOverview({ data, clientId, baseQuery }: { data: CalendarOverviewData; clientId: string | null; baseQuery: Record<string, string> }) {
  const grid = monthGrid(data.ym);
  const by = markersByDay(data.markers);
  const [y, m] = data.ym.split("-").map(Number);
  const href = (ym: string) => `/trainer/calendario?${new URLSearchParams({ ...baseQuery, mese: ym }).toString()}`;
  const dayHref = (day: string) => `/trainer/calendario?${new URLSearchParams({ ...(clientId ? { cliente: clientId } : {}), data: day }).toString()}`;
  const attention = attentionList(data.markers, data.today);
  const inactive: string[] = [];
  if (!data.appointmentsAvailable) inactive.push("appuntamenti e pacchetti (migrazione 033)");
  if (!data.assessmentsAvailable) inactive.push("valutazioni (migrazione 034)");

  return (
    <section className="card mb-6" data-testid="calendar-overview" aria-label="Riepilogo del mese">
      <div className="flex items-center justify-between mb-3">
        <h2 className="font-semibold">Riepilogo {MONTHS[m - 1]} {y}</h2>
        <div className="flex gap-2 text-sm">
          <Link href={href(shiftMonth(data.ym, -1))} className="btn-secondary" aria-label="Mese precedente">←</Link>
          <Link href={href(data.today.slice(0, 7))} className="btn-secondary">Oggi</Link>
          <Link href={href(shiftMonth(data.ym, 1))} className="btn-secondary" aria-label="Mese successivo">→</Link>
        </div>
      </div>

      {data.error && <p className="text-sm text-red-600 mb-2">{data.error}</p>}

      <div className="flex flex-wrap gap-3 text-xs text-gray-600 mb-2" data-testid="calendar-legend">
        {(Object.keys(DOT) as MarkerKind[]).map((k) => (
          <span key={k} className="inline-flex items-center gap-1"><span className={`inline-block w-2.5 h-2.5 rounded-full ${DOT[k]}`} />{KIND_TEXT[k]}</span>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-px text-center text-xs text-gray-500 mb-1">{["L", "M", "M", "G", "V", "S", "D"].map((d, i) => <div key={i}>{d}</div>)}</div>
      <div className="grid grid-cols-7 gap-1">
        {grid.flat().map((c) => {
          const ms = by.get(c.day) || [];
          const kinds = (Object.keys(DOT) as MarkerKind[]).filter((k) => ms.some((x) => x.kind === k));
          return (
            <Link key={c.day} href={dayHref(c.day)} title={ms.map((x) => `${KIND_TEXT[x.kind]}: ${x.label}`).join("\n") || undefined}
              className={`rounded-lg border p-1 min-h-[3rem] text-xs ${c.inMonth ? "bg-white" : "bg-gray-50 text-gray-300"} ${c.day === data.today ? "border-brand" : "border-gray-100"} hover:bg-gray-50`}>
              <div>{Number(c.day.slice(8))}</div>
              <div className="flex gap-0.5 mt-1 flex-wrap">{kinds.map((k) => <span key={k} className={`w-2 h-2 rounded-full ${DOT[k]}`} />)}</div>
            </Link>
          );
        })}
      </div>

      {inactive.length > 0 && (
        <p className="text-xs text-gray-500 mt-3" data-testid="calendar-inactive">Non ancora attivi: {inactive.join("; ")}. Gli altri indicatori sono già operativi.</p>
      )}
      {!data.retestsIncluded && <p className="text-xs text-gray-500 mt-1">I test da ripetere compaiono quando selezioni un cliente.</p>}

      <div className="mt-4" data-testid="calendar-attention">
        <h3 className="font-semibold text-sm mb-1">Da gestire (scadute e prossimi 14 giorni)</h3>
        {attention.length === 0 ? (
          <p className="text-sm text-gray-500">Niente in sospeso.</p>
        ) : (
          <ul className="text-sm divide-y divide-gray-100">
            {attention.slice(0, 15).map((a: Marker, i) => (
              <li key={i} className="py-1 flex gap-2 items-center">
                <span className={`w-2 h-2 rounded-full shrink-0 ${DOT[a.kind]}`} />
                <span className="text-gray-500 w-12 shrink-0">{dateIt(a.day)}{a.time ? ` ${a.time}` : ""}</span>
                <span className="flex-1">{a.label}</span>
                <span className={`text-xs ${a.state === "overdue" ? "text-red-600" : "text-gray-500"}`}>{STATE_TEXT[a.state] ?? ""}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="text-[11px] text-gray-400 mt-1">I test da ripetere usano una soglia di 90 giorni: è una proposta in attesa di validazione.</p>
      </div>
    </section>
  );
}
