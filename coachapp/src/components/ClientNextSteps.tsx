import Link from "next/link";
import type { Suggestion } from "@/lib/engine";

const SEV: Record<Suggestion["severity"], string> = { info: "border-gray-200", attenzione: "border-amber-300 bg-amber-50", azione: "border-red-300 bg-red-50" };

// Suggerimenti di adattamento (stesso motore dell'Analisi). Sono PROPOSTE: non modificano schede, carichi o programmi.
export default function ClientNextSteps({ suggestions, clientId }: { suggestions: Suggestion[]; clientId: string }) {
  return (
    <section id="suggerimenti" className="scroll-mt-14" data-testid="client-suggestions">
      <div className="flex items-center justify-between mb-2">
        <h2 className="font-semibold">Suggerimenti</h2>
        <Link href={`/trainer/analisi?ctx=cliente&id=${clientId}`} className="text-sm text-gray-500 hover:underline">Analisi completa →</Link>
      </div>
      <p className="text-xs text-gray-500 mb-3">Proposte calcolate sui dati registrati. Le soglie sono provvisorie (decisioni 15–17, non approvate): decidi tu se applicarle. Nulla viene modificato in automatico.</p>
      {suggestions.length === 0 ? (
        <p className="text-sm text-gray-500">Nessun suggerimento: dati insufficienti o nessuna anomalia.</p>
      ) : (
        <ul className="space-y-2">
          {suggestions.map((s) => (
            <li key={s.id} className={`rounded-xl border p-3 text-sm ${SEV[s.severity]}`}>
              <div className="font-semibold">{s.title} <span className="ml-1 rounded-full bg-white/70 border px-2 py-0.5 text-[10px] font-normal">proposta</span></div>
              <ul className="list-disc ml-5 text-gray-600">{s.because.map((b, i) => <li key={i}>{b}</li>)}</ul>
              <p className="mt-1">{s.proposal}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
