"use client";

import { createElement as h, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { addDays, toISODate } from "@/lib/dates";
import {
  Block,
  ClientScores,
  TIMER_LABELS,
  scoreLabel,
  readClientScoreEntry,
  clientScoreKey,
  getBlockScores,
  displayScoreValue,
  formatAmrapValue,
  parseAmrapValue,
  getTimerSets,
  totalTimerSeconds,
  formatClock,
  htmlToLines,
  blockNoteKey,
  readBlockNote,
} from "@/lib/workoutTypes";
import { resolveExerciseLoad, resolveDescriptionLoads } from "@/lib/loadCalc";
import type { ExerciseRow } from "@/lib/exerciseModel";
import WorkoutTimer from "@/components/WorkoutTimer";
import ExerciseLogPanel from "@/components/ExerciseLogPanel";
import SessionFeedbackBox from "@/components/SessionFeedbackBox";
import { blockRef, forGroup, withExerciseLog, withSessionFeedback, type BlockRef, type ExerciseLog, type SessionFeedback } from "@/lib/exerciseLog";
import DayStrip from "@/components/DayStrip";
import { latestByExercise } from "@/lib/benchmarks";
import { unlockAudioContext } from "@/lib/audio";

// Rappresenta la scheda del giorno indipendentemente dal fatto che sia
// un allenamento individuale (workout_assignments) o un allenamento di
// gruppo/programma condiviso (group_workouts + group_workout_scores).
// Un allenamento individuale ha SEMPRE la precedenza su quello di gruppo.
type Source =
  | { kind: "individual"; assignmentId: string }
  | { kind: "group"; groupWorkoutId: string; groupId: string };

type ViewModel = {
  source: Source;
  title: string;
  blocks: Block[];
  completed: boolean;
  likedBy: string[];
  clientScores: ClientScores;
};

// Un punteggio storico trovato in una sessione passata, con la data in cui
// e' stato registrato: serve a mostrare "l'ultima volta" indipendentemente
// da quando e' stata quella sessione.
type HistoryEntry = { values: string[]; rx: boolean; date: string };

// Normalizza il nome esercizio per il confronto (case/spazi non contano).
function normalizeExerciseName(name: string | null | undefined) {
  return (name || "").trim().toLowerCase();
}

// Etichetta leggibile per "quando" e' stato registrato un punteggio storico,
// relativa al giorno della scheda che si sta guardando.
function relativeDateLabel(pastDate: string, referenceDate: string) {
  const diffDays = Math.round(
    (new Date(`${referenceDate}T00:00:00`).getTime() - new Date(`${pastDate}T00:00:00`).getTime()) / 86400000
  );
  if (diffDays <= 0) return "oggi";
  if (diffDays === 1) return "ieri";
  if (diffDays < 7) return `${diffDays} giorni fa`;
  if (diffDays === 7) return "la settimana scorsa";
  const weeks = Math.round(diffDays / 7);
  if (weeks <= 5) return `${weeks} settimane fa`;
  const d = new Date(`${pastDate}T00:00:00`);
  return d.toLocaleDateString("it-IT", { day: "numeric", month: "short" });
}

// Costruisce lo storico "ultimo valore per esercizio" a partire da un elenco
// di sessioni passate (dalla piu' recente alla piu' vecchia): per ogni
// blocco con un nome esercizio e per ogni suo punteggio, tiene solo la
// prima occorrenza trovata (= la piu' recente) con un valore compilato.
function buildExerciseHistory(
  rows: { date: string; blocks: Block[]; client_scores: ClientScores }[]
): Record<string, HistoryEntry> {
  const history: Record<string, HistoryEntry> = {};
  for (const row of rows) {
    const rowBlocks = row.blocks || [];
    rowBlocks.forEach((rb, rbi) => {
      const name = normalizeExerciseName(rb.exerciseName);
      if (!name) return;
      const rowScores = getBlockScores(rb);
      rowScores.forEach((_, rsi) => {
        const key = `${name}__${rsi}`;
        if (history[key]) return;
        const entry = readClientScoreEntry(row.client_scores, rbi, rsi);
        if (entry && entry.values.some((v) => v.trim() !== "")) {
          history[key] = { values: entry.values, rx: entry.rx, date: row.date };
        }
      });
    });
  }
  return history;
}

// Serie, ripetizioni e recupero letti dalla descrizione del blocco
// ("Squat" / "4x10 rep" / "60 sec recupero"). Servono a mostrare un riepilogo
// chiaro in cima al blocco e a far partire il timer di recupero.
function exerciseInfo(description: string): { sets: string; reps: string; rest: number } {
  const lines = htmlToLines(description);
  let sets = "";
  let reps = "";
  let rest = 0;
  for (const line of lines) {
    const m = line.match(/(\d+)\s*[x×]\s*(\d+(?:\s*[-–]\s*\d+)?)/i);
    if (m && !sets) {
      sets = m[1];
      reps = m[2].replace(/\s+/g, "");
    }
    const r =
      line.match(/(\d+)(?:\s*[-–]\s*(\d+))?\s*(sec|secondi|min|minuti|s|')\s*(?:di\s*)?(?:recupero|rec)\b/i) ||
      line.match(/\b(?:recupero|rec)\b\.?\s*(?:di\s*)?(\d+)(?:\s*[-–]\s*(\d+))?\s*(sec|secondi|min|minuti|s|')/i);
    if (r && !rest) {
      const value = Number(r[2] || r[1]);
      const unit = r[3].toLowerCase();
      rest = unit.startsWith("m") || unit === "'" ? value * 60 : value;
    }
  }
  return { sets, reps, rest };
}

export default function AllenamentoGiorno({
  clientId,
  profileId,
  trainerName,
  date,
  dateLabel,
}: {
  clientId: string;
  profileId: string;
  trainerName: string;
  date: string;
  dateLabel: string;
}) {
  const supabase = createClient();
  const [vm, setVm] = useState<ViewModel | null>(null);
  const [prevScores, setPrevScores] = useState<ClientScores | null>(null);
  const [prevDate, setPrevDate] = useState<string | null>(null);
  // Storico per esercizio (chiave: nome esercizio normalizzato + indice
  // punteggio): trova "l'ultima volta" anche quando non e' stata esattamente
  // 7 giorni fa o quando l'ordine dei blocchi e' cambiato rispetto a prima.
  const [exerciseHistory, setExerciseHistory] = useState<Record<string, HistoryEntry>>({});
  const [loading, setLoading] = useState(true);
  const [openBlocks, setOpenBlocks] = useState<Record<number, boolean>>({});
  const [openTimers, setOpenTimers] = useState<Record<number, boolean>>({});
  const [editing, setEditing] = useState<{ block: number; score: number } | null>(null);
  const [draftValues, setDraftValues] = useState<string[]>([""]);
  const [draftRx, setDraftRx] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [maxes, setMaxes] = useState<{ exercise_name: string; value_kg: number; recorded_at: string }[]>([]);
  // Nota libera (facoltativa) per blocco: bozza in corso di modifica e
  // quale blocco ha la nota aperta in edit in questo momento.
  const [noteDrafts, setNoteDrafts] = useState<Record<number, string>>({});
  const [editingNote, setEditingNote] = useState<number | null>(null);
  const [savingNote, setSavingNote] = useState(false);
  // Timer di recupero tra una serie e l'altra (parte dal tasto ✓ della serie).
  const [restEnd, setRestEnd] = useState<number | null>(null);
  const [restLeft, setRestLeft] = useState(0);
  const [restLabel, setRestLabel] = useState("");
  const [doneSets, setDoneSets] = useState<Record<string, boolean>>({});
  const audioRef = useRef<AudioContext | null>(null);
  const autoEditedFor = useRef<string>("");
  const [fatigue, setFatigue] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);

    // 1) Un allenamento individuale ha sempre la precedenza.
    const { data: assignment } = await supabase
      .from("workout_assignments")
      .select("*")
      .eq("client_id", clientId)
      .eq("date", date)
      .maybeSingle();

    if (assignment) {
      setVm({
        source: { kind: "individual", assignmentId: assignment.id },
        title: assignment.title,
        blocks: assignment.blocks || [],
        completed: assignment.completed,
        likedBy: assignment.liked_by || [],
        clientScores: assignment.client_scores || {},
      });
      setFatigue(assignment.fatigue ?? null);

      const weekAgo = toISODate(addDays(new Date(`${date}T00:00:00`), -7));
      setPrevDate(weekAgo);
      const { data: prevData } = await supabase
        .from("workout_assignments")
        .select("client_scores")
        .eq("client_id", clientId)
        .eq("date", weekAgo)
        .maybeSingle();
      setPrevScores((prevData?.client_scores as ClientScores | null) || null);

      // Storico per esercizio: guarda le sessioni individuali passate del
      // cliente (non solo quella di esattamente 7 giorni fa) e trova, per
      // ogni esercizio, l'ultimo punteggio registrato prima di oggi.
      const { data: historyRows } = await supabase
        .from("workout_assignments")
        .select("date, blocks, client_scores")
        .eq("client_id", clientId)
        .lt("date", date)
        .order("date", { ascending: false })
        .limit(40);
      setExerciseHistory(buildExerciseHistory(historyRows || []));

      setLoading(false);
      return;
    }

    // 2) Nessun allenamento individuale: controlla se il cliente segue un
    // gruppo con un allenamento condiviso per questo giorno.
    const { data: memberships } = await supabase
      .from("group_members")
      .select("group_id")
      .eq("client_id", clientId);

    const groupIds = (memberships || []).map((m) => m.group_id);

    if (groupIds.length > 0) {
      const { data: groupWorkout } = await supabase
        .from("group_workouts")
        .select("*")
        .in("group_id", groupIds)
        .eq("date", date)
        .order("created_at", { ascending: true })
        .limit(1)
        .maybeSingle();

      if (groupWorkout) {
        const { data: scoreRow } = await supabase
          .from("group_workout_scores")
          .select("*")
          .eq("group_workout_id", groupWorkout.id)
          .eq("client_id", clientId)
          .maybeSingle();

        setVm({
          source: {
            kind: "group",
            groupWorkoutId: groupWorkout.id,
            groupId: groupWorkout.group_id,
          },
          title: groupWorkout.title,
          blocks: groupWorkout.blocks || [],
          completed: scoreRow?.completed || false,
          likedBy: groupWorkout.liked_by || [],
          clientScores: scoreRow?.client_scores || {},
        });
        setFatigue(scoreRow?.fatigue ?? null);

        const weekAgo = toISODate(addDays(new Date(`${date}T00:00:00`), -7));
        setPrevDate(weekAgo);
        const { data: prevGroupWorkout } = await supabase
          .from("group_workouts")
          .select("id")
          .eq("group_id", groupWorkout.group_id)
          .eq("date", weekAgo)
          .maybeSingle();

        if (prevGroupWorkout) {
          const { data: prevScoreRow } = await supabase
            .from("group_workout_scores")
            .select("client_scores")
            .eq("group_workout_id", prevGroupWorkout.id)
            .eq("client_id", clientId)
            .maybeSingle();
          setPrevScores((prevScoreRow?.client_scores as ClientScores | null) || null);
        } else {
          setPrevScores(null);
        }

        // Storico per esercizio sulle sessioni di gruppo passate dello
        // stesso gruppo, con i punteggi di questo cliente.
        const { data: pastGroupWorkouts } = await supabase
          .from("group_workouts")
          .select("id, date, blocks")
          .eq("group_id", groupWorkout.group_id)
          .lt("date", date)
          .order("date", { ascending: false })
          .limit(40);

        const pastIds = (pastGroupWorkouts || []).map((g) => g.id);
        let pastScoresById = new Map<string, ClientScores>();
        if (pastIds.length > 0) {
          const { data: pastScoreRows } = await supabase
            .from("group_workout_scores")
            .select("group_workout_id, client_scores")
            .eq("client_id", clientId)
            .in("group_workout_id", pastIds);
          pastScoresById = new Map(
            (pastScoreRows || []).map((r) => [r.group_workout_id as string, r.client_scores as ClientScores])
          );
        }
        const historyRows = (pastGroupWorkouts || []).map((g) => ({
          date: g.date as string,
          blocks: g.blocks as Block[],
          client_scores: pastScoresById.get(g.id as string) || {},
        }));
        setExerciseHistory(buildExerciseHistory(historyRows));

        setLoading(false);
        return;
      }
    }

    // 3) Nessun allenamento individuale né di gruppo per oggi.
    setVm(null);
    setPrevScores(null);
    setPrevDate(null);
    setExerciseHistory({});
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId, date]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    async function loadMaxes() {
      const { data } = await supabase
        .from("client_maxes")
        .select("exercise_name, value_kg, recorded_at")
        .eq("client_id", clientId)
        .not("value_kg", "is", null);
      setMaxes(latestByExercise(data || []));
    }
    loadMaxes();
  }, [clientId]);

  // Apre da solo l'inserimento delle serie per il primo punteggio "peso" del
  // blocco, cosi il cliente vede subito le serie senza dover premere nulla.
  function autoEdit(index: number) {
    const b = vm?.blocks[index];
    if (!b) return;
    const sc = getBlockScores(b);
    const existing = readClientScoreEntry(vm?.clientScores, index, 0);
    const hasValues = !!existing && existing.values.some((v) => v.trim() !== "");
    if (sc[0] && sc[0].type === "peso" && !hasValues) {
      startEditScore(index, 0);
    }
  }

  useEffect(() => {
    if (vm && autoEditedFor.current !== date) {
      autoEditedFor.current = date;
      autoEdit(0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vm]);

  useEffect(() => {
    if (restEnd === null) return;
    const tick = () => {
      const left = Math.max(0, Math.ceil((restEnd - Date.now()) / 1000));
      setRestLeft(left);
      if (left <= 0) {
        setRestEnd(null);
        try {
          navigator.vibrate?.([250, 100, 250]);
        } catch {}
        playBeep();
      }
    };
    tick();
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restEnd]);

  function playBeep() {
    const ctx = audioRef.current;
    if (!ctx) return;
    try {
      for (let k = 0; k < 3; k++) {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.frequency.value = 880;
        g.gain.value = 0.2;
        o.connect(g);
        g.connect(ctx.destination);
        const t = ctx.currentTime + k * 0.3;
        o.start(t);
        o.stop(t + 0.15);
      }
    } catch {}
  }

  function startRest(seconds: number, label: string) {
    unlockAudioContext();
    try {
      const Ctx = window.AudioContext || (window as any).webkitAudioContext;
      if (!audioRef.current && Ctx) audioRef.current = new Ctx();
      audioRef.current?.resume();
    } catch {}
    setRestLabel(label);
    setRestEnd(Date.now() + seconds * 1000);
  }

  // Tasto ✓ di una serie: la segna fatta, salva subito i pesi gia' scritti e
  // fa partire il recupero. All'ultima serie chiude e salva tutto.
  async function markSetDone(blockIndex: number, scoreIndex: number, setIdx: number, sets: number, rest: number) {
    const key = `${blockIndex}-${scoreIndex}-${setIdx}`;
    const wasDone = !!doneSets[key];
    if (!wasDone && !(draftValues[setIdx] || "").trim()) {
      setSaveError("Scrivi il peso di questa serie prima di segnarla fatta.");
      return;
    }
    setSaveError(null);
    setDoneSets((prev) => ({ ...prev, [key]: !wasDone }));
    if (wasDone) return;
    if (setIdx >= sets - 1) {
      setRestEnd(null);
      await saveScore(blockIndex, scoreIndex);
      return;
    }
    persistScore(blockIndex, scoreIndex, draftValues, draftRx);
    if (rest > 0) startRest(rest, `Serie ${setIdx + 1} fatta`);
  }

  // Carichi in kg calcolati sul massimale PERSONALE dell'atleta che sta guardando la scheda
  // (anche quando la prescrizione e' condivisa con il gruppo). Prima le righe strutturate
  // (esercizio + %), poi, in mancanza, le righe di testo libero con una percentuale.
  function computeMaxLines(b: { description: string; meta?: { exercises?: ExerciseRow[] } }) {
    if (maxes.length === 0) return [];
    const structured = (b.meta?.exercises || [])
      .map((r) => resolveExerciseLoad(r, maxes))
      .filter((x): x is NonNullable<typeof x> => x !== null);
    if (structured.length > 0) return structured;
    return resolveDescriptionLoads(htmlToLines(b.description), maxes);
  }

  // Test 1RM: l'atleta ha registrato un carico massimale nel blocco -> puo' salvarlo come nuovo
  // massimale personale (nuova riga in client_maxes: lo storico dei massimali resta intatto).
  const [savedTests, setSavedTests] = useState<Record<string, boolean>>({});
  async function saveTestMax(key: string, exerciseName: string, kg: number) {
    const { error } = await supabase.from("client_maxes").insert({ client_id: clientId, exercise_name: exerciseName, value_kg: kg });
    if (error) {
      setSaveError("Non sono riuscito a salvare il massimale: " + error.message);
      return;
    }
    setSavedTests((prev) => ({ ...prev, [key]: true }));
    setMaxes((prev) => [...prev, { exercise_name: exerciseName, value_kg: kg, recorded_at: new Date().toISOString() }]);
  }

  function testMaxCandidates(b: { meta?: { exercises?: ExerciseRow[] } }, blockIndex: number) {
    const rows = (b.meta?.exercises || []).filter((r) => r.scheme === "test1rm" && r.name.trim());
    if (rows.length === 0) return [];
    const entry = readClientScoreEntry(vm?.clientScores, blockIndex, 0);
    const nums = (entry?.values || []).map((v) => Number(String(v).replace(",", "."))).filter((n) => Number.isFinite(n) && n > 0);
    if (nums.length === 0) return [];
    const best = Math.max(...nums);
    return rows.map((r) => ({ key: `${blockIndex}:${r.id}`, name: r.name.trim(), kg: best }));
  }

  function isBlockOpen(index: number) {
    return openBlocks[index] ?? index === 0;
  }

  function toggleBlock(index: number) {
    const willOpen = !isBlockOpen(index);
    setOpenBlocks((prev) => ({ ...prev, [index]: willOpen }));
    if (willOpen) autoEdit(index);
  }

  function toggleTimer(index: number) {
    // Sblocca l'AudioContext condiviso qui: questo click e' un gesture
    // reale, e il timer che sta per aprirsi parte con autoStart (senza mai
    // passare dal tasto "Avvia" interno, l'unico altro punto che lo sblocca).
    unlockAudioContext();
    setOpenTimers((prev) => ({ ...prev, [index]: !prev[index] }));
  }

  async function toggleLike() {
    if (!vm) return;
    const already = vm.likedBy.includes(profileId);
    const nextLiked = already
      ? vm.likedBy.filter((id) => id !== profileId)
      : [...vm.likedBy, profileId];
    setVm({ ...vm, likedBy: nextLiked });

    if (vm.source.kind === "individual") {
      await supabase
        .from("workout_assignments")
        .update({ liked_by: nextLiked })
        .eq("id", vm.source.assignmentId);
    } else {
      await supabase
        .from("group_workouts")
        .update({ liked_by: nextLiked })
        .eq("id", vm.source.groupWorkoutId);
    }
  }

  async function toggleCompleted() {
    if (!vm) return;
    const nextCompleted = !vm.completed;
    setVm({ ...vm, completed: nextCompleted });

    if (vm.source.kind === "individual") {
      await supabase
        .from("workout_assignments")
        .update({
          completed: nextCompleted,
          completed_at: nextCompleted ? new Date().toISOString() : null,
        })
        .eq("id", vm.source.assignmentId);
    } else {
      await supabase.from("group_workout_scores").upsert(
        {
          group_workout_id: vm.source.groupWorkoutId,
          client_id: clientId,
          completed: nextCompleted,
          completed_at: nextCompleted ? new Date().toISOString() : null,
          client_scores: vm.clientScores,
        },
        { onConflict: "group_workout_id,client_id" }
      );
    }
    if (nextCompleted) {
      fetch("/api/notifications/workout-completed", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: vm.source.kind, workoutId: vm.source.kind === "individual" ? vm.source.assignmentId : vm.source.groupWorkoutId }),
      }).catch(() => {});
    }
  }

  async function saveFatigue(value: number) {
    if (!vm) return;
    const next = fatigue === value ? null : value;
    setFatigue(next);
    if (vm.source.kind === "individual") {
      await supabase.from("workout_assignments").update({ fatigue: next }).eq("id", vm.source.assignmentId);
    } else {
      await supabase.from("group_workout_scores").upsert(
        {
          group_workout_id: vm.source.groupWorkoutId,
          client_id: clientId,
          completed: vm.completed,
          client_scores: vm.clientScores,
          fatigue: next,
        },
        { onConflict: "group_workout_id,client_id" }
      );
    }
  }

  function startEditScore(blockIndex: number, scoreIndex: number) {
    const score = getBlockScores(vm?.blocks[blockIndex] as Block)[scoreIndex];
    const sets = Math.max(1, score?.sets ?? 1);
    const existing = readClientScoreEntry(vm?.clientScores, blockIndex, scoreIndex);
    const values = Array.from({ length: sets }, (_, i) => existing?.values[i] || "");
    setDraftValues(values);
    setDraftRx(existing?.rx ?? true);
    setEditing({ block: blockIndex, score: scoreIndex });
    setOpenBlocks((prev) => ({ ...prev, [blockIndex]: true }));
    setSaveError(null);
  }

  function updateDraftValue(setIndex: number, value: string) {
    setDraftValues((prev) => prev.map((v, i) => (i === setIndex ? value : v)));
  }

  // Scrittura diretta del valore (tastierino numerico). Le serie successive
  // ancora vuote, o uguali al valore precedente di questa serie, si
  // aggiornano da sole: basta digitare il peso una volta.
  function typeDraftValue(setIndex: number, value: string) {
    if (value !== "" && !/^\d*\.?\d*$/.test(value)) return;
    setDraftValues((prev) => {
      const old = prev[setIndex] || "";
      return prev.map((v, i) => {
        if (i === setIndex) return value;
        if (i > setIndex && (v === "" || v === old)) return value;
        return v;
      });
    });
  }

  // Incrementa/decrementa il valore numerico di una serie (usato dagli
  // stepper +/- per i punteggi di tipo peso e ripetizioni), partendo da 0
  // se la serie non ha ancora un valore inserito.
  // Precompila tutte le serie con i valori della settimana scorsa: un tap
  // solo per chi ripete lo stesso carico, invece di doverlo ricordare e
  // riscrivere da zero.
  function useSameAsLastTime(prevEntry: { values: string[]; rx: boolean }, sets: number) {
    setDraftValues(Array.from({ length: sets }, (_, i) => prevEntry.values[i] || ""));
    setDraftRx(prevEntry.rx);
    setSaveError(null);
  }

  // Scrive il punteggio sul database (individuale o di gruppo). Usata sia
  // dal salvataggio manuale dell'atleta sia dal salvataggio automatico a
  // fine AMRAP, cosi la logica di scrittura resta in un solo posto.
  async function persistScore(blockIndex: number, scoreIndex: number, values: string[], rx: boolean) {
    if (!vm) return;
    const nextScores: ClientScores = {
      ...vm.clientScores,
      [clientScoreKey(blockIndex, scoreIndex)]: { values: values.map((v) => v.trim()), rx },
    };
    setVm({ ...vm, clientScores: nextScores });

    if (vm.source.kind === "individual") {
      await supabase
        .from("workout_assignments")
        .update({ client_scores: nextScores })
        .eq("id", vm.source.assignmentId);
    } else {
      await supabase.from("group_workout_scores").upsert(
        {
          group_workout_id: vm.source.groupWorkoutId,
          client_id: clientId,
          client_scores: nextScores,
          completed: vm.completed,
        },
        { onConflict: "group_workout_id,client_id" }
      );
    }
  }

  // Scrive (o cancella, se vuota) la nota libera del cliente per un blocco,
  // riusando la stessa colonna client_scores (nessuna nuova tabella/colonna).
  async function persistNote(blockIndex: number, text: string) {
    if (!vm) return;
    const nextScores: ClientScores = { ...vm.clientScores };
    const key = blockNoteKey(blockIndex);
    if (text) {
      nextScores[key] = text;
    } else {
      delete nextScores[key];
    }
    setVm({ ...vm, clientScores: nextScores });

    if (vm.source.kind === "individual") {
      await supabase
        .from("workout_assignments")
        .update({ client_scores: nextScores })
        .eq("id", vm.source.assignmentId);
    } else {
      await supabase.from("group_workout_scores").upsert(
        {
          group_workout_id: vm.source.groupWorkoutId,
          client_id: clientId,
          client_scores: nextScores,
          completed: vm.completed,
        },
        { onConflict: "group_workout_id,client_id" }
      );
    }
  }

  // Registrazione per esercizio (serie, carichi, tempi, RPE): stessa colonna client_scores, chiave "x{blocco}:{id}".
  // Lancia in caso di errore del database, cosi' il pannello mostra "riprova" invece di far credere che sia salvato.
  // Scrittura comune di client_scores (individuale: workout_assignments; gruppo: group_workout_scores). Solo colonne gia' consentite all'atleta.
  async function writeScores(nextScores: ClientScores) {
    if (!vm) return;
    let error: { message: string } | null = null;
    if (vm.source.kind === "individual") {
      ({ error } = await supabase.from("workout_assignments").update({ client_scores: nextScores }).eq("id", vm.source.assignmentId));
    } else {
      ({ error } = await supabase.from("group_workout_scores").upsert(
        { group_workout_id: vm.source.groupWorkoutId, client_id: clientId, client_scores: nextScores, completed: vm.completed },
        { onConflict: "group_workout_id,client_id" }
      ));
    }
    if (error) throw new Error(error.message);
    setVm({ ...vm, clientScores: nextScores });
  }

  async function persistSessionFeedback(fb: SessionFeedback | null) {
    if (!vm) return;
    // Gruppo: i compagni leggono i punteggi del gruppo, quindi il testo libero non viene salvato (solo l'umore).
    const safe = vm.source.kind === "group" ? forGroup.feedback(fb) : fb;
    await writeScores(withSessionFeedback(vm.clientScores as unknown as Record<string, unknown>, safe) as unknown as ClientScores);
  }

  async function persistExerciseLog(blockIndex: BlockRef, exerciseId: string, rawLog: ExerciseLog | null) {
    if (!vm) return;
    // Gruppo: la nota per esercizio non viene salvata (privacy verso i compagni di gruppo).
    const log = vm.source.kind === "group" ? forGroup.exerciseLog(rawLog) : rawLog;
    await writeScores(withExerciseLog(vm.clientScores as unknown as Record<string, unknown>, blockIndex, exerciseId, log) as unknown as ClientScores);
  }

  function startEditNote(blockIndex: number) {
    const existing = readBlockNote(vm?.clientScores, blockIndex);
    setNoteDrafts((prev) => ({ ...prev, [blockIndex]: existing }));
    setEditingNote(blockIndex);
  }

  async function saveNote(blockIndex: number) {
    const text = (noteDrafts[blockIndex] ?? "").trim();
    setSavingNote(true);
    await persistNote(blockIndex, text);
    setSavingNote(false);
    setEditingNote(null);
  }

  // Chiamata quando il timer AMRAP finisce (o viene fermato): somma i giri
  // registrati con il tasto "+" durante ogni set e precompila l'editor del
  // punteggio (il primo punteggio "amrap" del blocco). Salva subito i giri
  // sul database (non solo in bozza): se l'atleta non tocca "Salva" pensando
  // che il numero gia' visibile sia sufficiente, il punteggio non va
  // comunque perso.
  function applyTimerResult(blockIndex: number, roundsBySet: number[][]) {
    if (!vm) return;
    const block = vm.blocks[blockIndex];
    const scores = getBlockScores(block);
    const scoreIndex = scores.findIndex((s) => s.type === "amrap");
    if (scoreIndex === -1) return;
    const totalGiri = roundsBySet.reduce((sum, arr) => sum + arr.length, 0);
    if (totalGiri === 0) return;
    const sets = Math.max(1, scores[scoreIndex].sets ?? 1);
    const existing = readClientScoreEntry(vm.clientScores, blockIndex, scoreIndex);
    const values = Array.from({ length: sets }, (_, i) => existing?.values[i] || "");
    values[0] = formatAmrapValue(totalGiri, 0);
    const rx = existing?.rx ?? true;
    startEditScore(blockIndex, scoreIndex);
    setDraftValues(values);
    setDraftRx(rx);
    persistScore(blockIndex, scoreIndex, values, rx);
  }

  async function saveScore(blockIndex: number, scoreIndex: number) {
    if (!vm) return;
    if (draftValues.some((v) => v.trim() === "")) {
      setSaveError("Manca un valore: inserisci un numero per ogni serie prima di salvare.");
      return;
    }
    setSaveError(null);
    setSaving(true);
    await persistScore(blockIndex, scoreIndex, draftValues, draftRx);
    setSaving(false);
    setEditing(null);
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 text-gray-400 flex items-center justify-center">
        Caricamento…
      </div>
    );
  }

  const liked = !!vm?.likedBy.includes(profileId);
  const likeCount = vm?.likedBy.length || 0;
  const tabelloneHref =
    vm?.source.kind === "group"
      ? `/cliente/tabellone/${date}?g=${vm.source.groupWorkoutId}`
      : `/cliente/tabellone/${date}`;

  return (
    <div className="min-h-screen bg-gray-50 text-gray-900 pb-28">
      <div className="p-4 space-y-4 max-w-xl mx-auto">
        <Link href="/cliente" className="text-gray-500 text-sm inline-block">
          ← Torna al calendario
        </Link>

        <DayStrip clientId={clientId} date={date} />

        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1 bg-gray-100 text-gray-600 text-xs px-2.5 py-1 rounded-full">
            🌐 {trainerName}
          </span>
        </div>

        {!vm ? (
          <div className="card text-gray-500">
            <p className="text-lg font-semibold text-gray-900 mb-1">{dateLabel}</p>
            Giorno di riposo / nessuna scheda assegnata.
          </div>
        ) : (
          <>
            <div>
              <h1 className="text-3xl font-bold text-gray-900">{vm.title}</h1>
              <p className="text-gray-500 text-sm mt-1">{dateLabel}</p>
            </div>

            {vm.source.kind === "group" && (
              <>
            <button
              onClick={toggleLike}
              className="w-full text-left rounded-2xl px-5 py-4 text-white font-medium flex items-center justify-between"
              style={{
                background: "linear-gradient(90deg, #3b82f6, #d946ef)",
              }}
            >
              <span>
                {likeCount > 0
                  ? `${liked ? "❤️ Ti piace" : "🤍"} · ${likeCount} reazion${likeCount === 1 ? "e" : "i"}`
                  : "Siate i primi a reagire!"}
              </span>
              <span className="flex items-center gap-2">
                <span className="w-9 h-9 rounded-full bg-black/20 flex items-center justify-center">
                  {liked ? "❤️" : "🤍"}
                </span>
                <Link
                  href="/cliente/chat"
                  onClick={(e) => e.stopPropagation()}
                  className="w-9 h-9 rounded-full bg-black/20 flex items-center justify-center"
                >
                  💬
                </Link>
              </span>
            </button>

            <Link
              href={tabelloneHref}
              className="block rounded-2xl px-5 py-4 font-semibold flex items-center justify-between"
              style={{
                background: "linear-gradient(90deg, #84cc16, #a3e635)",
                color: "#0c1210",
              }}
            >
              <span>
                Tabellone
                <span className="block text-sm font-normal opacity-80">
                  Controllare la classifica e confrontarsi con altri atleti
                </span>
              </span>
              <span className="w-9 h-9 rounded-full bg-black/10 flex items-center justify-center text-white">
                →
              </span>
            </Link>

              </>
            )}

            <p className="text-xs uppercase tracking-wide text-gray-400 pt-2">
              ({vm.blocks.length}) blocchi · tocca per aprire
            </p>

            <div className="space-y-3">
              {vm.blocks.map((b, i) => {
                const scores = getBlockScores(b);
                const headerEntry = readClientScoreEntry(vm.clientScores, i, 0);
                const open = isBlockOpen(i);
                const existingNote = readBlockNote(vm.clientScores, i);
                const isEditingNote = editingNote === i;
                const info = exerciseInfo(b.description);
                return (
                  <div key={i} className="card">
                    <button
                      onClick={() => toggleBlock(i)}
                      className="w-full flex items-center justify-between text-left"
                    >
                      <span className="flex items-center gap-2 flex-wrap">
                        <span className="inline-block bg-gray-100 text-gray-700 text-sm px-3 py-1 rounded-full">
                          {b.type}
                        </span>
                        {b.exerciseName && (
                          <span className="text-sm font-semibold text-gray-700">{b.exerciseName}</span>
                        )}
                        {headerEntry && scores[0] && (
                          <span className="text-xs font-bold px-2 py-1 rounded-full bg-brand/30 text-brand-dark">
                            {headerEntry.rx ? "RX" : "SC"}{" "}
                            {displayScoreValue(headerEntry, scores[0].aggregation, scores[0].type)}
                            {scores.length > 1 ? " +" : ""}
                          </span>
                        )}
                        {existingNote && (
                          <span className="text-xs text-gray-400">💬</span>
                        )}
                      </span>
                      <span
                        className={`text-gray-400 transition-transform ${open ? "rotate-180" : ""}`}
                      >
                        ▾
                      </span>
                    </button>

                    {open && (
                      <div className="mt-3 space-y-3">
                        <div className="flex items-center justify-between text-sm text-gray-500">
                          {b.timer ? (
                            <span>
                              ⏱ {TIMER_LABELS[b.timer.type]} ·{" "}
                              {b.timer.noCap ? "cronometro libero" : formatClock(totalTimerSeconds(getTimerSets(b.timer)))}
                            </span>
                          ) : (
                            <span>⏱ Nessun cronometro</span>
                          )}
                          {b.timer && (
                            <button
                              onClick={() => toggleTimer(i)}
                              className="text-xs font-semibold px-3 py-1.5 rounded-full"
                              style={{ background: "#d4f547", color: "#0c1210" }}
                            >
                              {openTimers[i] ? "Nascondi" : "▶ Inizia"}
                            </button>
                          )}
                        </div>

                        {b.timer && openTimers[i] && (
                          <WorkoutTimer
                            timer={b.timer}
                            autoStart
                            onComplete={(roundsBySet) => applyTimerResult(i, roundsBySet)}
                          />
                        )}

                        {(info.sets || info.rest > 0) && (
                          <div className="flex flex-wrap gap-2">
                            {info.sets && (
                              <span className="text-sm font-semibold bg-gray-900 text-white rounded-full px-3 py-1">
                                {info.sets} serie × {info.reps} rep
                              </span>
                            )}
                            {info.rest > 0 && (
                              <button
                                type="button"
                                onClick={() => startRest(info.rest, "Recupero")}
                                className="text-sm font-semibold bg-gray-100 text-gray-700 rounded-full px-3 py-1"
                              >
                                ⏱ Recupero {info.rest >= 60 && info.rest % 60 === 0 ? `${info.rest / 60} min` : `${info.rest} s`} · avvia
                              </button>
                            )}
                          </div>
                        )}

                        <div
                          className="text-sm text-gray-600 [&_a]:text-brand-dark [&_a]:underline [&_ul]:list-disc [&_ul]:ml-5 [&_ol]:list-decimal [&_ol]:ml-5 [&_h1]:text-base [&_h1]:font-bold [&_h2]:text-sm [&_h2]:font-semibold"
                          dangerouslySetInnerHTML={{ __html: b.description }}
                        />

                        {computeMaxLines(b).map((m, mi) =>
                          h(
                            "div",
                            {
                              key: mi,
                              className: "flex items-center gap-2 bg-brand/10 border border-brand/30 rounded-xl px-3 py-2",
                            },
                            h("span", { className: "text-brand-dark" }, "🔢"),
                            h(
                              "span",
                              { className: "text-sm text-gray-700" },
                              m.exerciseName + " " + m.pct + "%: ",
                              h("span", { className: "font-semibold" }, m.kg + " kg"),
                              h("span", { className: "text-xs text-gray-400" }, " (sul tuo 1RM di " + m.maxKg + " kg)")
                            )
                          )
                        )}

                        {testMaxCandidates(b, i).map((t) => (
                          <div key={t.key} className="flex items-center gap-2 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 text-sm text-gray-700">
                            <span>🏁</span>
                            <span className="flex-1">Test 1RM {t.name}: {t.kg} kg</span>
                            {savedTests[t.key] ? (
                              <span className="text-xs font-semibold text-green-700">Salvato nei massimali</span>
                            ) : (
                              <button type="button" onClick={() => saveTestMax(t.key, t.name, t.kg)} className="rounded-lg bg-brand px-3 py-1 text-xs font-semibold text-brand-dark">
                                Salva come nuovo 1RM
                              </button>
                            )}
                          </div>
                        ))}

                        {computeMaxLines(b).length === 0 &&
                          htmlToLines(b.description).some((l) => /\d+(?:[.,]\d+)?\s*%/.test(l)) && (
                            <Link
                              href="/cliente/massimali"
                              className="flex items-center gap-2 bg-gray-100 rounded-xl px-3 py-2 text-sm text-gray-600"
                            >
                              <span>🔢</span>
                              <span className="flex-1">
                                Per vedere i kg della percentuale, salva il tuo massimale (1RM) di questo esercizio.
                              </span>
                              <span className="text-gray-400">→</span>
                            </Link>
                          )}

                        {b.rpe !== null && (
                          <span className="inline-block text-xs bg-gray-100 text-gray-700 rounded-full px-2 py-1">
                            RPE {b.rpe}
                          </span>
                        )}

                        {scores.map((score, si) => {
                          const scoreEntry = readClientScoreEntry(vm.clientScores, i, si);
                          const isEditingThis = editing?.block === i && editing?.score === si;
                          const sets = Math.max(1, score.sets ?? 1);
                          // Prima cerca nello storico per nome esercizio (funziona anche
                          // se l'ultima sessione non era esattamente 7 giorni fa o se i
                          // blocchi sono cambiati); se il blocco non ha un nome esercizio,
                          // usa il vecchio confronto con la scheda di 7 giorni fa.
                          const historyKey = `${normalizeExerciseName(b.exerciseName)}__${si}`;
                          const byName = b.exerciseName ? exerciseHistory[historyKey] : null;
                          const byWeekAgo = readClientScoreEntry(prevScores, i, si);
                          const prevEntry: HistoryEntry | null =
                            byName || (byWeekAgo && prevDate ? { ...byWeekAgo, date: prevDate } : null);
                          return (
                            <div key={si} className="pt-2 border-t border-gray-100">
                              <div className="flex items-center justify-between text-sm text-gray-500 mb-2">
                                <span>Punteggio{scores.length > 1 ? ` ${si + 1}` : ""}</span>
                                <span>{scoreLabel(score.type)}</span>
                              </div>

                              {prevEntry && !isEditingThis && (
                                <div className="flex items-center gap-2 bg-brand/10 border border-brand/30 rounded-xl px-3 py-2 mb-2">
                                  <span className="text-brand-dark">🕐</span>
                                  <span className="text-sm text-gray-700">
                                    {relativeDateLabel(prevEntry.date, date)}:{" "}
                                    <span className="font-semibold">
                                      {displayScoreValue(prevEntry, score.aggregation, score.type)}{" "}
                                      {prevEntry.rx ? "RX" : "SC"}
                                    </span>
                                  </span>
                                  {!scoreEntry && score.type !== "amrap" && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        persistScore(
                                          i,
                                          si,
                                          Array.from({ length: sets }, (_, k) => prevEntry.values[k] || prevEntry.values[0] || ""),
                                          prevEntry.rx
                                        )
                                      }
                                      className="ml-auto text-sm font-semibold px-3 py-1.5 rounded-full bg-brand text-brand-dark shrink-0"
                                    >
                                      ✓ Uguale
                                    </button>
                                  )}
                                </div>
                              )}

                              {isEditingThis ? (
                                <div className="space-y-2">
                                  {prevEntry && (
                                    <button
                                      type="button"
                                      onClick={() => useSameAsLastTime(prevEntry, sets)}
                                      className="w-full text-sm font-medium px-3 py-2 rounded-full border border-brand/40 bg-brand/10 text-brand-dark"
                                    >
                                      ↻ Stesso carico di {relativeDateLabel(prevEntry.date, date)} (
                                      {displayScoreValue(prevEntry, score.aggregation, score.type)}
                                      {" "}
                                      {prevEntry.rx ? "RX" : "SC"})
                                    </button>
                                  )}
                                  {Array.from({ length: sets }).map((_, setIdx) => {
                                    if (score.type === "amrap") {
                                      const { giri, reps } = parseAmrapValue(draftValues[setIdx] || "");
                                      return (
                                        <div key={setIdx} className="space-y-1">
                                          {sets > 1 && (
                                            <p className="text-xs text-gray-400">Serie {setIdx + 1}</p>
                                          )}
                                          <div className="grid grid-cols-2 gap-2">
                                            <div>
                                              <label className="text-xs text-gray-500">Giri</label>
                                              <input
                                                type="number"
                                                inputMode="numeric"
                                                min={0}
                                                className="input"
                                                value={giri || ""}
                                                onChange={(e) =>
                                                  updateDraftValue(
                                                    setIdx,
                                                    formatAmrapValue(Number(e.target.value) || 0, reps)
                                                  )
                                                }
                                              />
                                            </div>
                                            <div>
                                              <label className="text-xs text-gray-500">Reps supplementari</label>
                                              <input
                                                type="number"
                                                inputMode="numeric"
                                                min={0}
                                                className="input"
                                                value={reps || ""}
                                                onChange={(e) =>
                                                  updateDraftValue(
                                                    setIdx,
                                                    formatAmrapValue(giri, Number(e.target.value) || 0)
                                                  )
                                                }
                                              />
                                            </div>
                                          </div>
                                        </div>
                                      );
                                    }
                                    if (score.type === "peso" || score.type === "reps") {
                                      const unit = score.type === "peso" ? " kg" : "";
                                      const raw = draftValues[setIdx] || "";
                                      return (
                                        <div key={setIdx} className="space-y-1">
                                          {sets > 1 && (
                                            <p className="text-xs text-gray-400">Serie {setIdx + 1}</p>
                                          )}
                                          <div className="flex items-center gap-3">
                                            <div className="flex-1 flex items-center justify-center gap-2 rounded-xl border border-gray-200 bg-white px-3 py-1">
                                              <input
                                                type="text"
                                                inputMode="decimal"
                                                placeholder="—"
                                                value={raw}
                                                onFocus={(e) => e.target.select()}
                                                onChange={(e) => typeDraftValue(setIdx, e.target.value.replace(",", "."))}
                                                className="w-24 text-center text-xl font-semibold bg-transparent outline-none py-1"
                                              />
                                              {unit && <span className="text-lg font-semibold text-gray-500">{unit.trim()}</span>}
                                            </div>
                                            <button
                                              type="button"
                                              onClick={() => markSetDone(i, si, setIdx, sets, info.rest)}
                                              aria-label={`Serie ${setIdx + 1} fatta`}
                                              className={`shrink-0 w-12 h-12 rounded-full text-xl font-bold ${
                                                doneSets[`${i}-${si}-${setIdx}`]
                                                  ? "bg-brand text-brand-dark"
                                                  : "bg-gray-100 text-gray-400"
                                              }`}
                                            >
                                              ✓
                                            </button>
                                          </div>
                                        </div>
                                      );
                                    }
                                    return (
                                      <input
                                        key={setIdx}
                                        className="input"
                                        placeholder={
                                          sets > 1
                                            ? `Serie ${setIdx + 1}`
                                            : "es. sub 5:00, 5 giri + 12 rep…"
                                        }
                                        value={draftValues[setIdx] || ""}
                                        onChange={(e) => updateDraftValue(setIdx, e.target.value)}
                                      />
                                    );
                                  })}
                                  <div className="flex items-center gap-3 text-sm">
                                    <label className="flex items-center gap-1">
                                      <input
                                        type="radio"
                                        checked={draftRx}
                                        onChange={() => setDraftRx(true)}
                                      />
                                      RX
                                    </label>
                                    <label className="flex items-center gap-1">
                                      <input
                                        type="radio"
                                        checked={!draftRx}
                                        onChange={() => setDraftRx(false)}
                                      />
                                      Scalato
                                    </label>
                                  </div>
                                  {saveError && (
                                    <p className="text-xs text-red-600">{saveError}</p>
                                  )}
                                  <div className="flex gap-2">
                                    <button
                                      onClick={() => saveScore(i, si)}
                                      disabled={saving}
                                      className="btn-primary text-sm"
                                    >
                                      Salva
                                    </button>
                                    <button
                                      onClick={() => {
                                        setEditing(null);
                                        setSaveError(null);
                                      }}
                                      className="btn-secondary text-sm"
                                    >
                                      Annulla
                                    </button>
                                  </div>
                                </div>
                              ) : scoreEntry ? (
                                <div className="flex items-center gap-2">
                                  <span className="text-xs font-bold px-2 py-1 rounded-full bg-gray-100 text-gray-700">
                                    {scoreEntry.rx ? "RX" : "SC"}
                                  </span>
                                  <span className="font-semibold flex-1">
                                    {displayScoreValue(scoreEntry, score.aggregation, score.type)}
                                  </span>
                                  <button
                                    onClick={() => startEditScore(i, si)}
                                    className="btn-secondary text-sm"
                                  >
                                    Modificare il mio punteggio
                                  </button>
                                </div>
                              ) : (
                                <button
                                  onClick={() => startEditScore(i, si)}
                                  className="w-full text-sm font-semibold px-4 py-3 rounded-full flex items-center justify-center gap-2"
                                  style={{ background: "#d4f547", color: "#0c1210" }}
                                >
                                  🏆 Inserire il mio punteggio
                                </button>
                              )}
                            </div>
                          );
                        })}

                        <ExerciseLogPanel
                          exercises={(b.meta?.exercises || []) as ExerciseRow[]}
                          blockIndex={blockRef(b, i)}
                          scores={vm.clientScores as unknown as Record<string, unknown>}
                          maxes={maxes}
                          onSave={(exerciseId, log) => persistExerciseLog(blockRef(b, i), exerciseId, log)}
                          hideNote={vm.source.kind === "group"}
                        />

                        <div className="pt-2 border-t border-gray-100">
                          {isEditingNote ? (
                            <div className="space-y-2">
                              <textarea
                                autoFocus
                                className="input w-full text-sm"
                                rows={2}
                                placeholder="Una parola per il coach (facoltativo): come ti sei sentito, dolori, dubbi sull'esecuzione…"
                                value={noteDrafts[i] ?? existingNote}
                                onChange={(e) =>
                                  setNoteDrafts((prev) => ({ ...prev, [i]: e.target.value }))
                                }
                              />
                              <div className="flex gap-2">
                                <button
                                  onClick={() => saveNote(i)}
                                  disabled={savingNote}
                                  className="btn-primary text-sm"
                                >
                                  Salva nota
                                </button>
                                <button
                                  onClick={() => setEditingNote(null)}
                                  className="btn-secondary text-sm"
                                >
                                  Annulla
                                </button>
                              </div>
                            </div>
                          ) : existingNote ? (
                            <button
                              onClick={() => startEditNote(i)}
                              className="w-full text-left text-sm text-gray-600 bg-gray-50 rounded-xl px-3 py-2"
                            >
                              💬 {existingNote}
                            </button>
                          ) : (
                            <button
                              onClick={() => startEditNote(i)}
                              className="text-xs text-gray-400 underline"
                            >
                              + Aggiungi una nota per il coach
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {restEnd !== null && (
        <div className="fixed left-0 right-0 bottom-24 px-4 z-40">
          <div className="max-w-xl mx-auto rounded-2xl bg-gray-900 text-white px-4 py-3 flex items-center gap-3 shadow-xl">
            <div className="flex-1 min-w-0">
              <p className="text-xs text-gray-400 truncate">{restLabel} · recupero</p>
              <p className="text-3xl font-bold tabular-nums" style={{ color: "#d4f547" }}>
                {formatClock(restLeft)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setRestEnd((e) => (e === null ? e : Math.max(Date.now() + 1000, e - 15000)))}
              className="rounded-full bg-white/10 px-3 py-2 text-sm font-semibold"
            >
              −15
            </button>
            <button
              type="button"
              onClick={() => setRestEnd((e) => (e === null ? e : e + 15000))}
              className="rounded-full bg-white/10 px-3 py-2 text-sm font-semibold"
            >
              +15
            </button>
            <button
              type="button"
              onClick={() => setRestEnd(null)}
              className="rounded-full px-4 py-2 text-sm font-semibold"
              style={{ background: "#d4f547", color: "#0c1210" }}
            >
              Salta
            </button>
          </div>
        </div>
      )}

      {vm && vm.completed && (
        <div className="bg-white rounded-2xl p-4 mt-6 shadow-sm">
          <p className="font-semibold mb-1">Quanto è stato faticoso?</p>
          <p className="text-xs text-gray-500 mb-3">Da 1 (leggero) a 10 (massimo sforzo)</p>
          <div className="grid grid-cols-5 gap-2">
            {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
              <button
                key={n}
                onClick={() => saveFatigue(n)}
                className={`h-11 rounded-xl font-semibold ${
                  fatigue === n ? "bg-gray-900 text-white" : "bg-gray-100 text-gray-700"
                }`}
              >
                {n}
              </button>
            ))}
          </div>
        </div>
      )}

      {vm && vm.completed && (
        <SessionFeedbackBox scores={vm.clientScores as unknown as Record<string, unknown>} isGroup={vm.source.kind === "group"} onSave={persistSessionFeedback} />
      )}

      {vm && (
        <div className="mt-6 mb-28 md:mb-8">
          <button
            onClick={toggleCompleted}
            className="max-w-xl mx-auto w-full flex items-center justify-center gap-2 font-semibold rounded-full px-5 py-3.5"
            style={
              vm.completed
                ? { background: "#e5e7eb", color: "#374151" }
                : { background: "#d4f547", color: "#0c1210" }
            }
          >
            {vm.completed ? "✓ Sessione completata" : "Convalida della sessione"}
          </button>
        </div>
      )}
    </div>
  );
}
