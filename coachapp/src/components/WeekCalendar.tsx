"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { addDays, getWeekDays, startOfWeek, toISODate } from "@/lib/dates";
import WorkoutEditorPanel, { WorkoutDraft } from "@/components/WorkoutEditorPanel";
import SessionPanelBody from "@/components/SessionPanelBody";
import CellSummary from "@/components/CellSummary";
import { DOMAINS, domainFromActivity } from "@/lib/domains";
import ProgramAssistantPanel, { type ApproveArgs } from "@/components/ProgramAssistantPanel";
import { saveApprovedProgram, planProgramSave } from "@/lib/engine";
import ShareInviteButton from "@/components/ShareInviteButton";
import ClientChatButton from "@/components/ClientChatButton";
import ClientSettingsButton from "@/components/ClientSettingsButton";
import { Block, ClientScores, getBlockScores, readBlockNote, readClientScoreEntry, displayScoreValue, htmlToLines } from "@/lib/workoutTypes";
import { ensureBlockIds } from "@/lib/workoutTypes";
import { insertAssignment, upsertAssignmentConfirmed } from "@/lib/assignmentWrite";
import {
  IconLibrary,
  IconEdit,
  IconGrid,
  IconList,
  IconChat,
  IconShare,
  IconSettings,
  IconCopy,
  IconTrash,
} from "@/components/icons";

type Assignment = {
  id: string;
  date: string;
  title: string;
  blocks: Block[];
  completed: boolean;
  activity_type: string | null;
  client_scores: ClientScores;
  fatigue?: number | null;
  completed_at?: string | null;
};

type DayInfo = { date: Date; iso: string; label: string; dayNumber: number; month: number };

type TemplateDay = {
  offset: number;
  title: string;
  blocks: Block[];
  activityType: string | null;
};

type WeekTemplate = {
  id: string;
  name: string;
  days: TemplateDay[];
};

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

// Soglia di inattività: stessa usata in trainer/page.tsx per "needs_attention",
// così il colore di avviso qui coincide con quello della lista clienti.
const INACTIVITY_DAYS = 5;

type Andamento = {
  streak: number;
  completed: number;
  assigned: number;
  daysInactive: number | null;
};

function lastActivityLabel(daysInactive: number | null) {
  if (daysInactive === null) return "Nessuna";
  if (daysInactive === 0) return "Oggi";
  if (daysInactive === 1) return "Ieri";
  return `${daysInactive}g fa`;
}

// Stato "a semaforo" dell'andamento, usato sia per il colore dell'anello di
// aderenza sia per il testo dell'ultima attività nella card cliente.
type AndamentoTier = "good" | "warning" | "bad" | "neutral";

function andamentoTier(daysInactive: number | null): AndamentoTier {
  if (daysInactive === null) return "neutral";
  if (daysInactive >= INACTIVITY_DAYS) return "bad";
  if (daysInactive >= 3) return "warning";
  return "good";
}

const TIER_COLOR: Record<AndamentoTier, string> = {
  good: "#27500A",
  warning: "#854F0B",
  bad: "#791F1F",
  neutral: "#3B4D22",
};

export default function WeekCalendar({
  clientId,
  trainerId,
  clientName = "Cliente",
  trainerName = "Coach",
  initialDate,
  openEditor = false,
}: {
  clientId: string;
  trainerId: string;
  clientName?: string;
  trainerName?: string;
  initialDate?: string | null;
  // Se true, con initialDate l'editor si apre subito su quel giorno. Altrimenti
  // initialDate sceglie solo la settimana da mostrare.
  openEditor?: boolean;
}) {
  const supabase = createClient();
  const [weekStart, setWeekStart] = useState(() =>
    startOfWeek(initialDate ? new Date(`${initialDate}T00:00:00`) : new Date())
  );
  const [assignments, setAssignments] = useState<Record<string, Assignment>>({});
  const [loading, setLoading] = useState(true);
  const [editingDate, setEditingDate] = useState<string | null>(openEditor && initialDate ? initialDate : null);
  const [saving, setSaving] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantDraft, setAssistantDraft] = useState<{ date: string; draft: WorkoutDraft } | null>(null);
  const [templates, setTemplates] = useState<WeekTemplate[]>([]);
  const [openMenu, setOpenMenu] = useState<"template" | "copy" | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [weekClipboard, setWeekClipboard] = useState<{
    label: string;
    sourceStart: string;
    items: ({ title: string; blocks: Block[]; activity_type: string | null } | null)[];
  } | null>(null);
  const [libraryTab, setLibraryTab] = useState<"programmi" | "templates">("programmi");
  const [dayMenuOpen, setDayMenuOpen] = useState<string | null>(null);
  const [resultsDate, setResultsDate] = useState<string | null>(null);
  const [selectedDate, setSelectedDate] = useState<string>(() => initialDate || toISODate(new Date()));
  const [detailsOpen, setDetailsOpen] = useState(true);
  const [clipboard, setClipboard] = useState<{
    title: string;
    blocks: Block[];
    activityType: string | null;
  } | null>(null);
  const [showTemplatePrompt, setShowTemplatePrompt] = useState(false);
  const [templateNameDraft, setTemplateNameDraft] = useState("");
  const [andamento, setAndamento] = useState<Andamento | null>(null);

  const days = getWeekDays(weekStart);
  const todayIso = toISODate(new Date());

  const loadWeek = useCallback(async () => {
    setLoading(true);
    const from = days[0].iso;
    const to = days[6].iso;

    const { data } = await supabase
      .from("workout_assignments")
      .select("*")
      .eq("client_id", clientId)
      .gte("date", from)
      .lte("date", to);

    const map: Record<string, Assignment> = {};
    (data || []).forEach((a: Assignment) => {
      map[a.date] = a;
    });
    setAssignments(map);
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId, weekStart]);

  const loadTemplates = useCallback(async () => {
    const { data } = await supabase
      .from("week_templates")
      .select("id, name, days")
      .eq("trainer_id", trainerId)
      .order("created_at", { ascending: false });
    setTemplates((data || []) as WeekTemplate[]);
  }, [trainerId]);

  useEffect(() => {
    loadWeek();
  }, [loadWeek]);

  useEffect(() => {
    loadTemplates();
  }, [loadTemplates]);

  // Carica l'andamento del cliente (streak, aderenza, ultima attività) sugli
  // ultimi 30 giorni, indipendentemente dalla settimana visualizzata nel
  // calendario: serve solo per il riepilogo nella card cliente.
  useEffect(() => {
    async function loadAndamento() {
      const today = toISODate(new Date());
      const from = toISODate(addDays(new Date(), -29));

      const { data } = await supabase
        .from("workout_assignments")
        .select("date, completed, completed_at")
        .eq("client_id", clientId)
        .gte("date", from)
        .lte("date", today)
        .order("date", { ascending: false });

      const rows = (data || []) as { date: string; completed: boolean; completed_at: string | null }[];

      const cutoff14 = toISODate(addDays(new Date(), -13));
      const last14 = rows.filter((r) => r.date >= cutoff14);
      const assigned = last14.length;
      const completed = last14.filter((r) => r.completed).length;

      let streak = 0;
      for (const r of rows) {
        if (r.completed) streak++;
        else break;
      }

      const completedDates = rows
        .filter((r) => r.completed_at)
        .map((r) => r.completed_at as string)
        .sort();
      const lastActivity = completedDates.length > 0 ? completedDates[completedDates.length - 1] : null;
      const daysInactive = lastActivity
        ? Math.floor((Date.now() - new Date(lastActivity).getTime()) / 86400000)
        : null;

      setAndamento({ streak, completed, assigned, daysInactive });
    }
    loadAndamento();
  }, [clientId, supabase]);

  function flashBanner(text: string) {
    setBanner(text);
    setTimeout(() => setBanner(null), 4000);
  }

  async function handleSave(draft: WorkoutDraft) {
    if (!editingDate) return;
    setSaving(true);

    const existing = assignments[editingDate];
    const result = existing
      ? await supabase
        .from("workout_assignments")
        .update({ title: draft.title, blocks: ensureBlockIds(draft.blocks), activity_type: draft.activityType ?? null })
        .eq("id", existing.id)
      : await insertAssignment(supabase, {
        client_id: clientId,
        trainer_id: trainerId,
        date: editingDate,
        title: draft.title,
        blocks: draft.blocks,
        activity_type: draft.activityType ?? null,
      }).then((o) => (o.ok ? { error: null } : { error: { message: o.message, conflict: o.conflict } }));
    if (result.error) {
      setSaving(false);
      flashBanner(("conflict" in result.error && result.error.conflict) ? result.error.message : `Salvataggio non riuscito: ${result.error.message}`);
      if ("conflict" in result.error && result.error.conflict) { setEditingDate(null); loadWeek(); }
      return;
    }

    setSaving(false);
    setEditingDate(null);
    setAssistantDraft(null);
    loadWeek();
  }

  // Approvazione esplicita del trainer (conferma nel pannello): salva le sedute selezionate senza sovrascrivere giorni occupati.
  async function approveProgram(args: ApproveArgs) {
    const todayIso = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    const result = await saveApprovedProgram(supabase, { kind: "client", clientId, trainerId }, { ...args, todayIso });
    if (result.saved > 0) {
      // Porta il calendario sulla prima seduta salvata: altrimenti le nuove sedute (di norma in settimane successive) sembrano non esserci.
      const first = result.plan.toSave[0]?.date;
      if (first) { setSelectedDate(first); setWeekStart(startOfWeek(new Date(`${first}T00:00:00`))); }
      loadWeek();
    }
    return result;
  }

  // Controllo in sola lettura mostrato prima della conferma (stesse regole del salvataggio).
  async function planProgram(args: ApproveArgs) {
    const todayIso = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    return planProgramSave(supabase, { kind: "client", clientId, trainerId }, { ...args, todayIso });
  }

  async function openAssistantDraft(date: string, draft: WorkoutDraft) {
    const { data, error } = await supabase
      .from("workout_assignments")
      .select("*")
      .eq("client_id", clientId)
      .eq("trainer_id", trainerId)
      .eq("date", date)
      .limit(1)
      .maybeSingle();
    if (error) {
      flashBanner("Non riesco a controllare la seduta esistente. Riprova.");
      return;
    }
    const existing = data as Assignment | null;
    if (existing && (existing.completed || Object.keys(existing.client_scores || {}).length > 0)) {
      flashBanner("Questa data contiene risultati del cliente. Ho lasciato la seduta intatta: scegli un altro giorno.");
      return;
    }
    if (existing && !window.confirm("Questa data ha già una seduta. Vuoi sostituirla con la proposta nell’editor?")) return;

    setAssignments((current) => {
      const next = { ...current };
      if (existing) next[date] = existing;
      else delete next[date];
      return next;
    });
    setSelectedDate(date);
    setWeekStart(startOfWeek(new Date(`${date}T00:00:00`)));
    setAssistantDraft({ date, draft });
    setAssistantOpen(false);
    setEditingDate(date);
  }

  async function handleDelete() {
    if (!editingDate) return;
    const existing = assignments[editingDate];
    if (existing) {
      await supabase.from("workout_assignments").delete().eq("id", existing.id);
    }
    setEditingDate(null);
    loadWeek();
  }

  // Copia la sessione di un giorno in una "clipboard" in memoria: da qui puoi incollarla
  // su un giorno vuoto qualsiasi, anche di un'altra settimana, aprendo semplicemente il "+".
  function copySessionToClipboard(a: Assignment) {
    setClipboard({ title: a.title, blocks: a.blocks, activityType: a.activity_type });
    setDayMenuOpen(null);
    flashBanner("Sessione copiata. Apri un giorno vuoto e premi + per incollarla.");
  }

  // Elimina direttamente la scheda di un giorno senza dover aprire l'editor.
  async function deleteDay(day: DayInfo) {
    const a = assignments[day.iso];
    if (!a) return;
    const ok = window.confirm(`Eliminare la scheda del ${day.dayNumber}/${day.month}?`);
    if (!ok) return;
    await supabase.from("workout_assignments").delete().eq("id", a.id);
    setDayMenuOpen(null);
    loadWeek();
  }

  // Copia tutti i giorni non vuoti di una settimana passata sulla settimana visualizzata
  // (stesso giorno della settimana). I giorni già pieni nella settimana visualizzata
  // vengono sovrascritti, dopo conferma.
  async function copyWeekFrom(offsetWeeks: number) {
    setOpenMenu(null);
    const sourceWeekStart = addDays(weekStart, -7 * offsetWeeks);
    const sourceDays = getWeekDays(sourceWeekStart);

    const { data: sourceRows } = await supabase
      .from("workout_assignments")
      .select("*")
      .eq("client_id", clientId)
      .gte("date", sourceDays[0].iso)
      .lte("date", sourceDays[6].iso);

    const bySourceDate: Record<string, Assignment> = {};
    (sourceRows || []).forEach((r: Assignment) => {
      bySourceDate[r.date] = r;
    });

    const pairs = sourceDays
      .map((sd, i) => {
        const source = bySourceDate[sd.iso];
        if (!source) return null;
        return { source, targetIso: days[i].iso, willOverwrite: !!assignments[days[i].iso] };
      })
      .filter(Boolean) as { source: Assignment; targetIso: string; willOverwrite: boolean }[];

    if (pairs.length === 0) {
      alert("Quella settimana non ha allenamenti da copiare.");
      return;
    }

    const overwriteCount = pairs.filter((p) => p.willOverwrite).length;
    const ok = window.confirm(
      `Copiare ${pairs.length} giorni sulla settimana visualizzata?` +
        (overwriteCount > 0
          ? ` ${overwriteCount} giorni già pieni in questa settimana verranno sovrascritti.`
          : "")
    );
    if (!ok) return;

    const notWritten: string[] = [];
    for (const p of pairs) {
      const existingTarget = assignments[p.targetIso];
      if (existingTarget) {
        await supabase
          .from("workout_assignments")
          .update({
            title: p.source.title,
            blocks: p.source.blocks,
            activity_type: p.source.activity_type,
          })
          .eq("id", existingTarget.id);
      } else {
        const o = await upsertAssignmentConfirmed(supabase, { client_id: clientId, trainer_id: trainerId, date: p.targetIso, title: p.source.title, blocks: p.source.blocks, activity_type: p.source.activity_type });
        if (!o.ok) notWritten.push(o.message);
      }
    }
    flashBanner(notWritten.length ? `Copiati ${pairs.length - notWritten.length} giorni su ${pairs.length}. ${notWritten[0]}` : `Copiati ${pairs.length} giorni sulla settimana visualizzata.`);
    loadWeek();
  }

  // Copia la settimana visualizzata in memoria (non incolla niente): poi puoi
  // spostarti su qualsiasi altra settimana e incollarla con "Incolla qui", anche
  // più volte di fila (utile per ripetere la stessa settimana su più settimane).
  function copyWeekToClipboard() {
    const items = days.map((d) => {
      const a = assignments[d.iso];
      return a ? { title: a.title, blocks: a.blocks, activity_type: a.activity_type } : null;
    });
    const count = items.filter(Boolean).length;
    if (count === 0) {
      alert("Questa settimana non ha allenamenti da copiare.");
      return;
    }
    setWeekClipboard({
      label: `${days[0].dayNumber}/${days[0].month} – ${days[6].dayNumber}/${days[6].month}`,
      sourceStart: days[0].iso,
      items,
    });
    setOpenMenu(null);
    flashBanner(`Settimana copiata (${count} giorni). Spostati dove vuoi e premi "Incolla qui".`);
  }

  // Incolla la settimana copiata su quella visualizzata (stesso giorno della
  // settimana). I giorni già pieni vengono sostituiti: l'anteprima nel menu
  // li segna prima con un "!". Le sessioni incollate partono come non completate.
  async function pasteWeekFromClipboard() {
    if (!weekClipboard) return;
    setOpenMenu(null);
    let n = 0;
    for (let i = 0; i < 7; i++) {
      const src = weekClipboard.items[i];
      if (!src) continue;
      const targetIso = days[i].iso;
      const existing = assignments[targetIso];
      if (existing) {
        await supabase
          .from("workout_assignments")
          .update({ ...src, completed: false, completed_at: null })
          .eq("id", existing.id);
      } else {
        await supabase
          .from("workout_assignments")
          .insert({ client_id: clientId, trainer_id: trainerId, date: targetIso, ...src });
      }
      n++;
    }
    flashBanner(`Incollati ${n} giorni sulla settimana ${days[0].dayNumber}/${days[0].month} – ${days[6].dayNumber}/${days[6].month}.`);
    loadWeek();
  }

  // Salva la settimana visualizzata come modello riutilizzabile.
  // Apre il modale per il nome del modello, dopo aver controllato che ci
  // sia almeno un giorno compilato da salvare.
  function openSaveAsTemplate() {
    const hasContent = days.some((d) => !!assignments[d.iso]);
    if (!hasContent) {
      alert("Questa settimana non ha allenamenti da salvare come modello.");
      return;
    }
    setTemplateNameDraft("");
    setShowTemplatePrompt(true);
  }

  // Salva la settimana visualizzata come modello riutilizzabile.
  async function saveWeekAsTemplate(name: string) {
    if (!name || !name.trim()) return;

    const entries: TemplateDay[] = days
      .map((d, i) => {
        const a = assignments[d.iso];
        if (!a) return null;
        return { offset: i, title: a.title, blocks: a.blocks, activityType: a.activity_type };
      })
      .filter((e): e is TemplateDay => e !== null);

    if (entries.length === 0) {
      alert("Questa settimana non ha allenamenti da salvare come modello.");
      return;
    }

    await supabase.from("week_templates").insert({
      trainer_id: trainerId,
      name: name.trim(),
      days: entries,
    });
    setOpenMenu(null);
    flashBanner(`Modello "${name.trim()}" salvato.`);
    loadTemplates();
  }

  // Applica un modello salvato alla settimana visualizzata (stesso offset di giorno).
  async function applyTemplate(tpl: WeekTemplate) {
    const ok = window.confirm(
      `Applicare il modello "${tpl.name}" a questa settimana? I giorni già pieni verranno sovrascritti.`
    );
    if (!ok) return;

    const notWritten: string[] = [];
    for (const entry of tpl.days) {
      const targetIso = days[entry.offset]?.iso;
      if (!targetIso) continue;
      const existingTarget = assignments[targetIso];
      if (existingTarget) {
        await supabase
          .from("workout_assignments")
          .update({ title: entry.title, blocks: entry.blocks, activity_type: entry.activityType })
          .eq("id", existingTarget.id);
      } else {
        const o = await upsertAssignmentConfirmed(supabase, { client_id: clientId, trainer_id: trainerId, date: targetIso, title: entry.title, blocks: entry.blocks, activity_type: entry.activityType });
        if (!o.ok) notWritten.push(o.message);
      }
    }
    setOpenMenu(null);
    flashBanner(notWritten.length ? `Modello "${tpl.name}" applicato in parte. ${notWritten[0]}` : `Modello "${tpl.name}" applicato a questa settimana.`);
    loadWeek();
  }

  function goToday() {
    setWeekStart(startOfWeek(new Date()));
    setSelectedDate(todayIso);
  }

  function openNewSession() {
    const target = days.find((d) => d.iso === todayIso)?.iso || days[0].iso;
    setEditingDate(target);
  }

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
        <div className="flex items-center gap-2.5 ">
            <div className="w-9 h-9 rounded-full bg-slate-900 text-brand flex items-center justify-center text-xs font-semibold shrink-0">
              {initials(clientName)}
            </div>
            <div>
              <p className="text-[15px] font-semibold leading-tight">{clientName}</p>
              <p className="text-[11px] text-slate-500">Scheda individuale</p>
            </div>
          </div>
        {andamento &&
            (() => {
              const tier = andamentoTier(andamento.daysInactive);
              const color = TIER_COLOR[tier];
              const pct =
                andamento.assigned > 0 ? Math.round((andamento.completed / andamento.assigned) * 100) : 0;
              const circumference = 138.2;
              const dashoffset = circumference * (1 - pct / 100);
              return (
                <div className="flex items-center gap-3.5 rounded-xl bg-slate-50 px-3 py-1.5">
                  <div className="relative w-[40px] h-[40px] shrink-0">
                    <svg width="40" height="40" viewBox="0 0 52 52">
                      <circle cx="26" cy="26" r="22" fill="none" stroke="rgba(15,23,42,0.1)" strokeWidth="5" />
                      <circle
                        cx="26"
                        cy="26"
                        r="22"
                        fill="none"
                        stroke={color}
                        strokeWidth="5"
                        strokeLinecap="round"
                        strokeDasharray={circumference}
                        strokeDashoffset={dashoffset}
                        transform="rotate(-90 26 26)"
                      />
                    </svg>
                    <span className="absolute inset-0 flex items-center justify-center text-xs font-semibold">
                      {pct}%
                    </span>
                  </div>
                  <div className="flex-1 grid grid-cols-2 gap-2.5">
                    <div>
                      <p className="text-[15px] font-semibold">
                        {andamento.streak > 0 ? `🔥 ${andamento.streak}` : "0"}
                      </p>
                      <p className="text-[10px] text-slate-500 uppercase tracking-wide mt-0.5">Streak</p>
                    </div>
                    <div>
                      <p className="text-[15px] font-semibold" style={{ color }}>
                        {lastActivityLabel(andamento.daysInactive)}
                      </p>
                      <p className="text-[10px] text-slate-500 uppercase tracking-wide mt-0.5">
                        Ultima attività
                      </p>
                    </div>
                  </div>
                </div>
              );
            })()}
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2">
              <ClientChatButton
                clientId={clientId}
                className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-700 hover:bg-slate-200"
              >
                <IconChat className="w-4 h-4" />
              </ClientChatButton>
              <ShareInviteButton
                clientId={clientId}
                clientName={clientName}
                className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-700 hover:bg-slate-200"
              >
                <IconShare className="w-4 h-4" />
              </ShareInviteButton>
              <ClientSettingsButton
                clientId={clientId}
                clientName={clientName}
                className="w-8 h-8 rounded-full bg-slate-900 flex items-center justify-center text-brand"
              >
                <IconSettings className="w-4 h-4" />
              </ClientSettingsButton>
            </div>
          <Link href={`/trainer/clienti/${clientId}`} className="text-xs font-semibold text-slate-500 hover:text-slate-800 hover:underline">Scheda cliente →</Link>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {clipboard && (
            <div className="flex items-center gap-2 bg-brand/15 text-slate-800 text-[11px] rounded-xl px-3 py-1.5">
              <span className="truncate">Sessione copiata, pronta da incollare</span>
              <button
                onClick={() => setClipboard(null)}
                className="ml-2 shrink-0 hover:text-brand-dark/70"
                title="Svuota"
              >
                ✕
              </button>
            </div>
          )}
          <button type="button" onClick={goToday} className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">Oggi</button>
          <div className="flex items-center gap-2">
            <div className="relative">
              <button
                onClick={() => setOpenMenu(openMenu === "template" ? null : "template")}
                className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Modello di settimana ▾
              </button>
              {openMenu === "template" && (
                <div className="absolute z-10 mt-1 w-60 bg-white rounded-xl shadow-lg border border-gray-100 overflow-hidden text-left">
                  {templates.length === 0 && (
                    <p className="px-4 py-3 text-xs text-gray-400">Nessun modello salvato</p>
                  )}
                  {templates.map((t) => (
                    <button
                      key={t.id}
                      onClick={() => applyTemplate(t)}
                      className="w-full text-left px-4 py-2.5 text-xs hover:bg-gray-50 border-b border-gray-100"
                    >
                      {t.name}
                    </button>
                  ))}
                  <button
                    onClick={openSaveAsTemplate}
                    className="w-full text-left px-4 py-2.5 text-xs text-brand-dark bg-brand/10 hover:bg-brand/20 font-medium"
                  >
                    + Salva questa settimana come modello
                  </button>
                </div>
              )}
            </div>
            <div className="relative">
              <button
                onClick={() => setOpenMenu(openMenu === "copy" ? null : "copy")}
                className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                {weekClipboard ? "Settimana copiata ✓ ▾" : "Copia settimana ▾"}
              </button>
              {openMenu === "copy" && (() => {
                const filledCount = days.filter((d) => !!assignments[d.iso]).length;
                const weekLabel = `${days[0].dayNumber}/${days[0].month} – ${days[6].dayNumber}/${days[6].month}`;
                const clipCount = weekClipboard ? weekClipboard.items.filter(Boolean).length : 0;
                const overCount = weekClipboard
                  ? weekClipboard.items.filter((it, i) => !!it && !!assignments[days[i].iso]).length
                  : 0;
                const sameWeek = !!weekClipboard && weekClipboard.sourceStart === days[0].iso;
                return (
                  <div className="absolute right-0 z-10 mt-1 w-72 bg-white rounded-2xl shadow-lg border border-gray-100 p-4 text-left">
                    <p className="text-sm font-semibold">Copia e incolla settimana</p>
                    <p className="text-xs text-gray-500 mb-3">
                      Copia una settimana, poi spostati dove vuoi e incollala.
                    </p>

                    <button
                      type="button"
                      onClick={copyWeekToClipboard}
                      disabled={filledCount === 0}
                      className="w-full rounded-full bg-gray-900 text-white text-sm py-2 disabled:opacity-40"
                    >
                      Copia questa settimana ({filledCount} {filledCount === 1 ? "giorno" : "giorni"})
                    </button>
                    <p className="text-[11px] text-gray-400 text-center mt-1">{weekLabel}</p>

                    {weekClipboard && (
                      <div className="mt-4 pt-4 border-t border-gray-100">
                        <div className="flex items-center justify-between mb-1">
                          <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Incolla qui</p>
                          <button
                            type="button"
                            onClick={() => setWeekClipboard(null)}
                            className="text-[11px] text-gray-400 underline"
                          >
                            Svuota
                          </button>
                        </div>
                        <p className="text-xs text-gray-500 mb-2">
                          Copiata: {weekClipboard.label} · {clipCount} {clipCount === 1 ? "giorno" : "giorni"}
                        </p>
                        <div className="grid grid-cols-7 gap-1.5 text-center">
                          {days.map((d) => (
                            <span key={d.iso} className="text-[10px] text-gray-400">
                              {d.label.slice(0, 1).toUpperCase()}
                            </span>
                          ))}
                        </div>
                        <div className="grid grid-cols-7 gap-1.5 mt-1">
                          {days.map((d, i) => {
                            const src = !!weekClipboard.items[i];
                            const over = !!assignments[d.iso];
                            let cls = "bg-gray-50 text-transparent";
                            let txt = "";
                            if (src && over) {
                              cls = "bg-amber-100 text-amber-800";
                              txt = "!";
                            } else if (src) {
                              cls = "bg-green-100 text-green-800";
                              txt = "✓";
                            } else if (over) {
                              cls = "border border-gray-300 bg-white text-gray-400";
                              txt = "•";
                            }
                            return (
                              <span key={d.iso} className={`h-7 rounded-full flex items-center justify-center text-[11px] ${cls}`}>
                                {txt}
                              </span>
                            );
                          })}
                        </div>
                        <p className="text-[11px] text-gray-500 mt-2 mb-3">
                          {sameWeek
                            ? "È la settimana che hai copiato: spostati su un'altra."
                            : overCount > 0
                            ? `${overCount} ${overCount === 1 ? "giorno già pieno verrà sostituito" : "giorni già pieni verranno sostituiti"}.`
                            : "Giorni vuoti: nessun problema."}
                        </p>
                        <button
                          type="button"
                          onClick={pasteWeekFromClipboard}
                          disabled={sameWeek}
                          className="w-full rounded-full bg-brand text-gray-900 font-medium text-sm py-2 disabled:opacity-40"
                        >
                          Incolla su {weekLabel}
                        </button>
                      </div>
                    )}

                    <div className="mt-4 pt-3 border-t border-gray-100 text-center">
                      <p className="text-[11px] text-gray-400 mb-1">Oppure porta qui una settimana passata</p>
                      <div className="flex justify-center gap-2 text-xs">
                        {[1, 2, 3, 4].map((n) => (
                          <button
                            key={n}
                            type="button"
                            onClick={() => copyWeekFrom(n)}
                            className="underline text-gray-600"
                          >
                            {n === 1 ? "1 sett. fa" : `${n} sett. fa`}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>
          <button type="button" onClick={openNewSession} className="rounded-xl bg-brand px-4 py-2 text-sm font-extrabold text-brand-dark shadow-sm hover:brightness-95">+ Sessione</button>
        </div>
      </div>

      {banner && (
        <div className="bg-green-50 text-green-800 text-xs rounded-xl px-4 py-2.5 mb-3">✓ {banner}</div>
      )}

      {loading ? <p className="text-gray-400 text-sm">Caricamento…</p> : (
        <div className="grid gap-4 2xl:grid-cols-[minmax(0,1fr)_380px]">
          <section className="min-w-0 rounded-3xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 px-1">
              <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-wide text-lime-700">Settimana cliente</p><h2 className="text-lg font-bold text-slate-900">Allenamenti di {clientName}</h2></div><button type="button" onClick={() => setAssistantOpen(true)} className="rounded-xl bg-lime-400 px-3 py-2 text-xs font-bold text-slate-950 shadow-sm hover:bg-lime-300">✦ Assistente programmazione</button></div>
                <div className="flex items-center gap-2"><button type="button" aria-label="Settimana precedente" onClick={() => { const next = addDays(weekStart, -7); setWeekStart(next); setSelectedDate(getWeekDays(next)[0].iso); setDetailsOpen(true); }} className="grid h-9 w-9 place-items-center rounded-xl border border-slate-200">←</button><span className="min-w-[115px] text-center text-sm font-semibold text-slate-700">{days[0].dayNumber}/{days[0].month} – {days[6].dayNumber}/{days[6].month}</span><button type="button" aria-label="Settimana successiva" onClick={() => { const next = addDays(weekStart, 7); setWeekStart(next); setSelectedDate(getWeekDays(next)[0].iso); setDetailsOpen(true); }} className="grid h-9 w-9 place-items-center rounded-xl border border-slate-200">→</button><button type="button" aria-expanded={detailsOpen} aria-controls="client-day-details" onClick={() => setDetailsOpen((open) => !open)} className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 xl:hidden">{detailsOpen ? "Nascondi dettagli" : "Dettagli giorno"}</button></div>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
              {days.map((day, i) => {
                const a = assignments[day.iso]; const active = selectedDate === day.iso; const isToday = day.iso === todayIso;
                const tone = a ? DOMAINS[domainFromActivity(a.activity_type)].light : "border-slate-200 bg-white";
                return <button key={day.iso} type="button" aria-pressed={active} onClick={() => { setSelectedDate(day.iso); setDetailsOpen(true); }} className={`min-h-[180px] rounded-2xl border p-2.5 text-left transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-500 ${active ? "border-lime-400 bg-lime-50 ring-2 ring-lime-400" : "border-slate-200 bg-slate-50/70"}`}>
                  <div className="mb-2 flex items-center justify-between"><span className="text-[11px] font-bold uppercase text-slate-500">{day.label}</span><span className={`grid h-8 w-8 place-items-center rounded-xl text-sm font-bold ${active || isToday ? "bg-lime-400 text-slate-950" : "bg-white text-slate-700"}`}>{day.dayNumber}</span></div>
                  {a ? <div className={`min-h-[145px] rounded-xl border p-2 ${tone}`}><span className="mb-1 inline-block max-w-full truncate rounded-full bg-white/80 px-2 py-1 text-[9px] font-bold text-slate-600">{a.activity_type || "Allenamento"}</span><span className="block line-clamp-2 text-sm font-bold leading-tight text-slate-900">{a.title}</span><CellSummary blocks={a.blocks} />{(a.completed || Object.keys(a.client_scores || {}).length > 0) && <span className="mt-2 block text-[10px] font-bold text-emerald-700">✓ Risultati inseriti</span>}</div> : <div className="flex min-h-[145px] flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white text-slate-400"><span className="text-2xl">+</span><span className="text-[10px] font-semibold">Aggiungi sessione</span>{clipboard && <span className="mt-1 text-[9px] text-lime-700">Incolla sessione</span>}</div>}
                </button>;
              })}
            </div>
          </section>
          {(() => { const day = days.find((d) => d.iso === selectedDate) || days[0]; const a = assignments[day.iso]; return <aside id="client-day-details" className={`rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 ${detailsOpen ? "" : "hidden xl:block"}`}><div className="mb-4 flex items-start justify-between border-b border-slate-100 pb-4"><div><p className="text-xs font-bold uppercase tracking-wide text-slate-500">{day.label}</p><h2 className="text-2xl font-bold text-slate-900">{day.dayNumber}/{day.month}</h2></div><button type="button" onClick={() => setEditingDate(day.iso)} className="rounded-xl bg-lime-400 px-3 py-2 text-sm font-bold text-slate-950">{a ? "Modifica" : "+ Sessione"}</button></div>
            {a ? <><div className="mb-4 flex items-center gap-3"><div className="grid h-12 w-12 place-items-center rounded-2xl bg-violet-100 text-xl">✣</div><div className="min-w-0 flex-1"><h3 className="truncate text-xl font-bold">{a.title}</h3><p className="text-sm text-slate-500">{a.activity_type || "Allenamento"}</p></div><button type="button" onClick={() => copySessionToClipboard(a)} title="Copia sessione" className="rounded-xl border border-slate-200 p-2"><IconCopy className="h-4 w-4" /></button><button type="button" onClick={() => deleteDay(day)} title="Elimina sessione" className="rounded-xl border border-slate-200 p-2 text-red-600"><IconTrash className="h-4 w-4" /></button></div><SessionPanelBody title={a.title} activity={a.activity_type} blocks={a.blocks} />{(a.completed || Object.keys(a.client_scores || {}).length > 0) && <button type="button" onClick={() => setResultsDate(day.iso)} className="mt-3 w-full rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-left text-sm font-semibold text-emerald-800">✓ {a.completed ? "Allenamento completato" : "Risultati inseriti"}{a.fatigue ? ` · fatica ${a.fatigue}/10` : ""} · Vedi risultati →</button>}<div className="mt-3 flex flex-wrap gap-2"><Link href={`/trainer/tabellone/${day.iso}?cliente=${clientId}`} className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600">🏆 Tabellone</Link><button type="button" onClick={() => setDayMenuOpen(dayMenuOpen === day.iso ? null : day.iso)} className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600">Altre azioni ⋯</button>{dayMenuOpen === day.iso && <button type="button" onClick={() => { copySessionToClipboard(a); setDayMenuOpen(null); }} className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold">Copia sessione</button>}</div></> : <div className="flex min-h-64 flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-5 text-center"><span className="mb-2 grid h-12 w-12 place-items-center rounded-2xl bg-lime-100 text-2xl text-lime-700">+</span><h3 className="font-bold">Nessuna sessione</h3><p className="mt-1 text-sm text-slate-500">Aggiungi l’allenamento di {clientName} per questo giorno.</p><button type="button" onClick={() => setEditingDate(day.iso)} className="mt-4 rounded-xl bg-lime-400 px-4 py-2.5 text-sm font-bold">Crea allenamento</button></div>}</aside>; })()}
        </div>
      )}

      {editingDate && (
        <WorkoutEditorPanel
          date={editingDate}
          contextLabel={`Scheda cliente · ${clientName}`}
          initial={
            assistantDraft?.date === editingDate
              ? assistantDraft.draft
              : assignments[editingDate]
              ? {
                  title: assignments[editingDate].title,
                  blocks: assignments[editingDate].blocks,
                  activityType: assignments[editingDate].activity_type,
                }
              : clipboard
              ? { title: clipboard.title, blocks: clipboard.blocks, activityType: clipboard.activityType }
              : { title: "", blocks: [], activityType: null }
          }
          onCancel={() => { setEditingDate(null); setAssistantDraft(null); }}
          onSave={handleSave}
          onDelete={assignments[editingDate] ? handleDelete : undefined}
          saving={saving}
        />
      )}

      {assistantOpen && <ProgramAssistantPanel
        clientId={clientId}
        trainerId={trainerId}
        clientName={clientName}
        onClose={() => setAssistantOpen(false)}
        onChoose={openAssistantDraft}
        onApprove={approveProgram}
        onPlan={planProgram}
      />}

      {showTemplatePrompt && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-[60] p-4">
          <div className="bg-white rounded-2xl w-full max-w-sm p-5 space-y-4">
            <p className="text-sm font-semibold text-gray-900">Nome del modello</p>
            <input
              autoFocus
              className="input w-full"
              placeholder='es. "Settimana forza 5x5"'
              value={templateNameDraft}
              onChange={(e) => setTemplateNameDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  const name = templateNameDraft;
                  setShowTemplatePrompt(false);
                  saveWeekAsTemplate(name);
                }
              }}
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowTemplatePrompt(false)} className="btn-secondary text-sm">
                Annulla
              </button>
              <button
                type="button"
                onClick={() => {
                  const name = templateNameDraft;
                  setShowTemplatePrompt(false);
                  saveWeekAsTemplate(name);
                }}
                className="btn-primary text-sm"
              >
                Salva
              </button>
            </div>
          </div>
        </div>
      )}
      {resultsDate && assignments[resultsDate] && (() => {
        const a = assignments[resultsDate];
        const d = new Date(`${resultsDate}T00:00:00`);
        return (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 p-0 sm:p-4" onClick={() => setResultsDate(null)}>
            <div className="w-full max-w-lg bg-white rounded-t-2xl sm:rounded-2xl max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
              <div className="sticky top-0 bg-white flex items-start justify-between px-5 py-3 border-b border-gray-100">
                <div>
                  <p className="font-semibold">{a.title}</p>
                  <p className="text-xs text-gray-500">
                    {d.toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long" })}
                    {a.completed && a.completed_at
                      ? ` · completato alle ${new Date(a.completed_at).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })}`
                      : ""}
                  </p>
                </div>
                <button type="button" className="text-gray-400 text-xl leading-none" onClick={() => setResultsDate(null)} aria-label="Chiudi">×</button>
              </div>
              <div className="p-5 space-y-4">
                {a.fatigue ? (
                  <p className="text-sm bg-gray-50 rounded-lg px-3 py-2">Fatica percepita: <b>{a.fatigue}/10</b></p>
                ) : null}
                {a.blocks.map((b, bi) => {
                  if (b.type === "Nota per l'atleta") return null;
                  const scores = getBlockScores(b);
                  const note = readBlockNote(a.client_scores, bi);
                  const entries = scores
                    .map((score, si) => ({ score, entry: readClientScoreEntry(a.client_scores, bi, si) }))
                    .filter((x) => x.entry);
                  if (entries.length === 0 && !note) return null;
                  return (
                    <div key={bi} className="border border-gray-100 rounded-xl p-3">
                      <p className="text-xs font-semibold text-gray-700">{b.type}</p>
                      {htmlToLines(b.description).slice(0, 2).map((line, li) => (
                        <p key={li} className="text-xs text-gray-400">{line}</p>
                      ))}
                      {entries.map(({ score, entry }, ei) => {
                        const e = entry!;
                        const vals = e.values.filter((v) => v.trim() !== "");
                        const unit = score.type === "peso" ? " kg" : "";
                        return (
                          <div key={ei} className="mt-2">
                            <p className="text-sm font-semibold text-brand-dark">
                              🏋️ {displayScoreValue(e, score.aggregation, score.type)} {e.rx ? "RX" : "SC"}
                            </p>
                            {vals.length > 1 && (
                              <p className="text-xs text-gray-500">{vals.map((v) => `${v}${unit}`).join(" · ")}</p>
                            )}
                          </div>
                        );
                      })}
                      {note && <p className="mt-2 text-xs text-gray-700 bg-gray-100 rounded px-2 py-1">💬 {note}</p>}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
