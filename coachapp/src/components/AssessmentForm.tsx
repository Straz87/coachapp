"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

type Item = { id: string; label: string; area: string; metric: string; bilateral: boolean; protocol: string };
type Row = { item_id: string; value: string; side: string };

export default function AssessmentForm({ clientId, catalog }: { clientId: string; catalog: Item[] }) {
  const router = useRouter();
  const today = new Date().toISOString().slice(0, 10);
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState("periodica");
  const [date, setDate] = useState(today);
  const [notes, setNotes] = useState("");
  const [rows, setRows] = useState<Row[]>([{ item_id: catalog[0]?.id ?? "", value: "", side: "" }]);
  const [errors, setErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const def = (id: string) => catalog.find((c) => c.id === id);
  const upd = (i: number, p: Partial<Row>) => setRows((r) => r.map((x, k) => (k === i ? { ...x, ...p } : x)));

  async function submit() {
    setSaving(true);
    setErrors([]);
    try {
      const res = await fetch("/api/trainer/assessments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clientId, kind, assessedOn: date, notes, results: rows.filter((r) => r.value.trim() !== "").map((r) => ({ item_id: r.item_id, value: r.value, side: r.side || undefined })) }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) setErrors(j.details?.length ? j.details : [j.error || "Salvataggio non riuscito"]);
      else {
        setOpen(false);
        setRows([{ item_id: catalog[0]?.id ?? "", value: "", side: "" }]);
        router.refresh();
      }
    } catch {
      setErrors(["Connessione non riuscita: riprova."]);
    }
    setSaving(false);
  }

  if (!open) return <button className="btn-primary text-sm" onClick={() => setOpen(true)}>Nuova valutazione</button>;

  return (
    <div className="card space-y-3" data-testid="assessment-form">
      <h3 className="font-semibold">Nuova valutazione</h3>
      <div className="flex flex-wrap gap-2">
        <select className="input" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Tipo">
          <option value="iniziale">Valutazione iniziale</option>
          <option value="periodica">Test periodico</option>
          <option value="rivalutazione">Rivalutazione</option>
        </select>
        <input className="input" type="date" max={today} value={date} onChange={(e) => setDate(e.target.value)} aria-label="Data" />
      </div>
      {rows.map((r, i) => {
        const d = def(r.item_id);
        return (
          <div key={i} className="space-y-1">
            <div className="flex flex-wrap gap-2 items-center">
              <select className="input" value={r.item_id} onChange={(e) => upd(i, { item_id: e.target.value, side: "" })} aria-label="Test">
                {catalog.map((c) => (
                  <option key={c.id} value={c.id}>{c.label}</option>
                ))}
              </select>
              <input className="input w-28" placeholder={d?.metric === "time_sec" ? "es. 2:05" : "Valore"} inputMode="decimal" value={r.value} onChange={(e) => upd(i, { value: e.target.value })} aria-label="Valore" />
              {d?.bilateral && (
                <select className="input w-20" value={r.side} onChange={(e) => upd(i, { side: e.target.value })} aria-label="Lato">
                  <option value="">Lato</option>
                  <option value="dx">dx</option>
                  <option value="sx">sx</option>
                </select>
              )}
              {rows.length > 1 && <button className="text-xs underline text-gray-500" onClick={() => setRows((p) => p.filter((_, k) => k !== i))}>rimuovi</button>}
            </div>
            {d && <p className="text-xs text-gray-500">{d.protocol}</p>}
          </div>
        );
      })}
      <button className="text-xs underline text-gray-500" onClick={() => setRows((p) => [...p, { item_id: catalog[0]?.id ?? "", value: "", side: "" }])}>+ aggiungi test</button>
      <textarea className="input w-full text-sm" rows={2} maxLength={1000} placeholder="Note (facoltative) — visibili anche all'atleta" value={notes} onChange={(e) => setNotes(e.target.value)} />
      {errors.length > 0 && (
        <ul className="text-xs text-red-600 list-disc pl-4" role="alert">{errors.map((e) => <li key={e}>{e}</li>)}</ul>
      )}
      <div className="flex gap-2">
        <button className="btn-primary text-sm" disabled={saving} onClick={submit}>Salva valutazione</button>
        <button className="btn-secondary text-sm" onClick={() => setOpen(false)}>Annulla</button>
      </div>
    </div>
  );
}
