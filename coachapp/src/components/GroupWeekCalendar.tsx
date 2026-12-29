"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { addDays, getWeekDays, startOfWeek, toISODate } from "@/lib/dates";
import GroupDayInsights from "@/components/GroupDayInsights";
import WorkoutEditorPanel, { WorkoutDraft } from "@/components/WorkoutEditorPanel";
import SessionPanelBody from "@/components/SessionPanelBody";
import CellSummary from "@/components/CellSummary";
import { DOMAINS, domainFromActivity } from "@/lib/domains";
import ProgramAssistantPanel, { type ApproveArgs } from "@/components/ProgramAssistantPanel";
import { saveApprovedProgram, planProgramSave } from "@/lib/engine";
import { Block, htmlToLines } from "@/lib/workoutTypes";
import { ensureBlockIds } from "@/lib/workoutTypes";
import {
  IconLibrary,
  IconEdit,
  IconInfinity,
  IconGrid,
  IconList,
  IconUsers,
  IconChat,
  IconShare,
  IconSettings,
  IconCopy,
  IconTrash,
} from "@/components/icons";

type GroupWorkout = {
  id: string;
  date: string;
  title: string;
  blocks: Block[];
  activity_type: string | null;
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

export default function GroupWeekCalendar({
  groupId,
  trainerId,
  groupName = "Gruppo",
  trainerName = "Coach",
  initialDate,
}: {
  groupId: string;
  trainerId: string;
  groupName?: string;
  trainerName?: string;
  initialDate?: string | null;
}) {
  const supabase = createClient();
  const [weekStart, setWeekStart] = useState(() =>
    startOfWeek(initialDate ? new Date(`${initialDate}T00:00:00`) : new Date())
  );
  const [workouts, setWorkouts] = useState<Record<string, GroupWorkout>>({});
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantDraft, setAssistantDraft] = useState<{ date: string; draft: WorkoutDraft } | null>(null);
  const [loading, setLoading] = useState(true);
  const [editingDate, setEditingDate] = useState<string | null>(initialDate || null);
  const [selectedDate, setSelectedDate] = useState<string>(initialDate || toISODate(new Date()));
  const [detailsOpen, setDetailsOpen] = useState(true);
  const [saving, setSaving] = useState(false);
  const [templates, setTemplates] = useState<WeekTemplate[]>([]);
  const [openMenu, setOpenMenu] = useState<"template" | "copy" | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [libraryTab, setLibraryTab] = useState<"programmi" | "templates">("programmi");
  const [memberCount, setMemberCount] = useState<number | null>(null);
  const [dayMenuOpen, setDayMenuOpen] = useState<string | null>(null);
  const [clipboard, setClipboard] = useState<{
    title: string;
    blocks: Block[];
    activityType: string | null;
  } | null>(null);
    const [showTemplatePrompt, setShowTemplatePrompt] = useState(false);
    const [templateNameDraft, setTemplateNameDraft] = useState("");

  const days = getWeekDays(weekStart);
  const todayIso = toISODate(new Date());

  const loadWeek = useCallback(async () => {
    setLoading(true);
    const from = days[0].iso;
    const to = days[6].iso;

    const { data } = await supabase
      .from("group_workouts")
      .select("id, date, title, blocks, activity_type")
      .eq("group_id", groupId)
      .gte("date", from)
      .lte("date", to);

    const map: Record<string, GroupWorkout> = {};
    (data || []).forEach((w: GroupWorkout) => {
      map[w.date] = w;
    });
    setWorkouts(map);
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupId, weekStart]);

  const loadTemplates = useCallback(async () => {
    const { data } = await supabase
      .from("week_templates")
      .select("id, name, days")
      .eq("trainer_id", trainerId)
      .order("created_at", { ascending: false });
    setTemplates((data || []) as WeekTemplate[]);
  }, [trainerId]);

  const loadMemberCount = useCallback(async () => {
    const { count } = await supabase
      .from("group_members")
      .select("*", { count: "exact", head: true })
      .eq("group_id", groupId);
    setMemberCount(count ?? 0);
  }, [groupId]);

  useEffect(() => {
    loadWeek();
  }, [loadWeek]);

  useEffect(() => {
    loadTemplates();
  }, [loadTemplates]);

  useEffect(() => {
    loadMemberCount();
  }, [loadMemberCount]);

  // Approvazione esplicita del trainer: struttura condivisa, risultati e carichi restano individuali.
  async function approveProgram(args: ApproveArgs) {
    const todayIso = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    const result = await saveApprovedProgram(supabase, { kind: "group", groupId, trainerId }, { ...args, todayIso });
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
    return planProgramSave(supabase, { kind: "group", groupId, trainerId }, { ...args, todayIso });
  }

  function openAssistantDraft(date: string, draft: WorkoutDraft) {
    if (workouts[date] && !window.confirm("Questa data ha già una seduta di gruppo. Vuoi sostituirla con la proposta nell’editor?")) return;
    setSelectedDate(date);
    setWeekStart(startOfWeek(new Date(`${date}T00:00:00`)));
    setAssistantDraft({ date, draft });
    setAssistantOpen(false);
    setEditingDate(date);
  }

  function flashBanner(text: string) {
    setBanner(text);
    setTimeout(() => setBanner(null), 4000);
  }

  // --- Tutela dei risultati individuali -------------------------------------------------
  // La seduta di gruppo e' unica, ma ogni atleta ha la propria riga in group_workout_scores
  // (collegata con ON DELETE CASCADE): eliminare la seduta cancellerebbe i risultati di tutti.
  // Per questo le eliminazioni e le sovrascritture sono bloccate quando esistono risultati.
  // Ritorna null se non e' stato possibile verificarlo (in quel caso si resta prudenti).
  async function resultsByWorkout(workoutIds: string[]): Promise<Record<string, number> | null> {
    if (workoutIds.length === 0) return {};
    const { data, error } = await supabase
      .from("group_workout_scores")
      .select("group_workout_id, client_scores, completed")
      .in("group_workout_id", workoutIds);
    if (error) return null;
    const out: Record<string, number> = {};
    (data || []).forEach((r: any) => {
      const hasScores = r.client_scores && Object.keys(r.client_scores).length > 0;
      if (r.completed || hasScores) out[r.group_workout_id] = (out[r.group_workout_id] || 0) + 1;
    });
    return out;
  }

  // Registro delle modifiche alla programmazione comune (tabella group_workout_revisions,
  // migrazione 032). Se la tabella non e' ancora stata creata l'errore viene ignorato:
  // la modifica procede comunque, ma non resta traccia.
  async function logRevision(action: "update" | "delete" | "overwrite", prev: GroupWorkout, next?: { title: string; blocks: Block[] }) {
    await supabase.from("group_workout_revisions").insert({
      group_id: groupId,
      group_workout_id: prev.id,
      trainer_id: trainerId,
      date: prev.date,
      action,
      previous_title: prev.title,
      previous_blocks: prev.blocks,
      new_title: next?.title ?? null,
      new_blocks: next?.blocks ?? null,
    });
  }

  async function handleSave(draft: WorkoutDraft) {
    if (!editingDate) return;
    setSaving(true);

    const existing = workouts[editingDate];

    if (existing) {
      const res = await resultsByWorkout([existing.id]);
      const n = res ? res[existing.id] || 0 : 0;
      if (n > 0) {
        const ok = window.confirm(
          `${n} atleti hanno gia registrato risultati su questa seduta. La modifica si applica a tutto il gruppo e i risultati restano salvati, ` +
            `ma sono collegati ai blocchi per posizione: se riordini o elimini blocchi potrebbero risultare accanto al blocco sbagliato. Salvare?`
        );
        if (!ok) {
          setSaving(false);
          return;
        }
      }
      await logRevision("update", existing, { title: draft.title, blocks: ensureBlockIds(draft.blocks) });
      await supabase
        .from("group_workouts")
        .update({ title: draft.title, blocks: ensureBlockIds(draft.blocks), activity_type: draft.activityType ?? null })
        .eq("id", existing.id);
    } else {
      await supabase.from("group_workouts").insert({
        group_id: groupId,
        trainer_id: trainerId,
        date: editingDate,
        title: draft.title,
        blocks: ensureBlockIds(draft.blocks),
        activity_type: draft.activityType ?? null,
      });
    }

    setSaving(false);
    setEditingDate(null);
    setAssistantDraft(null);
    loadWeek();
  }

  async function handleDelete() {
    if (!editingDate) return;
    const existing = workouts[editingDate];
    if (existing) {
      const res = await resultsByWorkout([existing.id]);
      if (res === null || (res[existing.id] || 0) > 0) {
        alert(
          res === null
            ? "Non riesco a verificare se ci sono risultati degli atleti: per sicurezza la seduta non viene eliminata."
            : `Questa seduta non puo essere eliminata: ${res[existing.id]} atleti hanno gia registrato risultati e andrebbero persi. Modificala invece di eliminarla.`
        );
        return;
      }
      await logRevision("delete", existing);
      await supabase.from("group_workouts").delete().eq("id", existing.id);
    }
    setEditingDate(null);
    setAssistantDraft(null);
    loadWeek();
  }

  function copySessionToClipboard(w: GroupWorkout) {
    setClipboard({ title: w.title, blocks: w.blocks, activityType: w.activity_type });
    setDayMenuOpen(null);
    flashBanner("Sessione copiata. Apri un giorno vuoto e premi + per incollarla.");
  }

  async function deleteDay(day: DayInfo) {
    const w = workouts[day.iso];
    if (!w) return;
    const res = await resultsByWorkout([w.id]);
    if (res === null || (res[w.id] || 0) > 0) {
      alert(
        res === null
          ? "Non riesco a verificare se ci sono risultati degli atleti: per sicurezza la seduta non viene eliminata."
          : `Questa seduta non puo essere eliminata: ${res[w.id]} atleti hanno gia registrato risultati e andrebbero persi. Modificala invece di eliminarla.`
      );
      setDayMenuOpen(null);
      return;
    }
    const ok = window.confirm(`Eliminare la scheda del ${day.dayNumber}/${day.month}?`);
    if (!ok) return;
    await logRevision("delete", w);
    await supabase.from("group_workouts").delete().eq("id", w.id);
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
      .from("group_workouts")
      .select("id, date, title, blocks, activity_type")
      .eq("group_id", groupId)
      .gte("date", sourceDays[0].iso)
      .lte("date", sourceDays[6].iso);

    const bySourceDate: Record<string, GroupWorkout> = {};
    (sourceRows || []).forEach((r: GroupWorkout) => {
      bySourceDate[r.date] = r;
    });

    const pairs = sourceDays
      .map((sd, i) => {
        const source = bySourceDate[sd.iso];
        if (!source) return null;
        return { source, targetIso: days[i].iso, willOverwrite: !!workouts[days[i].iso] };
      })
      .filter(Boolean) as { source: GroupWorkout; targetIso: string; willOverwrite: boolean }[];

    if (pairs.length === 0) {
      alert("Quella settimana non ha allenamenti da copiare.");
      return;
    }

    // I giorni di destinazione con risultati degli atleti non vengono sovrascritti.
    const targetIds = pairs.filter((p) => p.willOverwrite).map((p) => workouts[p.targetIso].id);
    const withResults = await resultsByWorkout(targetIds);
    if (withResults === null) {
      alert("Non riesco a verificare i risultati degli atleti: per sicurezza non sovrascrivo nulla.");
      return;
    }
    const protectedIso = new Set(pairs.filter((p) => p.willOverwrite && (withResults[workouts[p.targetIso].id] || 0) > 0).map((p) => p.targetIso));
    if (protectedIso.size > 0) {
      for (let i = pairs.length - 1; i >= 0; i--) if (protectedIso.has(pairs[i].targetIso)) pairs.splice(i, 1);
      alert(`${protectedIso.size} giorni hanno gia risultati degli atleti e non vengono sovrascritti.`);
      if (pairs.length === 0) return;
    }
    const overwriteCount = pairs.filter((p) => p.willOverwrite).length;
    const ok = window.confirm(
      `Copiare ${pairs.length} giorni sulla settimana visualizzata?` +
        (overwriteCount > 0
          ? ` ${overwriteCount} giorni già pieni in questa settimana verranno sovrascritti.`
          : "")
    );
    if (!ok) return;

    for (const p of pairs) {
      if (p.willOverwrite) await logRevision("overwrite", workouts[p.targetIso], { title: p.source.title, blocks: p.source.blocks });
    }
    const rows = pairs.map((p) => ({
      group_id: groupId,
      trainer_id: trainerId,
      date: p.targetIso,
      title: p.source.title,
      blocks: p.source.blocks,
      activity_type: p.source.activity_type,
    }));
    await supabase.from("group_workouts").upsert(rows, { onConflict: "group_id,date" });
    flashBanner(`Copiati ${pairs.length} giorni sulla settimana visualizzata.`);
    loadWeek();
  }

  // Salva la settimana visualizzata come modello riutilizzabile.
    // Apre il modale per il nome del modello, dopo aver controllato che ci
  // sia almeno un giorno compilato da salvare.
  function openSaveAsTemplate() {
    const hasContent = days.some((d) => !!workouts[d.iso]);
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
        const w = workouts[d.iso];
        if (!w) return null;
        return { offset: i, title: w.title, blocks: w.blocks, activityType: w.activity_type };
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

    const rows = tpl.days
      .map((entry) => {
        const targetIso = days[entry.offset]?.iso;
        if (!targetIso) return null;
        return {
          group_id: groupId,
          trainer_id: trainerId,
          date: targetIso,
          title: entry.title,
          blocks: entry.blocks,
          activity_type: entry.activityType,
        };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null);

    // I giorni con risultati degli atleti non vengono sovrascritti; gli altri vengono tracciati.
    const existingIds = rows.filter((r) => workouts[r.date]).map((r) => workouts[r.date].id);
    const withResults = await resultsByWorkout(existingIds);
    if (withResults === null) {
      alert("Non riesco a verificare i risultati degli atleti: per sicurezza non sovrascrivo nulla.");
      return;
    }
    const toWrite = rows.filter((r) => !(workouts[r.date] && (withResults[workouts[r.date].id] || 0) > 0));
    const skipped = rows.length - toWrite.length;
    if (skipped > 0) alert(`${skipped} giorni hanno gia risultati degli atleti e non vengono sovrascritti.`);
    for (const r of toWrite) {
      if (workouts[r.date]) await logRevision("overwrite", workouts[r.date], { title: r.title, blocks: r.blocks });
    }
    if (toWrite.length === 0) return;

    await supabase.from("group_workouts").upsert(toWrite, { onConflict: "group_id,date" });
    setOpenMenu(null);
    flashBanner(`Modello "${tpl.name}" applicato a questa settimana.`);
    loadWeek();
  }

  function goToday() {
    const todayWeek = startOfWeek(new Date());
    setWeekStart(todayWeek);
    setSelectedDate(todayIso);
    setDetailsOpen(true);
  }

  function openNewSession() {
    const target = days.find((d) => d.iso === selectedDate)?.iso || days.find((d) => d.iso === todayIso)?.iso || days[0].iso;
    setEditingDate(target);
  }

  return (
    <div>
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_1.25fr_1fr] gap-3 mb-3">
        <div className="bg-[#F1F0EA] rounded-2xl p-5 flex flex-col items-center text-center">
          <div className="w-10 h-10 rounded-xl bg-white flex items-center justify-center mb-2 text-gray-700">
            <IconLibrary className="w-5 h-5" />
          </div>
          <p className="text-lg font-semibold mb-3">Library</p>
          <div className="flex gap-2 w-full">
            <button
              onClick={() => setLibraryTab("programmi")}
              className={`flex-1 rounded-full px-3 py-2 text-xs font-medium ${
                libraryTab === "programmi" ? "bg-brand text-brand-dark" : "bg-white text-gray-600"
              }`}
            >
              Programmi
            </button>
            <button
              onClick={() => setLibraryTab("templates")}
              className={`flex-1 rounded-full px-3 py-2 text-xs font-medium ${
                libraryTab === "templates" ? "bg-brand text-brand-dark" : "bg-white text-gray-600"
              }`}
            >
              Templates
            </button>
          </div>
          <div className="flex items-center gap-2 w-full mt-3">
            <button
              onClick={goToday}
              className="bg-white rounded-full px-3 py-2 text-xs text-gray-700 hover:bg-gray-50"
            >
              Oggi
            </button>
            <button
              className="text-gray-500 hover:text-gray-800 text-sm"
              onClick={() => { const next = addDays(weekStart, -7); setWeekStart(next); setSelectedDate(getWeekDays(next)[0].iso); setDetailsOpen(true); }}
              aria-label="Settimana precedente"
            >
              ←
            </button>
            <span className="flex-1 text-center text-xs font-medium text-gray-600">
              {days[0].dayNumber}/{days[0].month} – {days[6].dayNumber}/{days[6].month}
            </span>
            <button
              className="text-gray-500 hover:text-gray-800 text-sm"
              onClick={() => { const next = addDays(weekStart, 7); setWeekStart(next); setSelectedDate(getWeekDays(next)[0].iso); setDetailsOpen(true); }}
              aria-label="Settimana successiva"
            >
              →
            </button>
            <IconGrid className="w-4 h-4 text-gray-300" />
            <IconList className="w-4 h-4 text-gray-700" />
          </div>
        </div>

        <div className="bg-[#15171D] rounded-2xl p-5 text-white flex flex-col justify-between">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 mb-2">
                <IconInfinity className="w-5 h-5" />
                <p className="text-xl font-semibold">{groupName}</p>
              </div>
              <div className="flex items-center gap-1 text-xs text-white/50">
                <IconUsers className="w-3.5 h-3.5" />
                {memberCount === null ? "…" : memberCount} iscritti
              </div>
            </div>
            <div className="flex items-center gap-2 pl-4 border-l border-white/10 text-right">
              <div>
                <p className="text-sm font-semibold">{trainerName}</p>
                <p className="text-xs text-white/50">Coach</p>
              </div>
              <div className="w-9 h-9 rounded-full bg-white/10 flex items-center justify-center text-xs font-semibold shrink-0">
                {initials(trainerName)}
              </div>
            </div>
          </div>
          <div className="flex items-center justify-between mt-4">
            <Link href="/trainer/calendario" className="text-xs text-white/60 hover:text-white underline">
              ← Torna ai gruppi
            </Link>
            <div className="flex items-center gap-2">
              <button className="w-8 h-8 rounded-full bg-white/90 flex items-center justify-center text-gray-700 hover:bg-white">
                <IconChat className="w-4 h-4" />
              </button>
              <button className="w-8 h-8 rounded-full bg-white/90 flex items-center justify-center text-gray-700 hover:bg-white">
                <IconShare className="w-4 h-4" />
              </button>
              <button className="w-8 h-8 rounded-full bg-brand flex items-center justify-center text-brand-dark">
                <IconSettings className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        <div className="bg-[#F1F0EA] rounded-2xl p-5 flex flex-col items-center text-center">
          <div className="w-10 h-10 rounded-xl bg-white flex items-center justify-center mb-2 text-gray-700">
            <IconEdit className="w-5 h-5" />
          </div>
          <p className="text-lg font-semibold mb-3">Action</p>
          {clipboard && (
            <div className="w-full flex items-center justify-between bg-brand/10 text-brand-dark text-[11px] rounded-full px-3 py-1.5 mb-2">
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
          <button
            onClick={openNewSession}
            className="w-full bg-brand text-brand-dark rounded-full px-3 py-2.5 text-sm font-medium mb-2"
          >
            + Sessione
          </button>
          <div className="flex gap-2 w-full">
            <div className="relative flex-1">
              <button
                onClick={() => setOpenMenu(openMenu === "template" ? null : "template")}
                className="w-full bg-white rounded-full px-3 py-2 text-xs text-gray-700 hover:bg-gray-50"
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
            <div className="relative flex-1">
              <button
                onClick={() => setOpenMenu(openMenu === "copy" ? null : "copy")}
                className="w-full bg-white rounded-full px-3 py-2 text-xs text-gray-700 hover:bg-gray-50"
              >
                Settimana della copia ▾
              </button>
              {openMenu === "copy" && (
                <div className="absolute z-10 mt-1 w-52 bg-white rounded-xl shadow-lg border border-gray-100 overflow-hidden text-left">
                  {[1, 2, 3, 4].map((n) => (
                    <button
                      key={n}
                      onClick={() => copyWeekFrom(n)}
                      className="w-full text-left px-4 py-2.5 text-xs hover:bg-gray-50 border-b border-gray-100 last:border-b-0"
                    >
                      {n === 1 ? "Settimana precedente" : `${n} settimane fa`}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {banner && (
        <div className="bg-green-50 text-green-800 text-xs rounded-xl px-4 py-2.5 mb-3">✓ {banner}</div>
      )}

      {loading ? (
        <p className="text-gray-400 text-sm">Caricamento…</p>
      ) : (
        <div className="grid gap-4 2xl:grid-cols-[minmax(0,1fr)_380px]">
          <section className="min-w-0 rounded-3xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 px-1">
              <div><p className="text-xs font-bold uppercase tracking-wide text-lime-700">Settimana gruppo</p><h2 className="text-lg font-bold text-slate-900">Allenamenti di {groupName}</h2></div>
              <button type="button" onClick={() => setAssistantOpen(true)} className="rounded-xl bg-lime-400 px-3 py-2 text-xs font-bold text-slate-950 shadow-sm hover:bg-lime-300">✦ Assistente programmazione</button>
              <button type="button" aria-expanded={detailsOpen} aria-controls="group-day-details" onClick={() => setDetailsOpen((open) => !open)} className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 xl:hidden">{detailsOpen ? "Nascondi dettagli" : "Dettagli giorno"}</button>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
              {days.map((day, i) => {
                const w = workouts[day.iso];
                const active = selectedDate === day.iso;
                const isToday = day.iso === todayIso;
                const tone = w ? DOMAINS[domainFromActivity(w.activity_type)].light : "border-slate-200 bg-white";
                return <button key={day.iso} type="button" aria-pressed={active} onClick={() => { setSelectedDate(day.iso); setDetailsOpen(true); }} className={`min-h-[180px] rounded-2xl border p-2.5 text-left transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-500 ${active ? "border-lime-400 bg-lime-50 ring-2 ring-lime-400" : "border-slate-200 bg-slate-50/70"}`}>
                  <div className="mb-2 flex items-center justify-between"><span className="text-[11px] font-bold uppercase text-slate-500">{day.label}</span><span className={`grid h-8 w-8 place-items-center rounded-xl text-sm font-bold ${active || isToday ? "bg-lime-400 text-slate-950" : "bg-white text-slate-700"}`}>{day.dayNumber}</span></div>
                  {w ? <div className={`min-h-[130px] rounded-xl border p-2 ${tone}`}><span className="mb-1 inline-block max-w-full truncate rounded-full bg-white/80 px-2 py-1 text-[9px] font-bold text-slate-600">{w.activity_type || "Allenamento"}</span><span className="block line-clamp-2 text-sm font-bold leading-tight text-slate-900">{w.title}</span><CellSummary blocks={w.blocks} /></div> : <div className="flex min-h-[130px] flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white text-slate-400"><span className="text-2xl">+</span><span className="text-[10px] font-semibold">Aggiungi sessione</span>{clipboard && <span className="mt-1 text-[9px] text-lime-700">Incolla sessione</span>}</div>}
                </button>;
              })}
            </div>
          </section>
          {(() => { const day = days.find((d) => d.iso === selectedDate) || days[0]; const w = workouts[day.iso]; return <aside id="group-day-details" className={`rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 ${detailsOpen ? "" : "hidden xl:block"}`}><div className="mb-4 flex items-start justify-between border-b border-slate-100 pb-4"><div><p className="text-xs font-bold uppercase tracking-wide text-slate-500">{day.label}</p><h2 className="text-2xl font-bold text-slate-900">{day.dayNumber}/{day.month}</h2></div><button type="button" onClick={() => setEditingDate(day.iso)} className="rounded-xl bg-lime-400 px-3 py-2 text-sm font-bold text-slate-950">{w ? "Modifica" : "+ Sessione"}</button></div>
            {w ? <><div className="mb-4 flex items-center gap-3"><div className="grid h-12 w-12 place-items-center rounded-2xl bg-violet-100 text-xl">✣</div><div className="min-w-0 flex-1"><h3 className="truncate text-xl font-bold">{w.title}</h3><p className="text-sm text-slate-500">{w.activity_type || "Allenamento di gruppo"}</p></div><button type="button" onClick={() => copySessionToClipboard(w)} title="Copia sessione" aria-label="Copia sessione" className="rounded-xl border border-slate-200 p-2"><IconCopy className="h-4 w-4" /></button><button type="button" onClick={() => deleteDay(day)} title="Elimina sessione" aria-label="Elimina sessione" className="rounded-xl border border-slate-200 p-2 text-red-600"><IconTrash className="h-4 w-4" /></button></div><SessionPanelBody title={w.title} activity={w.activity_type} blocks={w.blocks} /><div className="mt-3 flex flex-wrap gap-2"><Link href={`/trainer/tabellone/${day.iso}?g=${w.id}`} className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600">🏆 Tabellone</Link></div></> : <div className="flex min-h-64 flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-5 text-center"><span className="mb-2 grid h-12 w-12 place-items-center rounded-2xl bg-lime-100 text-2xl text-lime-700">+</span><h3 className="font-bold">Nessuna sessione</h3><p className="mt-1 text-sm text-slate-500">Aggiungi un allenamento di gruppo per questo giorno.</p><button type="button" onClick={() => setEditingDate(day.iso)} className="mt-4 rounded-xl bg-lime-400 px-4 py-2.5 text-sm font-bold">Crea allenamento</button></div>}</aside>; })()}
        </div>
      )}

      <GroupDayInsights
        key={`${groupId}-${selectedDate}-${workouts[selectedDate]?.id ?? "none"}`}
        groupId={groupId}
        workout={workouts[selectedDate] ? { id: workouts[selectedDate].id, date: selectedDate, title: workouts[selectedDate].title, blocks: workouts[selectedDate].blocks } : undefined}
      />

      {editingDate && (
        <WorkoutEditorPanel
          date={editingDate}
          contextLabel={`Programmazione gruppo · ${groupName}`}
          initial={
            assistantDraft?.date === editingDate
              ? assistantDraft.draft
              : workouts[editingDate]
              ? {
                  title: workouts[editingDate].title,
                  blocks: workouts[editingDate].blocks,
                  activityType: workouts[editingDate].activity_type,
                }
              : clipboard
              ? { title: clipboard.title, blocks: clipboard.blocks, activityType: clipboard.activityType }
              : { title: "", blocks: [], activityType: null }
          }
          onCancel={() => { setEditingDate(null); setAssistantDraft(null); }}
          onSave={handleSave}
          onDelete={workouts[editingDate] ? handleDelete : undefined}
          saving={saving}
        />
      )}

      {assistantOpen && <ProgramAssistantPanel
        groupId={groupId}
        trainerId={trainerId}
        clientName={groupName}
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
    </div>
  );
}
