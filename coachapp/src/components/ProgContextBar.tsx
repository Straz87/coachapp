"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";

type Opt = { id: string; name: string };
export type Ctx = "cliente" | "gruppo" | "programma" | "generale";

const CTX_LABEL: Record<Ctx, string> = { cliente: "Cliente", gruppo: "Gruppo", programma: "Programma", generale: "Cicli generali" };

// Selettore del soggetto su cui si lavora: cliente, gruppo, programma o programmazione generale.
export default function ProgContextBar({ ctx, id, tab, vista, clients, groups, programs }: { ctx: Ctx; id: string | null; tab: string; vista: string; clients: Opt[]; groups: Opt[]; programs: Opt[] }) {
  const router = useRouter();
  const go = (c: Ctx, i: string | null) => {
    const q = new URLSearchParams({ ctx: c, tab });
    if (i) q.set("id", i);
    if (vista === "mese") q.set("vista", "mese");
    router.push(`/trainer/programmazione?${q.toString()}`);
  };
  const list = ctx === "cliente" ? clients : ctx === "gruppo" ? groups : ctx === "programma" ? programs : [];
  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="inline-flex rounded-xl border border-gray-200 bg-white p-0.5 text-sm font-semibold shadow-sm" role="tablist" aria-label="Soggetto">
        {(Object.keys(CTX_LABEL) as Ctx[]).map((c) => (
          <button key={c} type="button" role="tab" aria-selected={ctx === c} onClick={() => go(c, c === ctx ? id : null)} className={`rounded-lg px-3.5 py-2 transition ${ctx === c ? "bg-brand text-brand-dark shadow-sm" : "text-gray-600 hover:bg-gray-50"}`}>{CTX_LABEL[c]}</button>
        ))}
      </div>
      {ctx !== "generale" && (
        <select className="input !w-auto min-w-[14rem]" value={id || ""} onChange={(e) => go(ctx, e.target.value || null)} aria-label={`Seleziona ${CTX_LABEL[ctx].toLowerCase()}`}>
          <option value="">{`Seleziona ${CTX_LABEL[ctx].toLowerCase()}…`}</option>
          {list.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
      )}
      {ctx === "gruppo" && (
        <Link href="/trainer/clienti?vista=gruppi" className="text-sm font-semibold text-slate-600 underline-offset-2 hover:underline">Gestisci gruppi e partecipanti</Link>
      )}
      {(ctx === "gruppo" || ctx === "cliente") && id && (
        <Link href={`/trainer/analisi?ctx=${ctx}&id=${id}`} className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">Analisi</Link>
      )}
    </div>
  );
}
