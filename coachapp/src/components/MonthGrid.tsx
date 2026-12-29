import Link from "next/link";
import { DOMAINS, domainFromActivity } from "@/lib/domains";

export type MonthItem = { date: string; title: string; activity_type: string | null; blocks: number; done?: boolean };

const DOW = ["Lun", "Mar", "Mer", "Gio", "Ven", "Sab", "Dom"];
const pad = (n: number) => String(n).padStart(2, "0");

// Calendario mensile: ogni giorno mostra le sedute (colore = dominio). Clic = apre quella settimana.
export default function MonthGrid({ year, month, items, hrefFor, prevHref, nextHref, todayIso }: { year: number; month: number; items: MonthItem[]; hrefFor: (iso: string) => string; prevHref: string; nextHref: string; todayIso: string }) {
  const first = new Date(Date.UTC(year, month, 1));
  const lead = (first.getUTCDay() + 6) % 7;
  const dim = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const cells: (string | null)[] = [...Array(lead).fill(null), ...Array.from({ length: dim }, (_, i) => `${year}-${pad(month + 1)}-${pad(i + 1)}`)];
  while (cells.length % 7) cells.push(null);
  const label = first.toLocaleDateString("it-IT", { month: "long", year: "numeric", timeZone: "UTC" });
  const total = items.length;
  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
      <div className="mb-3 flex items-center justify-between">
        <Link href={prevHref} className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm font-semibold hover:bg-gray-50" aria-label="Mese precedente">←</Link>
        <div className="text-center"><h2 className="text-lg font-black capitalize">{label}</h2><p className="text-xs text-gray-500">{total} {total === 1 ? "seduta" : "sedute"} nel mese</p></div>
        <Link href={nextHref} className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm font-semibold hover:bg-gray-50" aria-label="Mese successivo">→</Link>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-bold uppercase text-gray-400">{DOW.map((d) => <div key={d}>{d}</div>)}</div>
      <div className="mt-1 grid grid-cols-7 gap-1">
        {cells.map((iso, i) => {
          if (!iso) return <div key={i} className="min-h-[5.5rem] rounded-lg bg-gray-50/50" />;
          const day = items.filter((x) => x.date === iso);
          const isToday = iso === todayIso;
          return (
            <Link key={iso} href={hrefFor(iso)} className={`min-h-[5.5rem] rounded-lg border p-1.5 transition hover:shadow-md ${isToday ? "border-brand ring-1 ring-brand" : "border-gray-200"}`}>
              <span className={`text-[11px] font-bold ${isToday ? "text-lime-700" : "text-gray-500"}`}>{Number(iso.slice(8))}</span>
              <div className="mt-1 space-y-1">
                {day.slice(0, 2).map((x, k) => (
                  <span key={k} className={`block truncate rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${DOMAINS[domainFromActivity(x.activity_type)].light}`}>{x.done ? "✓ " : ""}{x.title}</span>
                ))}
                {day.length > 2 && <span className="block text-[10px] font-semibold text-gray-400">+{day.length - 2}</span>}
              </div>
            </Link>
          );
        })}
      </div>
      <div className="mt-3 flex flex-wrap gap-2 text-[10px] font-semibold text-gray-500">
        {Object.values(DOMAINS).filter((d) => d.key !== "altro").map((d) => <span key={d.key} className="flex items-center gap-1"><i className="h-2 w-2 rounded-full" style={{ background: d.hex }} />{d.label}</span>)}
      </div>
    </div>
  );
}
