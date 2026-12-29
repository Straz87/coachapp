"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

type Opt = { id: string; label: string };

async function post(body: Record<string, unknown>): Promise<{ ok: boolean; errors: string[]; data: any }> {
  try {
    const res = await fetch("/api/trainer/business", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await res.json().catch(() => ({}));
    if (res.ok) return { ok: true, errors: [], data: j };
    return { ok: false, errors: j.details?.length ? j.details : [j.error || "Operazione non riuscita"], data: j };
  } catch {
    return { ok: false, errors: ["Connessione non riuscita: riprova."], data: null };
  }
}

function useAction() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  async function run(body: Record<string, unknown>, onOk?: (d: any) => void) {
    setBusy(true); setErrors([]); setMsg(null);
    const r = await post(body);
    setBusy(false);
    if (!r.ok) { setErrors(r.errors); return false; }
    onOk?.(r.data);
    router.refresh();
    return true;
  }
  return { busy, errors, msg, setMsg, run };
}

const Errors = ({ list }: { list: string[] }) => (list.length ? <ul className="text-sm text-red-600 list-disc ml-5" role="alert">{list.map((e, i) => <li key={i}>{e}</li>)}</ul> : null);
const todayIso = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Rome" });

export function Unavailable({ what }: { what: string }) {
  return <p className="text-sm text-gray-500" data-testid="form-unavailable">{what} non ancora attivo: serve la migrazione 033 (preparata, in attesa di autorizzazione).</p>;
}

export function PackageForm({ clientId }: { clientId: string }) {
  const a = useAction();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ name: "", service_type: "", lessons_total: "", price: "", purchased_at: todayIso(), expires_at: "" });
  if (!open) return <button className="btn-secondary text-sm" onClick={() => setOpen(true)}>Nuovo pacchetto</button>;
  return (
    <div className="card space-y-2" data-testid="package-form">
      <h4 className="font-semibold">Nuovo pacchetto</h4>
      <div className="grid grid-cols-2 gap-2">
        <input className="input col-span-2" placeholder="Nome (es. 10 lezioni PT)" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} aria-label="Nome" />
        <input className="input" placeholder="Tipo di servizio" value={f.service_type} onChange={(e) => setF({ ...f, service_type: e.target.value })} aria-label="Tipo" />
        <input className="input" inputMode="numeric" placeholder="N. lezioni (vuoto = non definito)" value={f.lessons_total} onChange={(e) => setF({ ...f, lessons_total: e.target.value })} aria-label="Lezioni" />
        <input className="input" inputMode="decimal" placeholder="Prezzo €" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} aria-label="Prezzo" />
        <label className="text-xs text-gray-500">Acquisto<input className="input" type="date" value={f.purchased_at} onChange={(e) => setF({ ...f, purchased_at: e.target.value })} /></label>
        <label className="text-xs text-gray-500">Scadenza<input className="input" type="date" value={f.expires_at} onChange={(e) => setF({ ...f, expires_at: e.target.value })} /></label>
      </div>
      <Errors list={a.errors} />
      <div className="flex gap-2">
        <button className="btn-primary text-sm" disabled={a.busy} onClick={() => a.run({ action: "create_package", client_id: clientId, ...f }, () => setOpen(false))}>{a.busy ? "Salvo…" : "Salva pacchetto"}</button>
        <button className="btn-secondary text-sm" onClick={() => setOpen(false)}>Annulla</button>
      </div>
    </div>
  );
}

export function PaymentForm({ clientId, packages }: { clientId: string; packages: Opt[] }) {
  const a = useAction();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ amount: "", status: "received", method: "cash", paid_at: todayIso(), due_date: "", package_id: "", note: "" });
  if (!open) return <button className="btn-secondary text-sm" onClick={() => setOpen(true)}>Registra pagamento</button>;
  return (
    <div className="card space-y-2" data-testid="payment-form">
      <h4 className="font-semibold">Registra pagamento (a mano)</h4>
      <p className="text-xs text-gray-500">Resta «registrato a mano»: non è un incasso confermato da un processore di pagamento e non viene sommato agli incassi online.</p>
      <div className="grid grid-cols-2 gap-2">
        <input className="input" inputMode="decimal" placeholder="Importo €" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} aria-label="Importo" />
        <select className="input" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })} aria-label="Stato">
          <option value="received">Ricevuto</option><option value="pending">Atteso</option><option value="refunded">Rimborsato</option>
        </select>
        <select className="input" value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })} aria-label="Metodo">
          <option value="cash">Contanti</option><option value="bank_transfer">Bonifico</option><option value="card_pos">POS</option><option value="other">Altro</option>
        </select>
        <select className="input" value={f.package_id} onChange={(e) => setF({ ...f, package_id: e.target.value })} aria-label="Pacchetto">
          <option value="">Nessun pacchetto</option>{packages.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
        </select>
        {f.status === "pending"
          ? <label className="text-xs text-gray-500 col-span-2">Scadenza<input className="input" type="date" value={f.due_date} onChange={(e) => setF({ ...f, due_date: e.target.value })} /></label>
          : <label className="text-xs text-gray-500 col-span-2">Data<input className="input" type="date" max={todayIso()} value={f.paid_at} onChange={(e) => setF({ ...f, paid_at: e.target.value })} /></label>}
        <input className="input col-span-2" placeholder="Nota (facoltativa)" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} aria-label="Nota" />
      </div>
      <Errors list={a.errors} />
      <div className="flex gap-2">
        <button className="btn-primary text-sm" disabled={a.busy} onClick={() => a.run({ action: "record_payment", client_id: clientId, ...f, paid_at: f.status === "pending" ? "" : f.paid_at, due_date: f.status === "pending" ? f.due_date : "" }, () => setOpen(false))}>{a.busy ? "Salvo…" : "Salva pagamento"}</button>
        <button className="btn-secondary text-sm" onClick={() => setOpen(false)}>Annulla</button>
      </div>
    </div>
  );
}

// Lezione erogata fuori agenda o correzione manuale (con nota obbligatoria).
export function LessonControls({ packageId }: { packageId: string }) {
  const a = useAction();
  const [adj, setAdj] = useState(false);
  const [delta, setDelta] = useState("");
  const [note, setNote] = useState("");
  return (
    <div className="flex flex-wrap items-center gap-2 mt-1">
      <button className="btn-secondary text-xs" disabled={a.busy} onClick={() => a.run({ action: "record_lesson", package_id: packageId, kind: "consumed" })}>+ Lezione erogata oggi</button>
      <button className="text-xs text-gray-500 underline" onClick={() => setAdj(!adj)}>Correzione manuale</button>
      {adj && (
        <span className="flex flex-wrap gap-1 items-center">
          <input className="input !w-20 text-xs" inputMode="numeric" placeholder="±n" value={delta} onChange={(e) => setDelta(e.target.value)} aria-label="Correzione" />
          <input className="input text-xs" placeholder="Motivo (obbligatorio)" value={note} onChange={(e) => setNote(e.target.value)} aria-label="Motivo" />
          <button className="btn-primary text-xs" disabled={a.busy} onClick={() => a.run({ action: "record_lesson", package_id: packageId, kind: "adjustment", delta, note }, () => { setAdj(false); setDelta(""); setNote(""); })}>Salva</button>
        </span>
      )}
      <Errors list={a.errors} />
    </div>
  );
}

export function AppointmentForm({ clients, groups, packages }: { clients: Opt[]; groups: Opt[]; packages: (Opt & { clientId: string })[] }) {
  const a = useAction();
  const [f, setF] = useState({ kind: "lesson", target: "client", client_id: "", group_id: "", day: todayIso(), time: "09:00", duration_min: "60", package_id: "", title: "" });
  const [info, setInfo] = useState<string | null>(null);
  const pk = packages.filter((p) => p.clientId === f.client_id);
  return (
    <div className="card space-y-2" data-testid="appointment-form">
      <h3 className="font-semibold">Nuovo appuntamento</h3>
      <div className="grid grid-cols-2 gap-2">
        <select className="input" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })} aria-label="Tipo">
          <option value="lesson">Lezione</option><option value="assessment">Valutazione</option><option value="call">Chiamata</option><option value="group">Gruppo</option><option value="other">Altro</option>
        </select>
        <select className="input" value={f.target} onChange={(e) => setF({ ...f, target: e.target.value })} aria-label="Per">
          <option value="client">Cliente</option><option value="group">Gruppo</option>
        </select>
        {f.target === "client"
          ? <select className="input col-span-2" value={f.client_id} onChange={(e) => setF({ ...f, client_id: e.target.value, package_id: "" })} aria-label="Cliente"><option value="">Scegli cliente…</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select>
          : <select className="input col-span-2" value={f.group_id} onChange={(e) => setF({ ...f, group_id: e.target.value })} aria-label="Gruppo"><option value="">Scegli gruppo…</option>{groups.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select>}
        <input className="input" type="date" value={f.day} onChange={(e) => setF({ ...f, day: e.target.value })} aria-label="Giorno" />
        <input className="input" type="time" value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} aria-label="Ora" />
        <input className="input" inputMode="numeric" value={f.duration_min} onChange={(e) => setF({ ...f, duration_min: e.target.value })} aria-label="Durata (minuti)" placeholder="Durata (min)" />
        <select className="input" value={f.package_id} onChange={(e) => setF({ ...f, package_id: e.target.value })} aria-label="Pacchetto" disabled={f.target !== "client"}>
          <option value="">Nessun pacchetto</option>{pk.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
        </select>
        <input className="input col-span-2" placeholder="Titolo (facoltativo)" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} aria-label="Titolo" />
      </div>
      <p className="text-xs text-gray-500">Orari in fuso Europe/Rome. La lezione viene scalata dal pacchetto solo quando segni l&apos;appuntamento come «Svolto».</p>
      <Errors list={a.errors} />
      {info && <p className="text-sm text-amber-700" role="status">{info}</p>}
      <button className="btn-primary text-sm" disabled={a.busy} onClick={() => a.run({ action: "create_appointment", ...f, client_id: f.target === "client" ? f.client_id : "", group_id: f.target === "group" ? f.group_id : "", package_id: f.target === "client" ? f.package_id : "" }, (d) => setInfo(d?.conflicts ? `Salvato. Attenzione: si sovrappone a ${d.conflicts} altro/i appuntamento/i.` : null))}>{a.busy ? "Salvo…" : "Salva appuntamento"}</button>
    </div>
  );
}

export function AppointmentActions({ id, status }: { id: string; status: string }) {
  const a = useAction();
  if (status !== "scheduled") return null;
  const set = (s: string) => a.run({ action: "set_appointment_status", id, status: s });
  return (
    <span className="inline-flex gap-1">
      <button className="btn-secondary text-xs" disabled={a.busy} onClick={() => set("completed")}>Svolto</button>
      <button className="btn-secondary text-xs" disabled={a.busy} onClick={() => set("no_show")}>Assente</button>
      <button className="btn-secondary text-xs" disabled={a.busy} onClick={() => set("cancelled")}>Annulla</button>
      <Errors list={a.errors} />
    </span>
  );
}
