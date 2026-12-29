"use client";

import { useState } from "react";
import type { ExerciseRow } from "@/lib/exerciseModel";
import type { MaxEntry } from "@/lib/loadCalc";
import {
  compareExercise,
  isBodyweightRow,
  readExerciseLog,
  validateExerciseLog,
  type BlockRef,
  type ExerciseLog,
} from "@/lib/exerciseLog";

type SetDraft = { reps: string; load: string; time: string; distance: string; calories: string; done: boolean };
const emptySet = (): SetDraft => ({ reps: "", load: "", time: "", distance: "", calories: "", done: false });
const RPE_OPTIONS = Array.from({ length: 19 }, (_, i) => 1 + i * 0.5);

function plannedLine(r: ExerciseRow): string {
  const parts: string[] = [];
  if (r.sets || r.reps) parts.push([r.sets, r.reps].filter(Boolean).join(" x "));
  if (r.pct) parts.push(`@${r.pct}%`);
  if (r.load) parts.push(`${r.load} kg`);
  if (r.time) parts.push(r.time);
  if (r.distance) parts.push(r.distance);
  if (r.calories) parts.push(`${r.calories} cal`);
  if (r.rpe) parts.push(`RPE ${r.rpe}`);
  if (r.rest) parts.push(`rec ${r.rest}`);
  return parts.join(" · ");
}

function draftFromLog(log: ExerciseLog | null, plannedSets: number): SetDraft[] {
  if (log && log.sets.length) {
    return log.sets.map((s) => ({
      reps: s.reps == null ? "" : String(s.reps),
      load: s.load_kg == null ? "" : String(s.load_kg),
      time: s.time_sec == null ? "" : `${s.time_sec}s`,
      distance: s.distance_m == null ? "" : String(s.distance_m),
      calories: s.calories == null ? "" : String(s.calories),
      done: s.done,
    }));
  }
  return Array.from({ length: Math.min(Math.max(plannedSets, 1), 20) }, emptySet);
}

function Card({
  row,
  blockIndex,
  scores,
  maxes,
  onSave,
  hideNote,
}: {
  row: ExerciseRow;
  blockIndex: BlockRef;
  scores: Record<string, unknown> | null | undefined;
  maxes: MaxEntry[];
  onSave: (exerciseId: string, log: ExerciseLog | null) => Promise<void>;
  hideNote?: boolean;
}) {
  const existing = readExerciseLog(scores, blockIndex, row.id);
  const plannedSets = Number(row.sets) || 3;
  const [open, setOpen] = useState(false);
  const [sets, setSets] = useState<SetDraft[]>(() => draftFromLog(existing, plannedSets));
  const [rpe, setRpe] = useState<string>(existing?.rpe != null ? String(existing.rpe) : "");
  const [bodyweight, setBodyweight] = useState<boolean>(existing?.bodyweight ?? isBodyweightRow(row));
  const [skipped, setSkipped] = useState<boolean>(existing?.skipped ?? false);
  const [note, setNote] = useState<string>(existing?.note ?? "");
  const [errors, setErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const timeBased = !!row.time || ["endurance", "ginnastica", "metcon"].includes(row.kind);
  const showReps = row.kind !== "endurance" || !!row.reps;
  const cmp = compareExercise(row, existing, maxes);

  function upd(i: number, patch: Partial<SetDraft>) {
    setSets((prev) => prev.map((s, k) => (k === i ? { ...s, ...patch } : s)));
  }

  async function save() {
    const v = validateExerciseLog({
      sets: sets.map((s) => ({ reps: s.reps, load_kg: s.load, time: s.time, distance_m: s.distance, calories: s.calories, done: s.done })),
      rpe,
      bodyweight,
      skipped,
      note,
    });
    if (!v.ok) {
      setErrors(v.errors);
      return;
    }
    setErrors([]);
    setSaving(true);
    try {
      await onSave(row.id, v.value);
      setOpen(false);
    } catch {
      setErrors(["Salvataggio non riuscito: riprova."]);
    }
    setSaving(false);
  }

  const statusLabel =
    cmp.status === "done" ? "Registrato" : cmp.status === "partial" ? "Parziale" : cmp.status === "skipped" ? "Saltato" : "Da registrare";

  return (
    <div className="rounded-xl border border-gray-200 p-3" data-testid={`exlog-${row.id}`}>
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="w-full text-left flex items-start justify-between gap-2 min-h-[44px]">
        <span>
          <span className="block text-sm font-semibold">{row.name}</span>
          <span className="block text-xs text-gray-500">Programmato: {plannedLine(row) || "—"}</span>
        </span>
        <span className={`text-xs px-2 py-1 rounded-full ${cmp.status === "not_logged" ? "bg-gray-100 text-gray-600" : "bg-green-100 text-green-800"}`}>{statusLabel}</span>
      </button>

      {!open && existing && !existing.skipped && (
        <p className="text-xs text-gray-600 mt-1" data-testid={`exlog-summary-${row.id}`}>
          Svolto: {cmp.doneSets} serie
          {cmp.topLoadKg != null && <> · max {cmp.topLoadKg} kg</>}
          {cmp.bodyweight && cmp.bodyweightReps > 0 && <> · {cmp.bodyweightReps} rip. totali</>}
          {cmp.volumeKg != null && <> · volume {cmp.volumeKg} kg</>}
          {cmp.totalTimeSec != null && <> · tempo {cmp.totalTimeSec}s</>}
          {cmp.rpe != null && <> · RPE {cmp.rpe}</>}
          {cmp.rpeDelta != null && cmp.rpeDelta !== 0 && <> ({cmp.rpeDelta > 0 ? "+" : ""}{cmp.rpeDelta} vs programmato)</>}
        </p>
      )}

      {open && (
        <div className="mt-3 space-y-3">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={skipped} onChange={(e) => setSkipped(e.target.checked)} /> Non l&apos;ho eseguito
          </label>
          {!skipped && (
            <>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={bodyweight} onChange={(e) => setBodyweight(e.target.checked)} /> A corpo libero
                {bodyweight && <span className="text-xs text-gray-500">(carico facoltativo = zavorra)</span>}
              </label>
              <div className="space-y-2">
                {sets.map((s, i) => (
                  <div key={i} className={`rounded-lg border p-2 ${s.done ? "border-green-300 bg-green-50" : "border-gray-200"}`} data-testid={`exlog-set-${i}`}>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-semibold text-gray-600">Serie {i + 1}</span>
                      <span className="flex items-center gap-3">
                        {i > 0 && (
                          <button type="button" className="text-xs underline text-gray-500 min-h-[44px] px-1" onClick={() => upd(i, { reps: sets[i - 1].reps, load: sets[i - 1].load, time: sets[i - 1].time, distance: sets[i - 1].distance, calories: sets[i - 1].calories })}>
                            Come la precedente
                          </button>
                        )}
                        <label className="text-sm flex items-center gap-2 min-h-[44px]">
                          <input type="checkbox" className="h-5 w-5" checked={s.done} onChange={(e) => upd(i, { done: e.target.checked })} /> fatta
                        </label>
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {showReps && (
                        <input className="input w-full text-base min-h-[44px]" inputMode="numeric" placeholder="Rip." aria-label={`Ripetizioni serie ${i + 1}`} value={s.reps} onChange={(e) => upd(i, { reps: e.target.value })} />
                      )}
                      <input className="input w-full text-base min-h-[44px]" inputMode="decimal" placeholder={bodyweight ? "Zavorra kg" : "Kg"} aria-label={`Carico serie ${i + 1}`} value={s.load} onChange={(e) => upd(i, { load: e.target.value })} />
                      {timeBased && (
                        <input className="input w-full text-base min-h-[44px]" placeholder="Tempo (1:30)" aria-label={`Tempo serie ${i + 1}`} value={s.time} onChange={(e) => upd(i, { time: e.target.value })} />
                      )}
                      {(row.distance || row.kind === "endurance") && (
                        <input className="input w-full text-base min-h-[44px]" inputMode="numeric" placeholder="Metri" aria-label={`Distanza serie ${i + 1}`} value={s.distance} onChange={(e) => upd(i, { distance: e.target.value })} />
                      )}
                      {(row.calories || row.kind === "endurance") && (
                        <input className="input w-full text-base min-h-[44px]" inputMode="numeric" placeholder="Cal" aria-label={`Calorie serie ${i + 1}`} value={s.calories} onChange={(e) => upd(i, { calories: e.target.value })} />
                      )}
                    </div>
                  </div>
                ))}
                {sets.length < 20 && (
                  <button className="text-sm underline text-gray-500 min-h-[44px]" onClick={() => setSets((p) => [...p, emptySet()])}>
                    + serie
                  </button>
                )}
              </div>
              <label className="flex items-center gap-2 text-sm">
                RPE
                <select className="input w-24 text-base min-h-[44px]" value={rpe} onChange={(e) => setRpe(e.target.value)} aria-label="RPE">
                  <option value="">—</option>
                  {RPE_OPTIONS.map((n) => (
                    <option key={n} value={String(n)}>
                      {String(n).replace(".", ",")}
                    </option>
                  ))}
                </select>
                <span className="text-xs text-gray-500">1 = molto facile · 10 = massimale</span>
              </label>
            </>
          )}
          {hideNote ? (
            <p className="text-xs text-gray-500">Nelle sedute di gruppo la nota per esercizio non viene salvata: usa «Come è andata?» a fine seduta.</p>
          ) : (
            <textarea className="input w-full text-base" rows={2} maxLength={500} placeholder="Nota su questo esercizio (facoltativa)" value={note} onChange={(e) => setNote(e.target.value)} />
          )}
          {errors.length > 0 && (
            <ul className="text-xs text-red-600 list-disc pl-4" role="alert">
              {errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          )}
          <div className="flex gap-2">
            <button className="btn-primary text-sm min-h-[44px]" disabled={saving} onClick={save}>
              Salva esercizio
            </button>
            {existing && (
              <button
                className="btn-secondary text-sm"
                disabled={saving}
                onClick={async () => {
                  setSaving(true);
                  try {
                    await onSave(row.id, null);
                    setSets(draftFromLog(null, plannedSets));
                    setRpe("");
                    setSkipped(false);
                    setNote("");
                    setOpen(false);
                  } catch {
                    setErrors(["Non sono riuscito a cancellare: riprova."]);
                  }
                  setSaving(false);
                }}
              >
                Cancella registrazione
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// Registrazione per esercizio dentro un blocco della vista atleta. I dati restano in client_scores (nessuna migrazione).
export default function ExerciseLogPanel({
  exercises,
  blockIndex,
  scores,
  maxes,
  onSave,
  hideNote = false,
}: {
  exercises: ExerciseRow[];
  blockIndex: BlockRef;
  scores: Record<string, unknown> | null | undefined;
  maxes: MaxEntry[];
  onSave: (exerciseId: string, log: ExerciseLog | null) => Promise<void>;
  hideNote?: boolean;
}) {
  const rows = exercises.filter((r) => r.name.trim());
  if (rows.length === 0) return null;
  return (
    <div className="pt-2 space-y-2" data-testid="exercise-log-panel">
      <p className="text-xs uppercase tracking-wide text-gray-400">Registra cosa hai fatto</p>
      {rows.map((r) => (
        <Card key={r.id} row={r} blockIndex={blockIndex} scores={scores} maxes={maxes} onSave={onSave} hideNote={hideNote} />
      ))}
    </div>
  );
}
