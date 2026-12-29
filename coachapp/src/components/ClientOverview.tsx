import Link from "next/link";
import { CLIENT_SECTIONS, type OverviewItem } from "@/lib/clientOverview";

const TONE: Record<OverviewItem["tone"], string> = { ok: "border-green-200 bg-green-50", warn: "border-amber-300 bg-amber-50", info: "border-gray-200 bg-white", na: "border-gray-100 bg-gray-50 text-gray-500" };

// Server component: navigazione per sezioni + riepilogo operativo con link alla sezione di dettaglio.
export function ClientSectionNav() {
  return (
    <nav aria-label="Sezioni della scheda cliente" className="flex gap-2 overflow-x-auto pb-1 text-sm sticky top-0 bg-white/90 backdrop-blur py-2 z-10" data-testid="client-section-nav">
      {CLIENT_SECTIONS.map((s) => (
        <a key={s.id} href={`#${s.id}`} className="shrink-0 rounded-full border border-gray-200 px-3 py-1 hover:bg-gray-50">{s.label}</a>
      ))}
    </nav>
  );
}

export default function ClientOverview({ items }: { items: OverviewItem[] }) {
  return (
    <section id="panoramica" className="scroll-mt-14" data-testid="client-overview">
      <h2 className="font-semibold mb-3">Panoramica</h2>
      <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
        {items.map((i) => (
          <Link key={i.id} href={`#${i.anchor}`} className={`rounded-xl border p-3 ${TONE[i.tone]} hover:shadow-sm`} data-tone={i.tone}>
            <div className="text-xs text-gray-500">{i.label}</div>
            <div className="font-bold">{i.value}</div>
            {i.note && <div className="text-xs text-gray-600">{i.note}</div>}
          </Link>
        ))}
      </div>
    </section>
  );
}
