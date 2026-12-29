"use client";

import { useState } from "react";
import { readSessionFeedback, validateSessionFeedback, type SessionFeedback } from "@/lib/exerciseLog";

const MOODS = [
  { v: 1, label: "Molto male" }, { v: 2, label: "Male" }, { v: 3, label: "Così così" }, { v: 4, label: "Bene" }, { v: 5, label: "Ottimo" },
];

// Feedback sulla seduta per il trainer (umore + nota). Salvato in client_scores: nessuna migrazione.
// In una seduta di gruppo viene salvato solo l'umore: i compagni possono leggere i punteggi del gruppo, quindi il testo libero resta fuori.
export default function SessionFeedbackBox({ scores, isGroup, onSave }: { scores: Record<string, unknown> | null | undefined; isGroup: boolean; onSave: (fb: SessionFeedback | null) => Promise<void> }) {
  const existing = readSessionFeedback(scores);
  const [mood, setMood] = useState<number | null>(existing?.mood ?? null);
  const [text, setText] = useState(existing?.text ?? "");
  const [errors, setErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  async function save() {
    const v = validateSessionFeedback({ mood, text: isGroup ? "" : text });
    if (!v.ok) { setErrors(v.errors); return; }
    setErrors([]); setSaving(true); setSaved(false);
    try { await onSave(v.value); setSaved(true); } catch { setErrors(["Salvataggio non riuscito: riprova."]); }
    setSaving(false);
  }

  return (
    <div className="bg-white rounded-2xl p-4 mt-4 shadow-sm" data-testid="session-feedback">
      <p className="font-semibold mb-1">Come è andata?</p>
      <p className="text-xs text-gray-500 mb-3">Lo vede il tuo trainer.{isGroup ? " In una seduta di gruppo si salva solo come ti senti." : ""}</p>
      <div className="grid grid-cols-5 gap-2 mb-3" role="radiogroup" aria-label="Come ti senti">
        {MOODS.map((m) => (
          <button key={m.v} role="radio" aria-checked={mood === m.v} onClick={() => setMood(mood === m.v ? null : m.v)} title={m.label}
            className={`min-h-[44px] rounded-xl text-sm font-semibold ${mood === m.v ? "bg-gray-900 text-white" : "bg-gray-100 text-gray-700"}`}>{m.v}</button>
        ))}
      </div>
      {!isGroup && <textarea className="input w-full text-base" rows={2} maxLength={500} placeholder="Una nota per il trainer (dolori, sensazioni, dubbi)" value={text} onChange={(e) => setText(e.target.value)} />}
      {errors.length > 0 && <ul className="text-xs text-red-600 list-disc pl-4 mt-1" role="alert">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
      <button className="btn-primary text-sm mt-2 min-h-[44px]" disabled={saving} onClick={save}>{saving ? "Salvo…" : "Invia feedback"}</button>
      {saved && <span className="ml-2 text-xs text-green-700" role="status">Salvato</span>}
    </div>
  );
}
