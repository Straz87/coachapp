import Link from "next/link";
import { collectFeedback } from "@/lib/athleteFeedback";
import type { SessionRecord } from "@/lib/analytics";

const KIND: Record<string, string> = { seduta: "Seduta", blocco: "Blocco", esercizio: "Esercizio" };
const MOOD = ["", "molto male", "male", "così così", "bene", "ottimo"];
const dateIt = (d: string) => d.split("-").reverse().slice(0, 2).join("/");

// Server component: note, umore e RPE che l'atleta ha lasciato (sola lettura). La risposta passa dalla chat esistente.
export default function ClientFeedback({ records, profileId }: { records: SessionRecord[]; profileId: string }) {
  const items = collectFeedback(records);
  return (
    <section id="feedback" className="scroll-mt-14" data-testid="client-feedback">
      <div className="flex items-center justify-between mb-2">
        <h2 className="font-semibold">Feedback dell&apos;atleta</h2>
        <Link href={`/trainer/chat/${profileId}`} className="text-sm text-gray-500 hover:underline">Rispondi in chat →</Link>
      </div>
      {items.length === 0 ? (
        <p className="text-sm text-gray-500">Nessuna nota o feedback registrato di recente.</p>
      ) : (
        <ul className="space-y-2">
          {items.map((f, i) => (
            <li key={i} className="rounded-xl border border-gray-200 p-3 text-sm">
              <div className="text-xs text-gray-500">{dateIt(f.date)} · {f.title || "Allenamento"} · {KIND[f.kind]}{f.context ? ` · ${f.context}` : ""}{f.mood ? ` · umore: ${MOOD[f.mood]}` : ""}{f.rpe != null ? ` · RPE ${String(f.rpe).replace(".", ",")}` : ""}</div>
              {f.text && <p className="mt-0.5">{f.text}</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
