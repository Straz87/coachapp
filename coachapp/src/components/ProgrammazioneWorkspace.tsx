"use client";

import { useEffect, useMemo, useState } from "react";
import {
  crossfitOpenMonth1,
  type ProgramSection,
  type ProgramSession,
} from "@/lib/crossfitOpenMonth1";
import { createClient } from "@/lib/supabase/client";
import SessionPanelBody from "@/components/SessionPanelBody";
import { sectionsToBlocks } from "@/lib/sectionBlocks";
import { DOMAINS, DOMAIN_ORDER, buildDomain, domainCodes, domainOfSession, domainLabelOfSession } from "@/lib/domains";

const weekdayNames = ["LUN", "MAR", "MER", "GIO", "VEN", "SAB", "DOM"];

function dateKey(date: Date) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

function domainStyle(domain: string) {
  return DOMAINS[domainOfSession(domain)].light;
}

function domainIcon(domain: string) {
  const codes = domainCodes(domain);
  return codes.length > 1 ? "✦" : codes[0] || "•";
}

function getWeekDays(week: number) {
  const start = Date.UTC(2026, 11, 28 + (week - 1) * 7);
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(start + index * 24 * 60 * 60 * 1000);
    return { key: dateKey(date), day: weekdayNames[index], number: date.getUTCDate() };
  });
}

type ProgrammazioneWorkspaceProps = {
  trainerId: string;
  initialCycle?: {
    id: string;
    title: string;
    subtitle: string;
    startDate: string;
    weekCount: number;
    goals: { label: string; done: boolean }[];
    notes: string;
  };
  initialSessions?: ProgramSession[];
};

export default function ProgrammazioneWorkspace({ trainerId, initialCycle, initialSessions }: ProgrammazioneWorkspaceProps) {
  const supabase = createClient();
  const [week, setWeek] = useState(1);
  const [sessions, setSessions] = useState<ProgramSession[]>(initialSessions || crossfitOpenMonth1.sessions);
  const [cycleId, setCycleId] = useState<string | null>(initialCycle?.id || null);
  const [cycleTitle, setCycleTitle] = useState(initialCycle?.title || crossfitOpenMonth1.title);
  const [cycleSubtitle, setCycleSubtitle] = useState(initialCycle?.subtitle || crossfitOpenMonth1.subtitle);
  const [cycleGoals, setCycleGoals] = useState<{ label: string; done: boolean }[]>(initialCycle?.goals || crossfitOpenMonth1.goals);
  const [editingGoals, setEditingGoals] = useState(false);

  // Obiettivi del ciclo: spunta, modifica, aggiungi, elimina. Salvati in training_cycles.goals.
  async function persistGoals(next: { label: string; done: boolean }[]) {
    setCycleGoals(next);
    if (!cycleId) {
      setNotice("Obiettivi aggiornati nell’anteprima: salva il ciclo per conservarli.");
      return;
    }
    const clean = next.filter((g) => g.label.trim());
    const { error } = await supabase.from("training_cycles").update({ goals: clean, updated_at: new Date().toISOString() }).eq("id", cycleId).eq("trainer_id", trainerId);
    setNotice(error ? `Obiettivi non salvati: ${error.message}` : "Obiettivi salvati.");
  }
  const [savedSessionIds, setSavedSessionIds] = useState<Set<string>>(() => new Set(initialSessions?.map((session) => session.id) || []));
  const [selectedId, setSelectedId] = useState(initialSessions?.[0]?.id || crossfitOpenMonth1.sessions[0].id);
  const [mainTab, setMainTab] = useState("Calendario");
  const [panelTab, setPanelTab] = useState("Allenamento");
  const [editing, setEditing] = useState(false);
  const [draftTitle, setDraftTitle] = useState("");
  const [draftCodes, setDraftCodes] = useState<string[]>([]);
  const [draftSections, setDraftSections] = useState<ProgramSection[]>([]);
  const [note, setNote] = useState(initialCycle?.notes || "");
  const [sessionNote, setSessionNote] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const [editingProgram, setEditingProgram] = useState(false);

  const days = useMemo(() => getWeekDays(week), [week]);
  const visibleSessions = useMemo(() => sessions.filter((session) => session.week === week), [sessions, week]);
  const selected = selectedId ? (sessions.find((session) => session.id === selectedId) || visibleSessions[0]) : undefined;

  useEffect(() => {
    setSessionNote(selected?.notes || "");
  }, [selectedId, selected?.notes]);

  function changeWeek(nextWeek: number) {
    const safeWeek = Math.min(4, Math.max(1, nextWeek));
    setWeek(safeWeek);
    const nextSession = sessions.find((session) => session.week === safeWeek);
    if (nextSession) setSelectedId(nextSession.id);
    setEditing(false);
  }

  function startEditing(session: ProgramSession) {
    setSelectedId(session.id);
    setPanelTab("Allenamento");
    setDraftTitle(session.title);
    setDraftCodes(domainCodes(session.domain));
    setDraftSections(session.sections.map((section) => ({ ...section, lines: [...section.lines] })));
    setEditing(true);
    setNotice("");
  }

  async function saveSession() {
    if (!selected) return;
    const updated = { ...selected, title: draftTitle.trim() || selected.title, domain: draftCodes.length ? buildDomain(draftCodes) : selected.domain, sections: draftSections };
    setSaving(true);
    if (cycleId) {
      const alreadySaved = savedSessionIds.has(selected.id);
      const result = alreadySaved
        ? await supabase.from("training_sessions").update({ title: updated.title, domain: updated.domain, sections: updated.sections, notes: updated.notes || "", updated_at: new Date().toISOString() }).eq("id", selected.id).eq("cycle_id", cycleId).eq("trainer_id", trainerId)
        : await supabase.from("training_sessions").insert({ cycle_id: cycleId, trainer_id: trainerId, session_date: updated.date, week_number: updated.week, domain: updated.domain, title: updated.title, duration: updated.duration, notes: updated.notes || "", sections: updated.sections }).select("id").single();
      if (result.error) {
        setSaving(false);
        setNotice(`Salvataggio non riuscito: ${result.error.message}`);
        return;
      }
      if (!alreadySaved && result.data?.id) {
        updated.id = result.data.id;
        setSelectedId(result.data.id);
        setSavedSessionIds((current) => new Set(current).add(result.data.id));
      }
      setNotice("Sessione salvata.");
    } else {
      setNotice("Modifica aggiornata nell’anteprima. Salva il ciclo per conservarla nel database.");
    }
    setSessions((current) => current.map((session) => session.id === selected.id ? updated : session));
    setEditing(false);
    setSaving(false);
  }

  async function saveCycle() {
    if (cycleId) return;
    setSaving(true);
    setNotice("");
    const { data: cycle, error: cycleError } = await supabase
      .from("training_cycles")
      .insert({ trainer_id: trainerId, name: cycleTitle, subtitle: cycleSubtitle, start_date: crossfitOpenMonth1.startDate, week_count: 4, goals: cycleGoals, notes: note })
      .select("id")
      .single();
    if (cycleError || !cycle) {
      setSaving(false);
      setNotice(`Non ho potuto salvare il ciclo. ${cycleError?.message || "Riprova."}`);
      return;
    }
    const { data: saved, error: sessionsError } = await supabase
      .from("training_sessions")
      .insert(sessions.map((session) => ({ cycle_id: cycle.id, trainer_id: trainerId, session_date: session.date, week_number: session.week, domain: session.domain, title: session.title, duration: session.duration, notes: session.notes || "", sections: session.sections })))
      .select("id, session_date, week_number, domain, title, duration, notes, sections")
      .order("session_date", { ascending: true });
    if (sessionsError || !saved) {
      await supabase.from("training_cycles").delete().eq("id", cycle.id).eq("trainer_id", trainerId);
      setSaving(false);
      setNotice(`Ciclo non salvato: ${sessionsError?.message || "errore sulle sessioni"}. Non è rimasto nessun dato parziale.`);
      return;
    }
    const mapped = saved.map((row: any) => ({ id: row.id, date: row.session_date, week: row.week_number, domain: row.domain, title: row.title, duration: row.duration, notes: row.notes || "", sections: Array.isArray(row.sections) ? row.sections : [] })) as ProgramSession[];
    setCycleId(cycle.id);
    setSessions(mapped);
    setSavedSessionIds(new Set(mapped.map((session) => session.id)));
    setSelectedId(mapped.find((session) => session.date === selected?.date)?.id || mapped[0].id);
    setSaving(false);
    setNotice("Planning salvato in Hybridmethod. Da ora le modifiche alle sessioni vengono conservate.");
  }

  async function saveNotes() {
    if (!cycleId) {
      setNotice("Salva prima il ciclo per conservare le note.");
      return;
    }
    setSaving(true);
    const { error } = await supabase.from("training_cycles").update({ notes: note, updated_at: new Date().toISOString() }).eq("id", cycleId).eq("trainer_id", trainerId);
    setSaving(false);
    setNotice(error ? `Note non salvate: ${error.message}` : "Note salvate.");
  }

  async function saveSessionNotes() {
    if (!selected) return;
    const updated = { ...selected, notes: sessionNote };
    if (!cycleId || !savedSessionIds.has(selected.id)) {
      setSessions((current) => current.map((session) => session.id === selected.id ? updated : session));
      setNotice("Nota aggiornata nell’anteprima. Salva il ciclo o la sessione per conservarla.");
      return;
    }
    setSaving(true);
    const { error } = await supabase.from("training_sessions")
      .update({ notes: sessionNote, updated_at: new Date().toISOString() })
      .eq("id", selected.id).eq("cycle_id", cycleId).eq("trainer_id", trainerId);
    setSaving(false);
    if (error) {
      setNotice(`Nota non salvata: ${error.message}`);
      return;
    }
    setSessions((current) => current.map((session) => session.id === selected.id ? updated : session));
    setNotice("Nota della sessione salvata.");
  }

  async function saveProgramDetails() {
    setSaving(true);
    if (cycleId) {
      const { error } = await supabase.from("training_cycles").update({ name: cycleTitle, subtitle: cycleSubtitle, updated_at: new Date().toISOString() }).eq("id", cycleId).eq("trainer_id", trainerId);
      if (error) {
        setSaving(false);
        setNotice(`Programma non salvato: ${error.message}`);
        return;
      }
    }
    setEditingProgram(false);
    setSaving(false);
    setNotice(cycleId ? "Dettagli del programma salvati." : "Dettagli aggiornati nell’anteprima. Salva il ciclo per conservarli.");
  }

  function addSession(dayDate: string) {
    const weekSessionCount = visibleSessions.length;
    if (weekSessionCount >= 7) {
      setNotice("Questa settimana ha già sette sessioni.");
      return;
    }
    const created: ProgramSession = {
      id: `draft-${Date.now()}`,
      date: dayDate,
      week,
      domain: "W · Single",
      title: "Nuova sessione",
      duration: "60 min",
      sections: [{ title: "Warm-up", duration: "8 min", lines: ["Aggiungi gli esercizi"] }],
    };
    setSessions((current) => [...current, created]);
    setSelectedId(created.id);
    startEditing(created);
  }

  function updateSection(index: number, patch: Partial<ProgramSection>) {
    setDraftSections((current) => current.map((section, sectionIndex) =>
      sectionIndex === index ? { ...section, ...patch } : section));
  }

  function addSection() {
    setDraftSections((current) => [...current, { title: "Nuova sezione", duration: "10 min", lines: [""] }]);
  }

  const mainTabs = ["Calendario", "Panoramica", "Progressione", "Note"];

  return (
    <div className="space-y-4 pb-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <span className="mt-1 flex h-11 w-11 items-center justify-center rounded-2xl bg-lime-100 text-2xl font-black text-lime-600">▱</span>
          <div>
            <h1 className="text-3xl font-bold tracking-tight">Programmazione</h1>
            <p className="text-sm text-gray-500">Crea, gestisci e pianifica i tuoi cicli di allenamento.</p>
          </div>
        </div>
        <div className="flex items-center gap-2 text-gray-600">
          <button type="button" className="btn-secondary !rounded-xl !px-3 !py-2" aria-label="Cerca">⌕</button>
          <button type="button" className="btn-secondary !rounded-xl !px-3 !py-2" aria-label="Notifiche">♧</button>
        </div>
      </header>

      <div className="grid items-start gap-4 2xl:grid-cols-[minmax(0,1fr)_340px]">
        <main className="min-w-0 space-y-3">
          <section className="card !p-3 sm:!p-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 pb-3">
              <div className="flex min-w-0 items-center gap-3">
                <button type="button" className="hidden rounded-xl px-2 py-1 text-xl hover:bg-gray-100 sm:block" aria-label="Torna ai programmi">←</button>
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-violet-200 bg-violet-50 text-2xl font-bold text-violet-600">✣</span>
                <div className="min-w-0">
                  {editingProgram ? <div className="space-y-1.5"><input aria-label="Nome del programma" className="input !py-1.5 text-sm font-bold" value={cycleTitle} onChange={(event) => setCycleTitle(event.target.value)} /><input aria-label="Descrizione del programma" className="input !py-1.5 text-xs" value={cycleSubtitle} onChange={(event) => setCycleSubtitle(event.target.value)} /></div> : <><h2 className="truncate text-lg font-bold sm:text-xl">{cycleTitle}</h2><p className="text-xs text-gray-500 sm:text-sm">{cycleSubtitle} · 4 settimane · 3 sessioni a settimana</p></>}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => setNotice("Altre azioni del programma saranno collegate nella fase successiva.")} className="btn-secondary !rounded-xl !px-3 !py-2" aria-label="Altre azioni">•••</button>
                <button type="button" onClick={() => setNotice("La condivisione del programma sarà collegata nella fase di integrazione.")} className="btn-secondary !rounded-xl !px-3 !py-2 text-sm">↗ <span className="hidden sm:inline">Condividi</span></button>
                {!cycleId && <button type="button" disabled={saving} onClick={saveCycle} className="btn-primary !rounded-xl !px-3 !py-2 text-sm">{saving ? "Salvataggio…" : "Salva ciclo"}</button>}
                {editingProgram ? <><button type="button" disabled={saving} onClick={saveProgramDetails} className="btn-primary !rounded-xl !px-3 !py-2 text-sm">{saving ? "Salvataggio…" : "Salva dettagli"}</button><button type="button" onClick={() => setEditingProgram(false)} className="btn-secondary !rounded-xl !px-3 !py-2 text-sm">Annulla</button></> : <button type="button" onClick={() => setEditingProgram(true)} className="btn-primary !rounded-xl !px-3 !py-2 text-sm">✎ Modifica programma</button>}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 py-3">
              <nav aria-label="Vista programma" className="flex max-w-full gap-1 overflow-x-auto rounded-2xl border border-gray-200 bg-gray-50 p-1">
                {mainTabs.map((tab) => (
                  <button type="button" key={tab} onClick={() => { setMainTab(tab); setEditing(false); }}
                    className={`shrink-0 rounded-xl px-3 py-2 text-xs font-semibold sm:px-4 sm:text-sm ${mainTab === tab ? "bg-brand text-brand-dark shadow-sm" : "text-gray-600 hover:bg-white"}`}>
                    {tab === "Calendario" ? "▦ " : tab === "Panoramica" ? "▥ " : tab === "Progressione" ? "↗ " : "▤ "}{tab}
                  </button>
                ))}
              </nav>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => changeWeek(week - 1)} disabled={week === 1} className="btn-secondary !rounded-xl !px-3 !py-2 disabled:opacity-40" aria-label="Settimana precedente">←</button>
                <div className="min-w-36 text-center">
                  <p className="text-sm font-bold">Settimana {week} di 4</p>
                  <p className="text-xs text-gray-500">{crossfitOpenMonth1.weekLabels[week - 1]}</p>
                </div>
                <button type="button" onClick={() => changeWeek(week + 1)} disabled={week === 4} className="btn-secondary !rounded-xl !px-3 !py-2 disabled:opacity-40" aria-label="Settimana successiva">→</button>
              </div>
            </div>

            {mainTab === "Calendario" ? (
              <div className="overflow-x-auto pb-1">
                <div className="grid min-w-[790px] grid-cols-7 gap-1.5 sm:gap-2">
                  {days.map((day) => {
                    const session = visibleSessions.find((item) => item.date === day.key);
                    return (
                      <div key={day.key} className={`min-h-[236px] rounded-2xl border p-1.5 sm:p-2 ${session?.id === selectedId ? "border-lime-400 bg-lime-50/40 ring-1 ring-lime-300" : "border-gray-200 bg-gray-50/60"}`}>
                        <div className="mb-2 rounded-xl border border-gray-100 bg-white px-1 py-2 text-center">
                          <p className="text-[10px] font-bold text-gray-500 sm:text-xs">{day.day}</p>
                          <p className="text-lg font-bold leading-tight sm:text-xl">{day.number}</p>
                        </div>
                        {session ? (
                          <button type="button" onClick={() => { setSelectedId(session.id); setEditing(false); setPanelTab("Allenamento"); }}
                            className={`h-[174px] w-full overflow-hidden rounded-xl border p-2 text-left transition hover:shadow-md ${domainStyle(session.domain)} ${session.id === selectedId ? "outline outline-2 outline-lime-400 outline-offset-1" : ""}`}>
                            <span className="mb-1 inline-flex h-6 w-6 items-center justify-center rounded-lg bg-white/70 text-sm font-black">{domainIcon(session.domain)}</span>
                            <p className="line-clamp-2 text-xs font-extrabold leading-tight sm:text-sm">{session.title}</p>
                            <p className="mt-1 truncate text-[10px] font-semibold opacity-75 sm:text-xs">{domainLabelOfSession(session.domain)}</p>
                            <ul className="mt-2 space-y-0.5 overflow-hidden text-[10px] leading-snug sm:text-[11px]">
                              {session.sections.slice(0, 3).map((section) => <li key={section.title} className="truncate">· {section.title}</li>)}
                            </ul>
                          </button>
                        ) : (
                          <button type="button" onClick={() => addSession(day.key)} className="flex h-[174px] w-full flex-col items-center justify-center rounded-xl border border-dashed border-blue-300 bg-white/70 px-1 text-center text-xs font-medium text-gray-500 hover:border-lime-400 hover:bg-lime-50">
                            <span className="text-2xl leading-none">＋</span><span className="mt-2">Aggiungi sessione</span>
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : mainTab === "Note" ? (
              <div className="min-h-64 rounded-2xl border border-gray-200 bg-gray-50 p-4">
                <label className="block text-sm font-semibold" htmlFor="cycle-note">Note del ciclo</label>
                <textarea id="cycle-note" value={note} onChange={(event) => setNote(event.target.value)} placeholder="Aggiungi note su obiettivi, recupero o adattamenti del ciclo…" className="input mt-2 min-h-40 bg-white" />
                <button type="button" disabled={saving} onClick={saveNotes} className="btn-primary mt-3 !rounded-xl !px-4 !py-2 text-sm">{saving ? "Salvataggio…" : "Salva note"}</button>
                {!cycleId && <p className="mt-2 text-xs text-gray-500">Salva il ciclo per conservare anche queste note.</p>}
              </div>
            ) : (
              <ProgramOverview tab={mainTab} week={week} onSelectWeek={changeWeek} goals={cycleGoals} />
            )}
          </section>

          {mainTab === "Calendario" && (
            <div className="grid gap-3 lg:grid-cols-3">
              <section className="card !p-4">
                <h3 className="flex items-center gap-2 font-bold"><span>◎</span> Obiettivi del ciclo<button type="button" onClick={() => { if (editingGoals) setCycleGoals((g) => g.filter((x) => x.label.trim())); setEditingGoals(!editingGoals); }} className="ml-auto rounded-lg px-2 py-0.5 text-xs font-semibold text-gray-500 hover:bg-gray-100">{editingGoals ? "Fine" : "Modifica"}</button></h3>
                {editingGoals ? (
                  <div className="mt-3 space-y-2">
                    {cycleGoals.map((goal, gi) => <div key={gi} className="flex items-center gap-1.5"><input aria-label={`Obiettivo ${gi + 1}`} className="input !px-2 !py-1.5 text-xs" value={goal.label} onChange={(e) => setCycleGoals((g) => g.map((x, k) => k === gi ? { ...x, label: e.target.value } : x))} onBlur={() => persistGoals(cycleGoals)} /><button type="button" aria-label="Elimina obiettivo" onClick={() => persistGoals(cycleGoals.filter((_, k) => k !== gi))} className="rounded px-1.5 py-1 text-xs text-red-600 hover:bg-red-50">✕</button></div>)}
                    <button type="button" onClick={() => setCycleGoals((g) => [...g, { label: "", done: false }])} className="btn-secondary !rounded-lg !px-3 !py-1.5 text-xs">+ Obiettivo</button>
                  </div>
                ) : (
                <ul className="mt-3 space-y-2 text-xs sm:text-sm">
                  {cycleGoals.map((goal, gi) => <li key={gi}><button type="button" aria-pressed={goal.done} onClick={() => persistGoals(cycleGoals.map((x, k) => k === gi ? { ...x, done: !x.done } : x))} className="flex w-full items-start gap-2 text-left text-gray-700"><span className={`mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border text-[10px] ${goal.done ? "border-lime-400 bg-lime-300 text-gray-900" : "border-gray-300 bg-white"}`}>{goal.done ? "✓" : ""}</span>{goal.label}</button></li>)}
                  {cycleGoals.length === 0 && <li className="text-gray-400">Nessun obiettivo. Usa Modifica per aggiungerne.</li>}
                </ul>
                )}
              </section>
              <section className="card !p-4">
                <h3 className="font-bold">↗ Volume settimanale <span className="text-xs font-normal text-gray-500">(Settimana {week})</span></h3>
                <VolumeSummary sessions={visibleSessions} />
              </section>
              <section className="card !p-4">
                <h3 className="font-bold">↗ Avanzamento ciclo</h3>
                <p className="mt-3 flex justify-between text-xs text-gray-600"><span>Settimana selezionata</span><strong>{week} di 4</strong></p>
                <div className="mt-2 h-2 rounded-full bg-gray-100"><div className="h-2 rounded-full bg-brand transition-all" style={{ width: `${(week / 4) * 100}%` }} /></div>
                <div className="mt-3 grid grid-cols-4 gap-1.5">{[1, 2, 3, 4].map((number) => <button key={number} type="button" onClick={() => changeWeek(number)} aria-current={week === number ? "step" : undefined} className={`rounded-lg border px-2 py-2 text-xs font-bold ${week === number ? "border-lime-400 bg-brand text-brand-dark" : "border-gray-200 bg-white"}`}>W{number}</button>)}</div>
              </section>
            </div>
          )}

          {notice && <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">{notice}</p>}
        </main>

        <aside className="card min-w-0 !p-4 2xl:sticky 2xl:top-4">
          {selected ? (
            <>
              <div className="flex items-start justify-between gap-3 border-b border-gray-100 pb-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-gray-500">{new Date(`${selected.date}T12:00:00Z`).toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" })}</p>
                  <div className="mt-1 flex items-center gap-2">
                    <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border text-lg ${domainStyle(selected.domain)}`}>{domainIcon(selected.domain)}</span>
                    <div className="min-w-0"><h2 className="truncate text-lg font-bold">{selected.title}</h2><p className="text-xs text-gray-500">{domainLabelOfSession(selected.domain)} · {selected.duration}</p></div>
                  </div>
                </div>
                <button type="button" onClick={() => setSelectedId("")} className="rounded-lg px-2 py-1 text-xl leading-none text-gray-500 hover:bg-gray-100" aria-label="Chiudi dettaglio">×</button>
              </div>

              <nav aria-label="Dettaglio sessione" className="mt-3 grid grid-cols-3 rounded-xl border border-gray-200 bg-gray-50 p-1">
                {["Allenamento", "Nota", "Allegati"].map((tab) => <button type="button" key={tab} onClick={() => { setPanelTab(tab); setEditing(false); }} className={`rounded-lg px-2 py-2 text-xs font-semibold ${panelTab === tab ? "bg-brand text-brand-dark" : "text-gray-600"}`}>{tab}</button>)}
              </nav>

              {panelTab === "Allenamento" ? (
                editing ? (
                  <div className="mt-3 max-h-[58vh] space-y-3 overflow-y-auto pr-1">
                    <label className="block text-xs font-semibold">Nome sessione<input className="input mt-1 !py-2" value={draftTitle} onChange={(event) => setDraftTitle(event.target.value)} /></label>
                    <div>
                      <p className="text-xs font-semibold">Dominio (anche combinati)</p>
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        {DOMAIN_ORDER.filter((k) => k !== "multi").map((k) => {
                          const d = DOMAINS[k];
                          const on = draftCodes.includes(d.code);
                          return <button type="button" key={k} aria-pressed={on} onClick={() => setDraftCodes((cur) => on ? cur.filter((c) => c !== d.code) : [...cur, d.code])} className={`rounded-full border px-2.5 py-1 text-[11px] font-bold ${on ? d.light : "border-gray-200 bg-white text-gray-500"}`}>{d.label}</button>;
                        })}
                      </div>
                    </div>
                    {draftSections.map((section, index) => <div key={`${selected.id}-${index}`} className="rounded-xl border border-gray-200 p-3">
                      <div className="grid grid-cols-[minmax(0,1fr)_74px] gap-2"><input aria-label="Nome sezione" className="input !px-2 !py-2 text-xs" value={section.title} onChange={(event) => updateSection(index, { title: event.target.value })} /><input aria-label="Durata sezione" className="input !px-2 !py-2 text-xs" value={section.duration} onChange={(event) => updateSection(index, { duration: event.target.value })} /></div>
                      <textarea aria-label="Esercizi della sezione" className="input mt-2 min-h-24 !px-2 !py-2 text-xs" value={section.lines.join("\n")} onChange={(event) => updateSection(index, { lines: event.target.value.split("\n") })} />
                      <button type="button" onClick={() => setDraftSections((current) => current.filter((_, sectionIndex) => sectionIndex !== index))} className="mt-2 text-xs font-semibold text-red-600">Elimina sezione</button>
                    </div>)}
                    <div className="flex flex-wrap gap-2"><button type="button" onClick={addSection} className="btn-secondary !rounded-xl !px-3 !py-2 text-xs">＋ Sezione</button><button type="button" disabled={saving} onClick={saveSession} className="btn-primary !rounded-xl !px-3 !py-2 text-xs">{saving ? "Salvataggio…" : "Salva"}</button><button type="button" onClick={() => setEditing(false)} className="btn-secondary !rounded-xl !px-3 !py-2 text-xs">Annulla</button></div>
                  </div>
                ) : (
                  <div className="mt-3 space-y-2.5">
                    <div className="max-h-[62vh] overflow-y-auto pr-1"><SessionPanelBody title={selected.title} activity={domainLabelOfSession(selected.domain)} blocks={sectionsToBlocks(selected.sections)} /></div>
                    <button type="button" onClick={() => startEditing(selected)} className="btn-primary w-full !rounded-xl !py-2.5 text-sm">✎ Modifica sessione</button>
                  </div>
                )
              ) : panelTab === "Nota" ? (
                <div className="mt-3"><label htmlFor="session-note" className="text-sm font-semibold">Nota sessione</label><textarea id="session-note" value={sessionNote} onChange={(event) => setSessionNote(event.target.value)} placeholder="Scrivi una nota per questa sessione…" className="input mt-2 min-h-40" /><button type="button" disabled={saving} onClick={saveSessionNotes} className="btn-primary mt-3 w-full !rounded-xl !py-2.5 text-sm">{saving ? "Salvataggio…" : "Salva nota"}</button></div>
              ) : (
                <div className="mt-3 rounded-xl border border-dashed border-gray-300 bg-gray-50 p-6 text-center"><p className="text-sm font-semibold text-gray-700">Nessun allegato</p><p className="mt-1 text-xs text-gray-500">Il caricamento degli allegati verrà collegato in una fase successiva.</p></div>
              )}
            </>
          ) : <p className="py-8 text-center text-sm text-gray-500">Seleziona una sessione dal calendario.</p>}
        </aside>
      </div>
    </div>
  );
}

function VolumeSummary({ sessions }: { sessions: ProgramSession[] }) {
  // Conteggio reale per dominio: una seduta multidominio conta in ogni suo dominio.
  const counts = DOMAIN_ORDER.filter((k) => k !== "multi").map((k) => ({
    key: k,
    label: DOMAINS[k].label,
    bar: DOMAINS[k].bar,
    count: sessions.filter((session) => domainCodes(session.domain).includes(DOMAINS[k].code)).length,
  })).filter((item) => item.count > 0);
  return <div className="mt-3 space-y-2.5">{counts.length === 0 && <p className="text-xs text-gray-500">Nessun dominio assegnato.</p>}{counts.map((item) => {
    const percent = sessions.length ? Math.round((item.count / sessions.length) * 100) : 0;
    return <div key={item.key} className="grid grid-cols-[84px_minmax(0,1fr)_34px] items-center gap-2 text-xs"><span className="truncate text-gray-600">{item.label}</span><div className="h-2 rounded-full bg-gray-100"><div className={`h-2 rounded-full ${item.bar}`} style={{ width: `${Math.max(8, percent)}%` }} /></div><strong>{item.count}</strong></div>;
  })}<p className="pt-1 text-xs text-gray-500">{sessions.length} sessioni · settimana {sessions[0]?.week ?? "—"}</p></div>;
}

function ProgramOverview({ tab, week, onSelectWeek, goals }: { tab: string; week: number; onSelectWeek: (week: number) => void; goals: { label: string; done: boolean }[] }) {
  if (tab === "Panoramica") return (
    <div className="grid gap-3 py-2 md:grid-cols-2">
      <div className="rounded-2xl border border-gray-200 bg-gray-50 p-4"><h3 className="font-bold">Obiettivi del ciclo</h3><ul className="mt-3 space-y-2 text-sm text-gray-700">{goals.map((goal, gi) => <li key={gi}>{goal.done ? "✓" : "○"}　{goal.label}</li>)}</ul></div>
      <div className="rounded-2xl border border-gray-200 bg-gray-50 p-4"><h3 className="font-bold">Struttura</h3><p className="mt-3 text-sm text-gray-600">Quattro settimane di preparazione, tre sessioni a settimana, con lavoro di forza, ginnastica e condizionamento.</p><p className="mt-3 text-sm font-semibold">12 sessioni · 60–70 minuti</p></div>
    </div>
  );
  return <div className="rounded-2xl border border-gray-200 bg-gray-50 p-4"><h3 className="font-bold">Avanzamento del ciclo</h3><p className="mt-1 text-sm text-gray-500">Settimana selezionata: {week} di 4</p><div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">{[1, 2, 3, 4].map((number) => <button key={number} type="button" onClick={() => onSelectWeek(number)} aria-current={week === number ? "step" : undefined} className={`rounded-xl border p-3 text-sm font-bold ${week === number ? "border-lime-400 bg-brand text-brand-dark" : "border-gray-200 bg-white"}`}>Settimana {number}<span className="mt-1 block text-[10px] font-normal">{crossfitOpenMonth1.weekLabels[number - 1]}</span></button>)}</div></div>;
}
