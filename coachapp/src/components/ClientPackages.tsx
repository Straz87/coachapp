import type { ClientBusiness } from "@/lib/clientBusinessData";
import { LessonControls, PackageForm, PaymentForm, Unavailable } from "@/components/BusinessForms";

const eur = (n: number | null) => (n == null ? "—" : n.toLocaleString("it-IT", { style: "currency", currency: "EUR" }));
const dateIt = (d?: string | null) => (d ? d.split("-").reverse().join("/") : "—");
const STATE: Record<string, string> = { active: "attivo", exhausted: "esaurito", expired: "scaduto", cancelled: "annullato", incomplete: "dati incompleti" };
const PSTATUS: Record<string, string> = { pending: "atteso", received: "ricevuto", overdue: "in ritardo", refunded: "rimborsato", cancelled: "annullato" };
const PSOURCE: Record<string, string> = { manual: "registrato a mano", stripe: "incasso online" };

// Server component: stato commerciale del cliente + flussi operativi (attivi solo con la migrazione 033).
export default function ClientPackages({ clientId, data }: { clientId: string; data: ClientBusiness }) {
  return (
    <section id="pacchetti" className="scroll-mt-14" data-testid="client-packages">
      <h2 className="font-semibold mb-1">Pacchetti, lezioni e pagamenti</h2>
      <p className="text-xs text-gray-500 mb-3">I pagamenti registrati a mano sono dichiarati da te; quelli «online» sono confermati dal processore. Restano sempre distinti.</p>
      {data.error && <p className="text-sm text-red-600 mb-2">{data.error}</p>}
      {!data.available ? (
        <div className="card"><Unavailable what="Il registro di pacchetti, lezioni e pagamenti" /></div>
      ) : (
        <div className="space-y-3">
          {data.packages.length === 0 && <p className="text-sm text-gray-500">Nessun pacchetto registrato.</p>}
          {data.packages.map(({ pkg, balance: b }) => (
            <div key={pkg.id} className="card !p-3 text-sm">
              <div className="flex justify-between gap-2">
                <b>{pkg.name}</b><span className="text-xs text-gray-500">{STATE[b.state]}</span>
              </div>
              <div className="text-gray-600">
                {b.remaining == null ? "Lezioni: totale non definito" : `${b.remaining} lezioni residue su ${b.total}`} · erogate {b.consumed}{b.adjustments ? ` · correzioni ${b.adjustments > 0 ? "+" : ""}${b.adjustments}` : ""}
                {" · "}scadenza {dateIt(pkg.expires_at)}{b.daysToExpiry != null && b.state === "active" ? ` (tra ${b.daysToExpiry} giorni)` : ""} · prezzo {eur(pkg.price ?? null)}
              </div>
              {b.issues.length > 0 && <div className="text-xs text-amber-700">{b.issues.join("; ")}</div>}
              {b.state === "active" && <LessonControls packageId={pkg.id} />}
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            <PackageForm clientId={clientId} />
            <PaymentForm clientId={clientId} packages={data.packages.filter((x) => x.balance.state !== "cancelled").map((x) => ({ id: x.pkg.id, label: x.pkg.name }))} />
          </div>
          {data.payments.length > 0 && (
            <ul className="text-sm divide-y divide-gray-100" data-testid="client-payments">
              {data.payments.slice(0, 10).map((p) => (
                <li key={p.id} className="py-1 flex justify-between gap-2">
                  <span>{dateIt(p.paid_at ?? p.due_date)}</span><span>{eur(p.amount)}</span>
                  <span className="text-gray-500">{PSTATUS[p.status]} · {PSOURCE[p.source]}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
