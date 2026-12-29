"use client";

import { useState } from "react";
import {
  ExKind, ExerciseRow, ExScheme, KIND_LABEL, PARAM_LABEL, SCHEME_LABEL, SCHEMES_BY_KIND,
  duplicateExercise, exerciseSummary, newExercise, paramsFor, parseExerciseText,
} from "@/lib/exerciseModel";

// Editor rapido degli esercizi di un blocco: aggiungi, incolla da testo, duplica, copia/incolla riga,
// riordina e parametri che cambiano in base al tipo (forza, weightlifting, ginnastica, endurance, metcon).
let clipboardRow: ExerciseRow | null = null;

export default function ExerciseListEditor({ rows, defaultKind, onChange }: { rows: ExerciseRow[]; defaultKind: ExKind; onChange: (rows: ExerciseRow[]) => void }) {
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [open, setOpen] = useState<string | null>(rows.length === 1 ? rows[0].id : null);
  const [hasClip, setHasClip] = useState(!!clipboardRow);

  const update = (id: string, patch: Partial<ExerciseRow>) => onChange(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const move = (i: number, d: -1 | 1) => {
    const t = i + d;
    if (t < 0 || t >= rows.length) return;
    const next = [...rows];
    [next[i], next[t]] = [next[t], next[i]];
    onChange(next);
  };

  function add() {
    const r = newExercise(defaultKind);
    onChange([...rows, r]);
    setOpen(r.id);
  }

  return (
    <div className="space-y-2">
      <ul className="space-y-2">
        {rows.map((r, i) => {
          const isOpen = open === r.id;
          const params = paramsFor(r.kind, r.scheme);
          return (
            <li key={r.id} className="rounded-xl border border-gray-200 bg-white">
              <div className="flex items-center gap-2 px-3 py-2">
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-md bg-gray-100 text-[11px] font-bold text-gray-600">{i + 1}</span>
                <input
                  className="min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-1 py-1 text-sm font-bold outline-none focus:border-gray-300"
                  placeholder="Nome esercizio (es. Back Squat)"
                  value={r.name}
                  onChange={(e) => update(r.id, { name: e.target.value })}
                  onFocus={() => setOpen(r.id)}
                />
                <div className="flex shrink-0 items-center gap-0.5 text-gray-500">
                  <button type="button" title="Su" onClick={() => move(i, -1)} className="rounded px-1.5 py-1 hover:bg-gray-100">↑</button>
                  <button type="button" title="Giù" onClick={() => move(i, 1)} className="rounded px-1.5 py-1 hover:bg-gray-100">↓</button>
                  <button type="button" title="Duplica" onClick={() => { const c = duplicateExercise(r); const next = [...rows]; next.splice(i + 1, 0, c); onChange(next); }} className="rounded px-1.5 py-1 hover:bg-gray-100">⧉</button>
                  <button type="button" title="Copia" onClick={() => { clipboardRow = r; setHasClip(true); }} className="rounded px-1.5 py-1 hover:bg-gray-100">⎘</button>
                  <button type="button" title="Elimina" onClick={() => onChange(rows.filter((x) => x.id !== r.id))} className="rounded px-1.5 py-1 text-red-600 hover:bg-red-50">✕</button>
                  <button type="button" onClick={() => setOpen(isOpen ? null : r.id)} className="rounded px-1.5 py-1 hover:bg-gray-100">{isOpen ? "▾" : "▸"}</button>
                </div>
              </div>
              {!isOpen && <p className="px-3 pb-2 text-[11px] text-gray-500">{exerciseSummary(r) || "Tocca per impostare i parametri"}</p>}
              {isOpen && (
                <div className="space-y-2 border-t border-gray-100 px-3 py-3">
                  <div className="grid grid-cols-2 gap-2">
                    <label className="text-[11px] font-semibold text-gray-500">Tipo
                      <select className="input mt-0.5 !py-1.5 text-sm" value={r.kind} onChange={(e) => { const kind = e.target.value as ExKind; update(r.id, { kind, scheme: SCHEMES_BY_KIND[kind].includes(r.scheme) ? r.scheme : SCHEMES_BY_KIND[kind][0] }); }}>
                        {(Object.keys(KIND_LABEL) as ExKind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
                      </select>
                    </label>
                    <label className="text-[11px] font-semibold text-gray-500">Schema
                      <select className="input mt-0.5 !py-1.5 text-sm" value={r.scheme} onChange={(e) => update(r.id, { scheme: e.target.value as ExScheme })}>
                        {SCHEMES_BY_KIND[r.kind].map((s) => <option key={s} value={s}>{SCHEME_LABEL[s]}</option>)}
                      </select>
                    </label>
                  </div>
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                    {params.map((p) => (
                      <label key={p} className={`text-[11px] font-semibold text-gray-500 ${p === "progression" || p === "cluster" || p === "drops" ? "col-span-3 sm:col-span-2" : ""}`}>{PARAM_LABEL[p]}
                        <input className="input mt-0.5 !px-2 !py-1.5 text-sm" value={r[p]} onChange={(e) => update(r.id, { [p]: e.target.value } as Partial<ExerciseRow>)} placeholder={p === "tempo" ? "30X1" : p === "rest" ? "90s" : p === "cluster" ? "2+2+2" : p === "drops" ? "-20% ×2" : p === "progression" ? "+2.5 kg/sett." : ""} />
                      </label>
                    ))}
                  </div>
                  <label className="block text-[11px] font-semibold text-gray-500">Note
                    <input className="input mt-0.5 !py-1.5 text-sm" value={r.notes} onChange={(e) => update(r.id, { notes: e.target.value })} placeholder="es. pausa 2s sul fondo" />
                  </label>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={add} className="btn-secondary !px-3 !py-1.5 text-xs">+ Esercizio</button>
        <button type="button" onClick={() => setPasteOpen((o) => !o)} className="btn-secondary !px-3 !py-1.5 text-xs">Incolla elenco</button>
        {hasClip && <button type="button" onClick={() => clipboardRow && onChange([...rows, duplicateExercise(clipboardRow)])} className="btn-secondary !px-3 !py-1.5 text-xs">Incolla esercizio copiato</button>}
      </div>

      {pasteOpen && (
        <div className="rounded-xl border border-gray-200 bg-gray-50 p-3">
          <textarea rows={5} className="w-full rounded-lg border border-gray-200 p-2 text-sm" value={pasteText} onChange={(e) => setPasteText(e.target.value)} placeholder={"Una riga per esercizio:\nBack Squat 5x5 @80% RPE 8 rec 3'\nStrappo 6x2 @70% rec 90s\nRow 500 m"} />
          <button type="button" className="btn-primary mt-2 !px-3 !py-1.5 text-xs" onClick={() => { const parsed = parseExerciseText(pasteText, defaultKind); if (parsed.length) onChange([...rows, ...parsed]); setPasteText(""); setPasteOpen(false); }}>Aggiungi righe</button>
        </div>
      )}
    </div>
  );
}
