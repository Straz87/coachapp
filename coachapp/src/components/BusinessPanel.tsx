import Link from "next/link";
import type { BusinessSnapshot } from "@/lib/businessData";

const eur = (n: number) => n.toLocaleString("it-IT", { style: "currency", currency: "EUR" });

const ALERT_LABEL: Record<string, string> = {
  expiring_soon: "In scadenza",
  low_lessons: "Poche lezioni",
  expired_with_lessons: "Scaduto con lezioni residue",
};
const RENEW_LABEL: Record<string, string> = { no_package: "Nessun pacchetto", exhausted: "Pacchetto esaurito", expired: "Pacchetto scaduto" };

// Server component, sola lettura. Distingue SEMPRE incassi online confermati e pagamenti registrati a mano.
export default function BusinessPanel({ snap }: { snap: BusinessSnapshot }) {
  const name = (id: string) => snap.clients.find((c) => c.id === id)?.name || "Cliente";
  const r = snap.report;
  const inactive = snap.lifecycle.filter((l) => l.state === "inattivo");
  const suspended = snap.lifecycle.filter((l) => l.state === "sospeso");

  return (
    <section className="mt-8" data-testid="business-panel">
      <h2 className="text-lg font-bold mb-1">Pacchetti, lezioni e scadenze</h2>
      <p className="text-gray-500 text-sm mb-4">
        Gestione commerciale integrata. I pagamenti <b>registrati a mano</b> sono dichiarati dal trainer; gli <b>incassi online</b> sono confermati dal processore di pagamento. I due totali restano sempre separati.
      </p>

      {snap.error && <p className="text-sm text-red-600 mb-3">{snap.error}</p>}
      <p className="text-xs text-gray-500 mb-3" data-testid="business-flows-note">
        Per creare pacchetti, registrare pagamenti e lezioni apri la scheda del cliente (sezione «Pacchetti»); gli appuntamenti si gestiscono in <Link href="/trainer/agenda" className="underline">Agenda</Link>.
      </p>

      <div className="card mb-4" data-testid="legacy-manual">
        <div className="text-sm text-gray-500">Pagamenti registrati a mano (storico esistente)</div>
        <div className="text-xl font-bold">{eur(snap.legacyManual.amount)}</div>
        <div className="text-xs text-gray-500">{snap.legacyManual.count} registrazioni · dichiarate, non verificate da un processore</div>
      </div>

      {!snap.available ? (
        <div className="card text-sm" data-testid="business-unavailable">
          <b>Pacchetti, lezioni e registro pagamenti non ancora attivi.</b>
          <p className="text-gray-500 mt-1">
            Servono le nuove tabelle del database (migrazione 033, preparata e in attesa di autorizzazione). Finché non sono applicate, questa sezione non mostra numeri e non salva nulla.
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
            <Kpi label="Lezioni erogate" value={String(snap.lessons?.delivered ?? 0)} />
            <Kpi label="Lezioni residue" value={String(snap.lessons?.remaining ?? 0)} note={snap.lessons && snap.lessons.remainingUnknown > 0 ? `+ ${snap.lessons.remainingUnknown} pacchetti senza totale` : undefined} />
            <Kpi label="Incassi online" value={eur(r?.collectedOnline.amount ?? 0)} note="confermati dal processore · non ancora collegati a Stripe" />
            <Kpi label="Registrati a mano" value={eur(r?.registeredManual.amount ?? 0)} note="dichiarati dal trainer" />
            <Kpi label="Da incassare" value={eur(r?.pending.amount ?? 0)} />
            <Kpi label="Insoluti" value={eur((r?.overdue.amount ?? 0))} note={snap.overdue.length ? `${snap.overdue.length} in ritardo` : undefined} />
            <Kpi label="Rimborsi" value={eur(r?.refunded.amount ?? 0)} />
            <Kpi label="Da rinnovare" value={String(snap.renewals.length)} />
          </div>

          {r && r.missing.length > 0 && (
            <p className="text-xs text-amber-700 mb-3" data-testid="business-missing">
              {r.missing.length} pagamenti esclusi dai totali per dati mancanti (importo o data).
            </p>
          )}

          <div className="grid md:grid-cols-2 gap-4">
            <div className="card">
              <h3 className="font-semibold mb-2">Scadenze imminenti</h3>
              {snap.alerts.length === 0 ? (
                <p className="text-sm text-gray-500">Nessuna scadenza imminente.</p>
              ) : (
                <ul className="text-sm space-y-1">
                  {snap.alerts.map((a) => (
                    <li key={a.packageId + a.kind}>
                      <Link href={`/trainer/clienti/${a.clientId}#pacchetti`} className="underline">{name(a.clientId)}</Link>{" "}
                      — {ALERT_LABEL[a.kind]}
                      {a.daysToExpiry != null && <> ({a.daysToExpiry < 0 ? `scaduto da ${-a.daysToExpiry} gg` : `${a.daysToExpiry} gg`})</>}
                      {a.remaining != null && <> · {a.remaining} lezioni</>}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="card">
              <h3 className="font-semibold mb-2">Rinnovi da proporre</h3>
              {snap.renewals.length === 0 ? (
                <p className="text-sm text-gray-500">Tutti i clienti hanno un pacchetto utilizzabile.</p>
              ) : (
                <ul className="text-sm space-y-1">
                  {snap.renewals.map((x) => (
                    <li key={x.clientId}>
                      <Link href={`/trainer/clienti/${x.clientId}#pacchetti`} className="underline">{name(x.clientId)}</Link> — {RENEW_LABEL[x.reason]}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="card">
              <h3 className="font-semibold mb-2">Ricavi per servizio</h3>
              {!r || r.byService.length === 0 ? (
                <p className="text-sm text-gray-500">Nessun pagamento nel periodo.</p>
              ) : (
                <table className="text-sm w-full">
                  <thead><tr className="text-left text-gray-500"><th>Servizio</th><th className="text-right">Online</th><th className="text-right">A mano</th></tr></thead>
                  <tbody>
                    {r.byService.map((s) => (
                      <tr key={s.service}><td>{s.service}</td><td className="text-right">{eur(s.collectedOnline)}</td><td className="text-right">{eur(s.registeredManual)}</td></tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            <div className="card">
              <h3 className="font-semibold mb-2">Stato clienti</h3>
              <p className="text-sm">
                Inattivi: <b>{inactive.length}</b> · Sospesi: <b>{suspended.length}</b> · Attivi: <b>{snap.lifecycle.length - inactive.length - suspended.length}</b>
              </p>
              {inactive.length > 0 && (
                <ul className="text-xs text-gray-600 mt-2 space-y-1">
                  {inactive.slice(0, 8).map((l) => (
                    <li key={l.clientId}><Link href={`/trainer/clienti/${l.clientId}`} className="underline">{name(l.clientId)}</Link> — {l.reason}</li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  );
}

function Kpi({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="card">
      <div className="text-xs text-gray-500">{label}</div>
      <div className="text-lg font-bold">{value}</div>
      {note && <div className="text-[11px] text-gray-500">{note}</div>}
    </div>
  );
}
