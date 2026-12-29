"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { generateLocalProposal, type LocalProposal, type ProposedSession } from "@/lib/programAssistant";
import { buildGroupProfile, generateProgram, loadAthleteInputs, loadGroupInputs, mondayOfIso, sessionDateFor, sessionKey, SKIP_LABEL, DIMENSION_LABEL, MAX_ENGINE_WEEKS, type SaveResult, type ApprovableSession, type ApprovalPlan } from "@/lib/engine";
import { htmlToLines } from "@/lib/workoutTypes";
import type { WorkoutDraft } from "@/components/WorkoutEditorPanel";

function nextMonday() {
  const date = new Date();
  const daysUntil = (8 - date.getDay()) % 7 || 7;
  date.setDate(date.getDate() + daysUntil);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

const WEEKDAYS = ["Lunedì", "Martedì", "Mercoledì", "Giovedì", "Venerdì", "Sabato", "Domenica"];
const DIM_CHIP: Record<string, string> = { neurale: "bg-rose-100 text-rose-700", muscolare: "bg-sky-100 text-sky-700", metabolica: "bg-fuchsia-100 text-fuchsia-700" };
const SOURCE_LABEL: Record<string, string> = { declared: "dichiarato", recorded: "registrato", missing: "mancante" };
const SOURCE_CHIP: Record<string, string> = { declared: "bg-amber-100 text-amber-800", recorded: "bg-green-100 text-green-800", missing: "bg-slate-100 text-slate-600" };

export type ApproveArgs = { sessions: ApprovableSession[]; startDate: string; selected: Set<string> };

export default function ProgramAssistantPanel({
  clientId,
  groupId,
  trainerId,
  clientName,
  onClose,
  onChoose,
  onApprove,
  onPlan,
}: {
  clientId?: string;
  groupId?: string;
  trainerId: string;
  clientName: string; // nome dell'atleta o del gruppo
  onClose: () => void;
  onChoose: (date: string, draft: WorkoutDraft) => void;
  onApprove?: (args: ApproveArgs) => Promise<SaveResult>;
  onPlan?: (args: ApproveArgs) => Promise<{ plan: ApprovalPlan; error?: string }>; // controllo in sola lettura prima della conferma
}) {
  const supabase = createClient();
  const isGroup = !!groupId && !clientId;
  const [goal, setGoal] = useState("");
  const [weeks, setWeeks] = useState(4);
  const [sessionsPerWeek, setSessionsPerWeek] = useState(3);
  const [startDate, setStartDate] = useState(nextMonday);
  const [generationMode, setGenerationMode] = useState<"local" | "openai">("local");
  const [proposal, setProposal] = useState<LocalProposal | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const [checking, setChecking] = useState(false);
  const [preview, setPreview] = useState<{ plan: ApprovalPlan; error?: string } | null>(null);
  const [approving, setApproving] = useState(false);
  const [approveResult, setApproveResult] = useState<SaveResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [generationNotice, setGenerationNotice] = useState("");

  function receive(p: LocalProposal) {
    setProposal(p);
    setSelected(new Set(p.sessions.map((s) => sessionKey(s))));
    setConfirming(false);
    setApproveResult(null);
  }

  async function generate() {
    if (!goal.trim()) {
      setError("Scrivi l’obiettivo della nuova programmazione.");
      return;
    }
    setLoading(true);
    setError("");
    setGenerationNotice("");
    setProposal(null);
    setApproveResult(null);
    try {
      const frequency = sessionsPerWeek;

      async function generateLocally(): Promise<LocalProposal> {
        if (isGroup) {
          const members = await loadGroupInputs(supabase, groupId as string, trainerId);
          if (!members.length) throw new Error("Il gruppo non ha partecipanti attivi.");
          const today = new Date().toISOString().slice(0, 10);
          const g = buildGroupProfile(members, today);
          return generateProgram({ goal: goal.trim(), weeks, sessionsPerWeek: frequency, profile: g.profile, todayIso: today, group: { memberNames: g.memberNames, membersWithoutMax: g.membersWithoutMax } });
        }
        const inputs = await loadAthleteInputs(supabase, clientId as string, trainerId);
        return generateLocalProposal({ goal: goal.trim(), weeks, sessionsPerWeek: frequency, profile: inputs.questionnaire, history: inputs.history, maxes: inputs.maxes, assessments: inputs.assessments });
      }

      if (generationMode === "local" || isGroup) {
        receive(await generateLocally());
        return;
      }

      const response = await fetch("/api/trainer/program-assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clientId, goal: goal.trim(), weeks, sessionsPerWeek: frequency }),
      });
      const result = await response.json().catch(() => null) as (LocalProposal & { code?: string; error?: string }) | null;
      if (response.ok && result?.sessions) {
        receive(result);
        return;
      }
      if (result?.code === "ai_not_configured") {
        receive(await generateLocally());
        setGenerationNotice("OpenAI non è ancora configurato: ho creato la proposta con il motore locale. Puoi usarlo normalmente.");
        return;
      }
      setError(result?.error || "Generazione AI non disponibile. Seleziona il motore locale per continuare.");
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : "Non riesco a completare la generazione. Seleziona il motore locale per continuare.");
    } finally {
      setLoading(false);
    }
  }

  function choose(session: ProposedSession) {
    const date = sessionDateFor(startDate, session.weekNumber, session.dayIndex);
    onChoose(date, { title: session.title, blocks: session.blocks, activityType: session.activityType });
  }

  function toggle(key: string) {
    setSelected((prev) => { const next = new Set(prev); if (next.has(key)) next.delete(key); else next.add(key); return next; });
    setConfirming(false);
    setPreview(null);
  }

  // Prima della conferma: controllo in sola lettura, cosi' il trainer vede quante sedute verranno salvate e perche' le altre no.
  async function startApproval() {
    if (!proposal) return;
    setApproveResult(null);
    if (!onPlan) { setConfirming(true); return; }
    setChecking(true);
    try {
      setPreview(await onPlan({ sessions: proposal.sessions as ApprovableSession[], startDate, selected }));
    } catch {
      setPreview({ plan: { toSave: [], skipped: [] }, error: "Non riesco a controllare le sedute già presenti. Non ho salvato nulla." });
    } finally {
      setChecking(false);
      setConfirming(true);
    }
  }

  async function approve() {
    if (!proposal || !onApprove) return;
    setApproving(true);
    try {
      const result = await onApprove({ sessions: proposal.sessions as ApprovableSession[], startDate, selected });
      setApproveResult(result);
    } catch {
      setApproveResult({ saved: 0, plan: { toSave: [], skipped: [] }, error: "Salvataggio non riuscito. Non è stato salvato nulla." });
    } finally {
      setApproving(false);
      setConfirming(false);
      setPreview(null);
    }
  }

  const weekCount = proposal ? Math.max(...proposal.sessions.map((s) => s.weekNumber), 0) : weeks;

  return (
    <div className="fixed inset-0 z-[70] bg-slate-950/45 p-2 sm:p-5" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="program-assistant-title" className="ml-auto flex h-full w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl">
        <header className="flex items-start justify-between gap-4 border-b border-slate-100 px-5 py-4 sm:px-7">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-lime-700">{isGroup ? "Programmazione di gruppo" : "Programmazione individuale"}</p>
            <h2 id="program-assistant-title" className="mt-1 text-xl font-bold text-slate-900">Assistente per {clientName}</h2>
            <p className="mt-1 text-sm text-slate-500">{isGroup ? "Struttura condivisa dal metodo Hybridmethod: carichi e risultati restano individuali." : "Costruisce una bozza con profilo, massimali e storico presenti in Hybridmethod."}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Chiudi assistente" className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-slate-200 text-lg text-slate-500">×</button>
        </header>

        <div className="flex-1 overflow-y-auto p-5 sm:p-7">
          <div className="mb-5 rounded-2xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-950">
            {generationMode === "local" || isGroup ? <><span className="font-bold">Motore Hybridmethod locale.</span> Regole deterministiche del metodo (tre dimensioni, periodizzazione, %1RM sui massimali registrati). Profilo e allenamenti restano nel progetto; non vengono inviati a servizi esterni.</> : <><span className="font-bold">Motore + selezione OpenAI.</span> Il motore costruisce la struttura e i carichi; OpenAI sceglie solo i movimenti dal catalogo e motiva le scelte. Il server invia categorie, esiti numerici anonimi e la bozza: mai nome, contatti, note libere, informazioni sanitarie né i kg dei massimali.</>}
          </div>
          {!isGroup && <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Modalità di generazione">
            <button type="button" aria-pressed={generationMode === "local"} onClick={() => { setGenerationMode("local"); setError(""); setGenerationNotice(""); }} className={`rounded-xl border px-4 py-2 text-sm font-semibold ${generationMode === "local" ? "border-lime-400 bg-lime-100 text-slate-950" : "border-slate-200 text-slate-600"}`}>Motore locale</button>
            <button type="button" aria-pressed={generationMode === "openai"} onClick={() => { setGenerationMode("openai"); setError(""); setGenerationNotice(""); }} className={`rounded-xl border px-4 py-2 text-sm font-semibold ${generationMode === "openai" ? "border-lime-400 bg-lime-100 text-slate-950" : "border-slate-200 text-slate-600"}`}>Motore + OpenAI</button>
          </div>}
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="text-sm font-semibold text-slate-700 sm:col-span-2">Obiettivo della nuova programmazione
              <textarea value={goal} onChange={(event) => setGoal(event.target.value)} maxLength={300} rows={2} placeholder="Es. aumentare la forza mantenendo due sedute di condizionamento" className="input mt-1 w-full resize-y font-normal" />
            </label>
            <label className="text-sm font-semibold text-slate-700">Settimane
              <select value={weeks} onChange={(event) => setWeeks(Number(event.target.value))} className="input mt-1 w-full font-normal">
                {Array.from({ length: MAX_ENGINE_WEEKS }, (_, i) => i + 1).map((value) => <option key={value} value={value}>{value} {value === 1 ? "settimana" : "settimane"}</option>)}
              </select>
            </label>
            <label className="text-sm font-semibold text-slate-700">Sedute a settimana
              <select value={sessionsPerWeek} onChange={(event) => setSessionsPerWeek(Number(event.target.value))} className="input mt-1 w-full font-normal">
                {[1, 2, 3, 4, 5, 6, 7].map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
            </label>
            <label className="text-sm font-semibold text-slate-700 sm:col-span-2">Lunedì della prima settimana
              <input type="date" value={startDate} onChange={(event) => setStartDate(mondayOfIso(event.target.value))} className="input mt-1 w-full font-normal sm:max-w-xs" />
            </label>
          </div>
          <p className="mt-3 text-xs text-slate-500">La proposta non salva né assegna nulla da sola: puoi aprire ogni seduta nell’editor oppure approvare e salvare le sedute selezionate.</p>
          {error && <p role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{error}</p>}
          {generationNotice && <p role="status" className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">{generationNotice}</p>}
          <button type="button" onClick={generate} disabled={loading} className="mt-5 rounded-xl bg-lime-400 px-5 py-3 text-sm font-bold text-slate-950 shadow-sm disabled:cursor-wait disabled:opacity-60">
            {loading ? "Costruisco la proposta…" : proposal ? "Rigenera proposta" : "Genera proposta"}
          </button>

          {proposal && <div className="mt-6 space-y-5">
            <div className="rounded-2xl border border-lime-200 bg-lime-50 p-4">
              <p className="font-bold text-slate-900">Impostazione della bozza</p>
              <p className="mt-1 text-sm leading-6 text-slate-700">{proposal.summary}</p>
              <p className="mt-2 text-xs font-semibold text-slate-600">Generata con {proposal.source === "openai" ? "il motore + OpenAI" : "il motore locale"}{proposal.engineVersion ? ` (metodo v${proposal.engineVersion})` : ""} · da verificare e approvare prima dell’assegnazione.</p>
              <p className="mt-2 text-xs text-slate-500">Sedute completate considerate: {proposal.historyCount} · i dettagli sanitari non sono stati usati; l’eventuale presenza di limitazioni è solo un promemoria per il trainer.</p>
            </div>

            {proposal.profile && <div className="rounded-2xl border border-slate-200 bg-white p-4" data-testid="profilo-motore">
              <p className="text-sm font-bold text-slate-900">Dati usati dal motore</p>
              <div className="mt-2 flex flex-wrap gap-2 text-xs">
                {([
                  ["Livello", proposal.profile.level.status, proposal.profile.level.value as string | null],
                  ["Obiettivo", proposal.profile.goals.status, proposal.profile.goals.value?.join(", ") ?? null],
                  ["Frequenza", proposal.profile.daysPerWeek.status, proposal.profile.daysPerWeek.value ? `${proposal.profile.daysPerWeek.value}/sett.` : null],
                  ["Attrezzatura", proposal.profile.equipment.status, proposal.profile.equipment.value?.join(", ") ?? null],
                ] as [string, string, string | null][]).map(([label, status, value]) => (
                  <span key={label} className={`rounded-full px-2.5 py-1 font-semibold ${SOURCE_CHIP[status]}`}>{label}: {value ?? "—"} · {SOURCE_LABEL[status]}</span>
                ))}
                <span className={`rounded-full px-2.5 py-1 font-semibold ${proposal.profile.maxesRecorded ? SOURCE_CHIP.recorded : SOURCE_CHIP.missing}`}>Massimali: {proposal.profile.maxesRecorded || "—"} · {proposal.profile.maxesRecorded ? "registrati" : "mancanti"}</span>
                <span className={`rounded-full px-2.5 py-1 font-semibold ${proposal.profile.completedSessions ? SOURCE_CHIP.recorded : SOURCE_CHIP.missing}`}>Storico: {proposal.profile.completedSessions || "—"} sedute · {proposal.profile.completedSessions ? "registrato" : "mancante"}</span>
                {proposal.profile.assessments && (
                  <span className={`rounded-full px-2.5 py-1 font-semibold ${proposal.profile.assessments.count ? SOURCE_CHIP.recorded : SOURCE_CHIP.missing}`}>Valutazioni: {proposal.profile.assessments.count || "—"} · {proposal.profile.assessments.count ? `ultima ${proposal.profile.assessments.lastOn}` : "mancanti"}{proposal.profile.assessments.dueRetests ? ` · ${proposal.profile.assessments.dueRetests} da ripetere` : ""}</span>
                )}
              </div>
            </div>}

            {proposal.macro && proposal.macro.mesocycles.length > 0 && <div className="rounded-2xl border border-slate-200 bg-white p-4" data-testid="macrociclo">
              <p className="text-sm font-bold text-slate-900">Periodizzazione</p>
              <ul className="mt-2 space-y-1 text-xs text-slate-600">
                {proposal.macro.mesocycles.map((m) => <li key={m.index}><span className="font-semibold text-slate-800">{m.label}</span> · settimane {m.weeks[0]}{m.weeks.length > 1 ? `–${m.weeks[m.weeks.length - 1]}` : ""}{proposal.macro!.microcycles.some((x) => x.mesocycle === m.index && x.deload) ? " · ultima di scarico" : ""}</li>)}
              </ul>
            </div>}

            {proposal.reviewNotes.length > 0 && <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
              <p className="text-sm font-bold text-amber-950">Da controllare prima di assegnare</p>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-amber-950">{proposal.reviewNotes.map((note, index) => <li key={index}>{note}</li>)}</ul>
            </div>}

            {Array.from({ length: weekCount }, (_, index) => index + 1).map((weekNumber) => (
              <section key={weekNumber} className="space-y-3">
                <h3 className="text-sm font-bold uppercase tracking-wide text-slate-500">Settimana {weekNumber}{proposal.sessions.some((s) => s.weekNumber === weekNumber && s.deload) ? " · scarico" : ""}</h3>
                {proposal.sessions.filter((session) => session.weekNumber === weekNumber).map((session) => {
                  const key = sessionKey(session);
                  return (
                    <article key={key} className={`rounded-2xl border bg-white p-4 shadow-sm ${selected.has(key) ? "border-slate-200" : "border-dashed border-slate-300 opacity-60"}`}>
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="flex items-start gap-3">
                          <input type="checkbox" checked={selected.has(key)} onChange={() => toggle(key)} aria-label={`Includi ${session.title} nell’approvazione`} className="mt-1 h-4 w-4" />
                          <div>
                            <p className="text-xs font-bold uppercase tracking-wide text-violet-700">{WEEKDAYS[session.dayIndex]} · {session.focus}{session.dimension && <span className={`ml-2 rounded-full px-2 py-0.5 text-[10px] ${DIM_CHIP[session.dimension]}`}>{DIMENSION_LABEL[session.dimension]}</span>}</p>
                            <h4 className="mt-1 font-bold text-slate-900">{session.title}</h4>
                            <p className="text-xs text-slate-500">{session.activityType}</p>
                          </div>
                        </div>
                        <button type="button" onClick={() => choose(session)} className="rounded-xl bg-lime-400 px-3 py-2 text-xs font-bold text-slate-950">Apri nell’editor →</button>
                      </div>
                      <div className="mt-3 grid gap-2 sm:grid-cols-2">
                        {session.blocks.map((workoutBlock, index) => <div key={index} className="rounded-xl bg-slate-50 p-3">
                          <p className="text-xs font-bold text-slate-800">{workoutBlock.type}{workoutBlock.rpe ? ` · RPE ${workoutBlock.rpe}` : ""}</p>
                          <ul className="mt-1 space-y-0.5 text-xs leading-5 text-slate-600">{htmlToLines(workoutBlock.description).map((line, lineIndex) => <li key={lineIndex}>{line}</li>)}</ul>
                        </div>)}
                      </div>
                      {session.rationale && session.rationale.length > 0 && <details className="mt-3 text-xs text-slate-600">
                        <summary className="cursor-pointer font-semibold text-slate-700">Perché questa seduta</summary>
                        <ul className="mt-1 list-disc space-y-0.5 pl-5">{session.rationale.map((r, i) => <li key={i}>{r}</li>)}</ul>
                      </details>}
                    </article>
                  );
                })}
              </section>
            ))}
          </div>}
        </div>

        <footer className="border-t border-slate-100 px-5 py-3 sm:px-7">
          {approveResult && <div role="status" className={`mb-3 rounded-xl border px-3 py-2 text-sm ${approveResult.error ? "border-rose-200 bg-rose-50 text-rose-800" : "border-green-200 bg-green-50 text-green-900"}`} data-testid="esito-approvazione">
            {approveResult.error ? approveResult.error : `Salvate ${approveResult.saved} sedute nel calendario.`}
            {approveResult.plan.skipped.filter((s) => s.reason !== "non_selezionata").length > 0 && <ul className="mt-1 list-disc pl-5 text-xs">{approveResult.plan.skipped.filter((s) => s.reason !== "non_selezionata").map((s) => <li key={s.key}>{s.date}: non salvata ({SKIP_LABEL[s.reason]}{s.existingTitle && s.reason !== "gia_salvata" ? ` · «${s.existingTitle}»` : ""})</li>)}</ul>}
          </div>}
          <div className="flex flex-wrap items-center justify-between gap-3">
            {proposal && onApprove ? (
              confirming ? (
                <div className="flex w-full flex-col gap-2" data-testid="anteprima-approvazione">
                  {preview?.error ? <p role="alert" className="text-sm text-rose-800">{preview.error}</p> : preview ? (
                    <>
                      <p className="text-sm text-slate-700">{preview.plan.toSave.length > 0 ? <>Verranno salvate <strong>{preview.plan.toSave.length}</strong> sedute nel calendario. Non sovrascrivo giorni già occupati.</> : <>Nessuna seduta può essere salvata: le date selezionate sono già occupate o non valide.</>}</p>
                      {preview.plan.skipped.filter((x) => x.reason !== "non_selezionata").length > 0 && <ul className="list-disc pl-5 text-xs text-slate-600">{preview.plan.skipped.filter((x) => x.reason !== "non_selezionata").map((x) => <li key={x.key}>{x.date}: non salvata ({SKIP_LABEL[x.reason]}{x.existingTitle && x.reason !== "gia_salvata" ? ` · «${x.existingTitle}»` : ""})</li>)}</ul>}
                    </>
                  ) : <p className="text-sm text-slate-700">Salvare <strong>{selected.size}</strong> sedute nel calendario? Non sovrascrivo giorni già occupati.</p>}
                  <div className="flex flex-wrap gap-2">
                    {(!preview || (!preview.error && preview.plan.toSave.length > 0)) && <button type="button" onClick={approve} disabled={approving} className="rounded-xl bg-lime-400 px-4 py-2 text-sm font-bold text-slate-950 disabled:opacity-60">{approving ? "Salvo…" : "Conferma e salva"}</button>}
                    <button type="button" onClick={() => { setConfirming(false); setPreview(null); }} className="rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700">{preview && preview.plan.toSave.length === 0 ? "Chiudi controllo" : "Annulla"}</button>
                  </div>
                </div>
              ) : (
                <button type="button" disabled={selected.size === 0 || checking} onClick={startApproval} className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-bold text-white disabled:opacity-40">{checking ? "Controllo il calendario…" : `Approva e salva ${selected.size} ${selected.size === 1 ? "seduta" : "sedute"}`}</button>
              )
            ) : <span />}
            <button type="button" onClick={onClose} className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700">Chiudi</button>
          </div>
        </footer>
      </section>
    </div>
  );
}
