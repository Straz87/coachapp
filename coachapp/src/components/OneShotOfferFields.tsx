"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

// Blocco "Pagamento unico" nelle impostazioni di un gruppo o programma:
// chi si iscrive dal link sceglie tra abbonamento mensile e pagamento unico.
export default function OneShotOfferFields({ kind, id }: { kind: "gruppo" | "programma"; id: string }) {
  const supabase = createClient();
  const [on, setOn] = useState(false);
  const [total, setTotal] = useState("");
  const [months, setMonths] = useState("3");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    supabase
      .from(kind === "gruppo" ? "workout_groups" : "programs")
      .select("one_shot_total, one_shot_months")
      .eq("id", id)
      .maybeSingle()
      .then(({ data }) => {
        if (!alive || !data) return;
        const d = data as any;
        if (d.one_shot_total && d.one_shot_months) {
          setOn(true);
          setTotal(String(d.one_shot_total));
          setMonths(String(d.one_shot_months));
        }
      });
    return () => {
      alive = false;
    };
  }, [id, kind]);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/trainer/offerta-unica", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, id, total: on ? Number(total) : 0, months: on ? Number(months) : 0 }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setError(data.error || "Errore nel salvataggio");
      else {
        setSaved(true);
        setTimeout(() => setSaved(false), 2500);
      }
    } catch {
      setError("Errore di rete, riprova");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rounded-lg bg-gray-50 p-3 space-y-2">
      <label className="flex items-center gap-2 text-sm cursor-pointer">
        <input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} />
        <span>
          <b>Offri anche il pagamento unico</b>
          <span className="block text-xs text-gray-500">Chi si iscrive sceglie tra abbonamento mensile e un'unica soluzione.</span>
        </span>
      </label>
      {on && (
        <div className="flex items-center gap-2 flex-wrap">
          <input type="number" min={1} className="input w-24 text-sm" placeholder="Totale €" value={total} onChange={(e) => setTotal(e.target.value)} />
          <span className="text-sm text-gray-600">per</span>
          <input type="number" min={1} className="input w-20 text-sm" value={months} onChange={(e) => setMonths(e.target.value)} />
          <span className="text-sm text-gray-600">mesi</span>
          {Number(total) > 0 && Number(months) > 0 && (
            <span className="text-xs text-gray-500">= {(Number(total) / Number(months)).toFixed(2)} €/mese</span>
          )}
        </div>
      )}
      {error && <p className="text-xs text-red-600">{error}</p>}
      <div className="flex items-center gap-3">
        <button type="button" onClick={save} disabled={saving} className="btn-secondary text-sm">
          {saving ? "Salvataggio…" : "Salva offerta"}
        </button>
        {saved && <span className="text-green-600 text-sm">Salvato ✓</span>}
      </div>
    </div>
  );
}
