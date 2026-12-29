"use client";

import { useEffect, useState } from "react";
import RichTextEditor from "@/components/RichTextEditor";
import WorkoutTimer from "@/components/WorkoutTimer";
import { WEEKDAY_LABELS } from "@/lib/dates";
import { IconEdit } from "@/components/icons";
import ExerciseListEditor from "@/components/ExerciseListEditor";
import { ExKind, exercisesToHtml, parseExerciseText } from "@/lib/exerciseModel";
import { BLOCK_CATS, blockCategory, blockMinutes, sessionStats } from "@/lib/blockCategories";
import {
  BLOCK_TYPES,
  SCORE_TYPES,
  AGGREGATION_TYPES,
  TIMER_TYPES,
  isMultiSetTimer,
  TIMER_LABELS,
  ACTIVITY_TYPES,
  Block,
  ScoreConfig,
  TimerConfig,
  TimerSet,
  emptyBlock,
  emptyScoreConfig,
  getBlockScoresRaw,
  htmlToLines,
  getTimerSets,
  totalTimerSeconds,
  formatClock,
} from "@/lib/workoutTypes";


// ---- Incolla/detta la scheda: trasforma un testo in blocchi ----
const PASTE_HEADERS: Record<string, string> = {
  "warm up": "Warm up", "warmup": "Warm up", "riscaldamento": "Warm up",
  "skills": "Skills", "skill": "Skills",
  "mobility": "Mobility", "mobilita": "Mobility", "mobilità": "Mobility",
  "wod specifico": "WOD Specifico", "wod": "WOD",
  "bodybuilding": "Bodybuilding",
  "movemax": "Il Movemax del giorno", "il movemax del giorno": "Il Movemax del giorno",
  "nota": "Nota per l'atleta", "nota per l'atleta": "Nota per l'atleta",
  "defaticamento": "Defaticamento", "stretching": "Defaticamento",
  "aerobica": "Aerobica", "braccia": "Braccia", "addominali": "Addominali",
  "altro": "Altro",
  "strength": "Strength", "forza": "Strength", "weightlifting": "Weightlifting", "sollevamento": "Weightlifting",
  "powerlifting": "Powerlifting", "ginnastica": "Ginnastica", "endurance": "Endurance",
  "metcon": "Metcon", "cooldown": "Cooldown", "cool down": "Cooldown",
};

function escHtml(t: string) {
  return t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// "Leg press 3x12 60 sec" -> ["Leg press", "3x12 rep", "60 sec recupero"]
function splitExerciseLine(line: string): string[] | null {
  const m = line.match(/^(.*?[A-Za-zÀ-ÿ\)])[\s,\-–:]+(\d+\s*[x×]\s*\d+(?:\s*[-–]\s*\d+)*)\s*(?:rep|reps|ripetizioni)?\s*(?:[,\-–@/]?\s*(?:rec(?:upero)?\s*)?(\d+(?:\s*[-–]\s*\d+)?\s*(?:sec|secondi|s|min|minuti|'|")))?\s*$/i);
  if (!m) return null;
  const out = [m[1].trim(), m[2].replace(/\s+/g, "").replace("×", "x") + " rep"];
  if (m[3]) out.push(m[3].replace(/\s+/g, " ").trim().replace(/^(\d+(?:\s*[-–]\s*\d+)?)\s*(s|secondi)$/i, "$1 sec").replace(/\s*(sec|min)$/i, " $1") + " recupero");
  return out;
}

// I link (es. video) diventano toccabili per il cliente: "▶ Guarda il video".
function linkify(escaped: string) {
  return escaped.replace(
    /(https?:\/\/[^\s<]+)/g,
    '<a href="$1" target="_blank" rel="noopener noreferrer">🎥 video</a>'
  );
}

function linesToHtml(lines: string[]) {
  return lines.map((l) => "<p>" + linkify(escHtml(l)) + "</p>").join("");
}

// Come htmlToLines, ma rimette l'indirizzo al posto del link, così il coach
// ritrova il link che ha incollato quando riapre il blocco.
function linesFromHtml(html: string): string[] {
  const unlinked = (html || "").replace(
    /<a\s[^>]*href="([^"]+)"[^>]*>.*?<\/a>/gi,
    (_m, url: string) => url.replace(/&amp;/g, "&")
  );
  return htmlToLines(unlinked);
}

export function parseWorkoutText(text: string): Block[] {
  const paragraphs = text
    .replace(/\r/g, "")
    .split(/\n\s*\n/)
    .map((p) => p.split("\n").map((l) => l.replace(/^[\s•\-*]+/, "").trim()).filter(Boolean))
    .filter((p) => p.length > 0);
  const out: Block[] = [];
  for (const lines of paragraphs) {
    const head = lines[0].replace(/[:\-–]+\s*$/, "").trim().toLowerCase();
    const known = PASTE_HEADERS[head];
    if (known) {
      out.push({ ...emptyBlock(), type: known, description: linesToHtml(lines.slice(1)) });
      continue;
    }
    const parsed = lines.map(splitExerciseLine);
    if (parsed.every((x) => x)) {
      parsed.forEach((x) =>
        out.push({ ...emptyBlock(), type: "Il Movemax del giorno", description: linesToHtml(x as string[]) })
      );
    } else {
      out.push({ ...emptyBlock(), type: "Il Movemax del giorno", description: linesToHtml(lines) });
    }
  }
  return out;
}

export type WorkoutDraft = {
  title: string;
  blocks: Block[];
  activityType?: string | null;
};

// Tipi di blocco per cui ha senso chiedere di default il carico di lavoro
// (peso in kg): qui il cliente quasi sempre deve riportare quanto ha
// sollevato, quindi il campo punteggio nasce già pronto da compilare senza
// che il trainer debba ricordarsi di attivarlo a mano ogni volta. Warm up,
// Skills, Mobility, Altro e Nota per l'atleta restano senza punteggio di
// default (il trainer può comunque aggiungerlo quando serve).
const SCORE_DEFAULT_BLOCK_TYPES = ["Il Movemax del giorno", "WOD Specifico", "WOD", "Bodybuilding", "Strength", "Weightlifting", "Powerlifting", "Metcon"];

function formatDatePill(iso?: string): string | null {
  if (!iso) return null;
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  const label = WEEKDAY_LABELS[(date.getDay() + 6) % 7];
  return `${label} ${d}/${m}`;
}

function timerSummary(block: Block): string | null {
  if (!block.timer) return null;
  const t = block.timer;
  if (isMultiSetTimer(t.type)) {
    const sets = getTimerSets(t);
    if (sets.length > 1) {
      return `${sets.length}x ${TIMER_LABELS[t.type]} · ${formatClock(totalTimerSeconds(sets))}`;
    }
    const s = sets[0];
    return `${TIMER_LABELS[t.type]} ${s.minutes}:${String(s.seconds).padStart(2, "0")}`;
  }
  const minutes = t.minutes ?? 0;
  const seconds = t.seconds ?? 0;
  if (t.type === "FOR_TIME" && t.noCap) {
    return `${TIMER_LABELS[t.type]} · senza limite`;
  }
  return `${TIMER_LABELS[t.type]} ${minutes}:${String(seconds).padStart(2, "0")}`;
}

function blockPreview(block: Block): string {
  const lines = htmlToLines(block.description);
  return lines.join(" · ").slice(0, 90) || "Vuoto — tocca per compilare";
}

// Icone semplici per le card di selezione del timer (stile Hustle Up).
function AmrapIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-5 h-5">
      <path d="M6 4v16M10 4v16M14 4v16M18 9l1 11" strokeLinecap="round" />
    </svg>
  );
}
function EmomIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-5 h-5">
      <path d="M4 12h3M10 12h3M16 12h4" strokeLinecap="round" />
    </svg>
  );
}
function TabataIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-5 h-5">
      <path d="M6 18V9M12 18V4M18 18v-6" strokeLinecap="round" />
    </svg>
  );
}
function ForTimeIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-5 h-5">
      <circle cx="12" cy="13" r="8" />
      <path d="M12 9v4l3 2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M9 2h6M12 2v3" strokeLinecap="round" />
    </svg>
  );
}

const TIMER_META: Record<string, { color: string; desc: string; icon: React.ReactNode }> = {
  AMRAP: { color: "bg-lime-400", desc: "Il maggior numero di giri possibile", icon: <AmrapIcon /> },
  EMOM: { color: "bg-cyan-400", desc: "Ogni minuto al minuto", icon: <EmomIcon /> },
  E2MOM: { color: "bg-sky-400", desc: "Ogni 2 minuti al minuto: giri da 2'", icon: <EmomIcon /> },
  INTERVAL: { color: "bg-fuchsia-400", desc: "Lavoro, recupero e round liberi (es. 3' lavoro / 1' recupero x 5)", icon: <TabataIcon /> },
  TABATA: {
    color: "bg-indigo-400",
    desc: "20 secondi di sforzo seguiti da 10 secondi di riposo",
    icon: <TabataIcon />,
  },
  FOR_TIME: {
    color: "bg-orange-400",
    desc: "Il tempo per completare l'intero allenamento",
    icon: <ForTimeIcon />,
  },
};

// Campo durata con etichette "min"/"s" fisse accanto ai numeri, cosi restano
// sempre visibili anche dopo aver digitato un valore (non solo da vuoti).
function DurationField({
  minutes,
  seconds,
  onMinutes,
  onSeconds,
  label,
}: {
  minutes: number;
  seconds: number;
  onMinutes: (v: number) => void;
  onSeconds: (v: number) => void;
  label: string;
}) {
  return (
    <div className="flex items-center gap-1.5 border border-gray-200 rounded-xl px-3 py-2">
      <input
        type="number"
        min={0}
        className="w-10 text-right outline-none bg-transparent"
        value={minutes}
        onChange={(e) => onMinutes(Number(e.target.value) || 0)}
      />
      <span className="text-sm text-gray-400">min</span>
      <input
        type="number"
        min={0}
        max={59}
        className="w-10 text-right outline-none bg-transparent ml-2"
        value={seconds}
        onChange={(e) => onSeconds(Number(e.target.value) || 0)}
      />
      <span className="text-sm text-gray-400">s</span>
      <span className="ml-auto text-xs text-gray-400 shrink-0">{label}</span>
    </div>
  );
}

// Categorie che si possono aggiungere con "+ Aggiungi blocco".
const CATEGORY_CHOICES: { label: string; type: string }[] = [
  { label: "Warm up", type: "Warm up" },
  { label: "Mobility", type: "Mobility" },
  { label: "Skills", type: "Skills" },
  { label: "Movemax", type: "Il Movemax del giorno" },
  { label: "Bodybuilding", type: "Bodybuilding" },
  { label: "WOD", type: "WOD" },
  { label: "WOD specifico", type: "WOD Specifico" },
  { label: "Strength", type: "Strength" },
  { label: "Weightlifting", type: "Weightlifting" },
  { label: "Powerlifting", type: "Powerlifting" },
  { label: "Ginnastica", type: "Ginnastica" },
  { label: "Endurance", type: "Endurance" },
  { label: "Metcon", type: "Metcon" },
  { label: "Cooldown", type: "Cooldown" },
  { label: "Aerobica", type: "Aerobica" },
  { label: "Defaticamento", type: "Defaticamento" },
  { label: "Altro", type: "" },
];

// Tipi di blocco in cui ogni blocco e' un singolo esercizio (nome, serie,
// ripetizioni, recupero), con il peso richiesto al cliente.
const EXERCISE_TYPES = ["Il Movemax del giorno", "Bodybuilding"];

function typeLabel(type: string): string {
  if (type === "Il Movemax del giorno") return "Movemax";
  return type || "Altro";
}

function isBlockEmpty(b: Block): boolean {
  return !(b.description || "").replace(/<[^>]*>/g, "").trim();
}

// L'HTML e' "semplice" se contiene solo paragrafi e a capo: in quel caso si
// puo' modificare come testo normale senza perdere formattazione.
function isPlainHtml(html: string): boolean {
  return !/<(?!\/?(?:p|br)\b)[a-z]/i.test(html || "");
}

type ExerciseFieldsValue = { name: string; sets: string; reps: string; rest: string; pct: string; video: string };

const SETS_RE = /^(\d+)\s*[x×]\s*(\d+(?:\s*[-–]\s*\d+)?)\s*(?:rep|reps|ripetizioni)?$/i;
const PCT_RE = /^(\d+(?:[.,]\d+)?)\s*%\s*(?:del\s+)?(?:massimale|1\s*rm)\b/i;
const REST_RE = /^(\d+(?:\s*[-–]\s*\d+)?)\s*(?:sec|s|secondi)\s*(?:di\s*)?(?:recupero|rec)?$/i;

// Legge la descrizione di un blocco e la scompone in nome/serie/rep/recupero.
// Se non rientra nel formato semplice ritorna null (si usa il testo libero).
function parseExercise(html: string): ExerciseFieldsValue | null {
  const lines = linesFromHtml(html);
  if (lines.length === 0) return { name: "", sets: "", reps: "", rest: "", pct: "", video: "" };
  if (lines.length > 9) return null;
  const out: ExerciseFieldsValue = { name: lines[0], sets: "", reps: "", rest: "", pct: "", video: "" };
  if (SETS_RE.test(lines[0])) return null;
  for (const line of lines.slice(1)) {
    const s = line.match(SETS_RE);
    const r = line.match(REST_RE);
    const p = line.match(PCT_RE);
    if (/^https?:\/\/\S+$/i.test(line)) {
      out.video = out.video ? `${out.video}\n${line}` : line;
    } else if (p && !out.pct) {
      out.pct = p[1];
    } else if (s && !out.sets) {
      out.sets = s[1];
      out.reps = s[2].replace(/\s+/g, "");
    } else if (r && !out.rest) {
      out.rest = r[1].replace(/\s+/g, "");
    } else {
      return null;
    }
  }
  return out;
}

function buildExerciseHtml(v: ExerciseFieldsValue): string {
  if (!v.name.trim()) return "";
  const lines = [v.name.trim()];
  if (v.sets.trim() && v.reps.trim()) lines.push(`${v.sets.trim()}x${v.reps.trim()} rep`);
  if (v.pct.trim()) lines.push(`${v.pct.trim()}% del massimale di ${v.name.trim()}`);
  if (v.rest.trim()) lines.push(`${v.rest.trim()} sec recupero`);
  v.video.split("\n").filter((u) => u.trim() !== "").forEach((u) => lines.push(u.trim()));
  return linesToHtml(lines);
}

export default function WorkoutEditorPanel({
  initial,
  date,
  contextLabel,
  onCancel,
  onSave,
  onDelete,
  saving,
}: {
  initial: WorkoutDraft;
  date?: string;
  contextLabel?: string;
  onCancel: () => void;
  onSave: (draft: WorkoutDraft) => void;
  onDelete?: () => void;
  saving?: boolean;
}) {
  const [title, setTitle] = useState(initial.title);
  const [activityType, setActivityType] = useState<string | null>(initial.activityType ?? null);
  const [blocks, setBlocks] = useState<Block[]>(initial.blocks);
  // Indice del blocco che si sta modificando (null = si vede l'elenco).
  const [editing, setEditing] = useState<number | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);

  const [pasteOpen, setPasteOpen] = useState(initial.blocks.length === 0);
  const [pasteText, setPasteText] = useState("");
  const [templates, setTemplates] = useState<
    { id: string; name: string; activity_type: string | null; blocks: Block[] }[]
  >([]);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [templateMsg, setTemplateMsg] = useState<string | null>(null);
  const [showTemplatePrompt, setShowTemplatePrompt] = useState(false);
  const [templateNameDraft, setTemplateNameDraft] = useState("");

  useEffect(() => {
    fetch("/api/templates")
      .then((res) => res.json())
      .then((data) => {
        if (Array.isArray(data.templates)) setTemplates(data.templates);
      })
      .catch(() => {});
  }, []);

  function scrollToBlock(index: number) {
    setTimeout(() => {
      const el = document.getElementById("block-" + index);
      if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 80);
  }

  function handleLoadTemplate(id: string) {
    const tpl = templates.find((t) => t.id === id);
    if (!tpl) return;
    const hasContent = blocks.some((b) => !isBlockEmpty(b));
    if (hasContent && !confirm(`Questo sostituirà i blocchi già compilati con il template "${tpl.name}". Continuare?`)) {
      return;
    }
    setBlocks(tpl.blocks);
    setEditing(null);
    setPasteOpen(false);
    if (tpl.activity_type) setActivityType(tpl.activity_type);
    setTemplateMsg(`Caricato "${tpl.name}"`);
    setTimeout(() => setTemplateMsg(null), 2500);
  }

  function openSaveAsTemplate() {
    const cleaned = blocks.filter((b) => !isBlockEmpty(b));
    if (cleaned.length === 0) {
      alert("Compila almeno un blocco prima di salvarlo come template.");
      return;
    }
    setTemplateNameDraft(title || "");
    setShowTemplatePrompt(true);
  }

  async function handleSaveAsTemplate(name: string) {
    if (!name || !name.trim()) return;
    const cleaned = blocks.filter((b) => !isBlockEmpty(b));
    if (cleaned.length === 0) {
      alert("Compila almeno un blocco prima di salvarlo come template.");
      return;
    }
    setSavingTemplate(true);
    try {
      const res = await fetch("/api/templates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), blocks: cleaned, activityType }),
      });
      const data = await res.json();
      if (!res.ok) {
        alert(data.error || "Errore nel salvataggio del template");
        return;
      }
      setTemplates((t) => [
        { id: data.template.id, name: data.template.name, activity_type: activityType, blocks: cleaned },
        ...t,
      ]);
      setTemplateMsg(`Salvato come "${data.template.name}"`);
      setTimeout(() => setTemplateMsg(null), 2500);
    } catch {
      alert("Errore di rete, riprova");
    } finally {
      setSavingTemplate(false);
    }
  }

  function updateBlock(index: number, patch: Partial<Block>) {
    setBlocks((b) => b.map((blk, i) => (i === index ? { ...blk, ...patch } : blk)));
  }

  function applyPaste() {
    const parsed = parseWorkoutText(pasteText);
    if (parsed.length === 0) return;
    const first = blocks.length;
    setBlocks((b) => [...b, ...parsed]);
    setPasteText("");
    setPasteOpen(false);
    scrollToBlock(first);
  }

  // Aggiunge un blocco della categoria scelta in fondo all'elenco e lo apre.
  function addBlock(type: string) {
    const base = { ...emptyBlock(), type };
    if (SCORE_DEFAULT_BLOCK_TYPES.includes(type)) {
      base.scores = [emptyScoreConfig()];
      base.score = null;
    }
    setEditing(blocks.length);
    setBlocks((b) => [...b, base]);
    setPasteOpen(false);
    setSheetOpen(false);
  }

  // Duplica il blocco (copia profonda) subito dopo l'originale e lo apre.
  function duplicateBlock(index: number) {
    const src = blocks[index];
    if (!src) return;
    const copy: Block = JSON.parse(JSON.stringify(src));
    if (copy.meta?.exercises) copy.meta.exercises = copy.meta.exercises.map((e, k) => ({ ...e, id: `${e.id}-c${Date.now().toString(36)}${k}` }));
    setBlocks((b) => [...b.slice(0, index + 1), copy, ...b.slice(index + 1)]);
    setEditing(index + 1);
  }

  function removeBlock(index: number) {
    setBlocks((b) => b.filter((_, i) => i !== index));
    setEditing(null);
  }

  function moveBlock(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= blocks.length) return;
    setBlocks((b) => {
      const next = [...b];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
    setEditing(target);
  }

  // Chiude la schermata del blocco: se e' rimasto vuoto lo toglie.
  function closeEdit() {
    if (editing === null) return;
    const idx = editing;
    const b = blocks[idx];
    if (b && isBlockEmpty(b)) {
      setBlocks((list) => list.filter((_, i) => i !== idx));
      setEditing(null);
      return;
    }
    setEditing(null);
    scrollToBlock(idx);
  }

  function handleSave() {
    const cleaned = blocks.filter((b) => !isBlockEmpty(b));
    onSave({ title: title.trim() || "Allenamento", blocks: cleaned, activityType });
  }

  const datePill = formatDatePill(date);

  const shell = (children: React.ReactNode) => (
    <div className="fixed inset-0 z-50 bg-slate-950/35 p-0 sm:p-4 lg:p-6">
      <div className={`mx-auto h-full w-full overflow-y-auto rounded-none sm:rounded-[28px] bg-[#f7f9fc] shadow-2xl ${editing !== null ? "max-w-3xl" : "max-w-7xl"}`}>
        {children}
      </div>
    </div>
  );

  // ---- Schermata di modifica di un singolo blocco ----
  if (editing !== null && blocks[editing]) {
    return shell(
      <div className="min-h-full bg-white">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white/95 px-5 py-4 backdrop-blur sm:px-8">
          <button type="button" onClick={closeEdit} className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700">← Torna alla sessione</button>
          <span className="hidden font-semibold text-slate-800 sm:block">{typeLabel(blocks[editing].type)}</span>
          <button type="button" onClick={closeEdit} className="btn-primary px-5 py-2">Fatto</button>
        </div>
        <div className="mx-auto max-w-4xl p-5 sm:p-8">
          <div className="mb-6"><p className="text-xs font-bold uppercase tracking-[.16em] text-lime-600">Dettaglio blocco · {editing + 1} di {blocks.length}</p><h2 className="mt-1 text-2xl font-bold text-slate-900">{typeLabel(blocks[editing].type)}</h2></div>
          <BlockEditor key={editing} block={blocks[editing]} index={editing} total={blocks.length} onChange={(patch) => updateBlock(editing, patch)} onRemove={() => removeBlock(editing)} onMove={(d) => moveBlock(editing, d)} onDuplicate={() => duplicateBlock(editing)} />
        </div>
      </div>
    );
  }

  const pasteBox = (
    <div className="rounded-xl border border-gray-200 bg-gray-50 p-3">
      <button
        type="button"
        onClick={() => setPasteOpen(!pasteOpen)}
        className="text-sm font-medium text-gray-700 w-full text-left"
      >
        {pasteOpen ? "▾" : "▸"} {blocks.length === 0 ? "Scrivi o detta tutta la scheda" : "Scrivi o detta più blocchi"}
      </button>
      {pasteOpen && (
        <div className="mt-2 space-y-2">
          <textarea
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            rows={8}
            className="w-full rounded-lg border border-gray-200 p-2 text-base"
            placeholder={"Warm up\n5' bike + mobilità anche\n\nSquat 4x10 60-70 sec\n\nPanca 4x10 90 sec\n\nDefaticamento\nStretching 5 min"}
          />
          <p className="text-xs text-gray-400">
            Lascia una riga vuota tra un blocco e l&apos;altro. Su iPhone usa il microfono della tastiera per dettare.
          </p>
          <button type="button" onClick={applyPaste} className="btn-secondary w-full">
            Aggiungi alla scheda
          </button>
        </div>
      )}
    </div>
  );

  // ---- Elenco dei blocchi ----
  return (
    <>
      {shell(
        <div className="min-h-full text-slate-900">
          <header className="sticky top-0 z-20 flex items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-5 py-4 backdrop-blur sm:px-8">
            <div className="flex min-w-0 items-center gap-3"><div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-lime-100 text-lime-700"><IconEdit className="h-5 w-5" /></div><div className="min-w-0"><p className="truncate text-xs font-semibold uppercase tracking-wide text-slate-500">{contextLabel || "Programmazione allenamento"}</p><p className="text-lg font-bold">Componi sessione</p></div></div>
            <button type="button" onClick={onCancel} className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600">Chiudi</button>
          </header>
          <div className="grid gap-6 p-4 sm:p-7 lg:grid-cols-[minmax(0,1fr)_300px]">
            <main className="space-y-5">
              <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
                <div className="mb-5 flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-500">{datePill && <span className="rounded-full bg-slate-100 px-3 py-1.5">{datePill}</span>}<span className="rounded-full bg-lime-50 px-3 py-1.5 text-lime-800">{blocks.length} {blocks.length === 1 ? "blocco" : "blocchi"}</span></div>
                <label className="mb-2 block text-xs font-bold uppercase tracking-wide text-slate-500">Nome della sessione</label>
                <input className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-xl font-bold outline-none focus:border-lime-400 focus:ring-4 focus:ring-lime-100" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="es. Forza · Lower body" />
                <div className="mt-5"><p className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">Focus allenamento</p><div className="flex flex-wrap gap-2">{ACTIVITY_TYPES.map((t) => <button key={t} type="button" onClick={() => setActivityType(activityType === t ? null : t)} className={activityType === t ? "rounded-xl bg-lime-400 px-4 py-2 text-sm font-bold text-slate-950 shadow-sm" : "rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-600 hover:border-lime-300"}>{t}</button>)}</div></div>
              </section>
              {blocks.length === 0 && <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7"><h2 className="mb-4 text-lg font-bold">Inizia a costruire l’allenamento</h2>{pasteBox}</section>}
              {blocks.length > 0 && <section className="space-y-3"><div className="flex items-end justify-between px-1"><div><p className="text-xs font-bold uppercase tracking-wide text-lime-700">Struttura della sessione</p><h2 className="text-xl font-bold">Blocchi allenamento</h2></div><span className="text-sm text-slate-500">Seleziona un blocco per modificarlo</span></div>{blocks.map((block, i) => { const timer = timerSummary(block); const cat = BLOCK_CATS[blockCategory(block.type)]; const mins = blockMinutes(block); return <button key={i} id={"block-" + i} type="button" onClick={() => setEditing(i)} className={`group flex w-full items-start gap-4 rounded-2xl border p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md sm:p-5 border-l-4 border-slate-200 ${cat.card}`}><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white text-sm font-bold text-slate-700 shadow-sm">{String(i + 1).padStart(2, "0")}</span><span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-2"><span className="text-lg font-bold">{typeLabel(block.type)}</span><span className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase ${cat.chip}`}>{cat.label}</span>{mins !== null && <span className="rounded-full bg-white/80 px-2.5 py-1 text-xs font-semibold text-slate-600">{mins} min</span>}{timer && <span className="rounded-full bg-white/80 px-2.5 py-1 text-xs font-semibold text-slate-600">{timer}</span>}</span><span className="mt-1 block text-sm leading-6 text-slate-600">{blockPreview(block)}</span></span><span className="rounded-lg bg-white/70 px-3 py-2 text-sm font-bold text-slate-600 group-hover:bg-white">Modifica →</span></button>; })}</section>}
              <button type="button" onClick={() => setSheetOpen(true)} className="w-full rounded-2xl border-2 border-dashed border-slate-300 bg-white px-4 py-4 text-left text-sm font-bold text-slate-700 transition hover:border-lime-400 hover:bg-lime-50"><span className="mr-2 inline-grid h-7 w-7 place-items-center rounded-lg bg-lime-400 text-lg">+</span>Aggiungi una sezione alla sessione</button>
              <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-4">
            {templates.length > 0 && (
              <select
                className="input text-sm w-auto"
                value=""
                onChange={(e) => {
                  if (e.target.value) handleLoadTemplate(e.target.value);
                }}
              >
                <option value="">Carica da template…</option>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              onClick={openSaveAsTemplate}
              disabled={savingTemplate}
              className="btn-secondary text-sm"
            >
              {savingTemplate ? "Salvataggio…" : "Salva come template"}
            </button>
            {templateMsg && <span className="text-xs text-green-600">{templateMsg}</span>}
          </div>

            </main>
            <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
              <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm"><p className="text-xs font-bold uppercase tracking-wide text-slate-500">Riepilogo</p><h3 className="mt-1 truncate text-xl font-bold">{title || "Nuovo allenamento"}</h3><div className="mt-4 space-y-3 text-sm"><div className="flex justify-between border-b border-slate-100 pb-3"><span className="text-slate-500">Destinazione</span><strong>{contextLabel || "Cliente"}</strong></div><div className="flex justify-between border-b border-slate-100 pb-3"><span className="text-slate-500">Focus</span><strong>{activityType || "Da definire"}</strong></div><div className="flex justify-between border-b border-slate-100 pb-3"><span className="text-slate-500">Sezioni</span><strong>{blocks.length}</strong></div><div className="flex justify-between border-b border-slate-100 pb-3"><span className="text-slate-500">Durata</span><strong>{(() => { const st = sessionStats(blocks, activityType); return st.minutes > 0 ? `${st.minutes} min` : "—"; })()}</strong></div><div className="flex justify-between"><span className="text-slate-500">Intensità</span><strong>{sessionStats(blocks, activityType).intensity || "—"}</strong></div></div></section>
              <section className="rounded-3xl border border-lime-200 bg-lime-50 p-5"><h3 className="font-bold">Suggerimento</h3><p className="mt-1 text-sm leading-5 text-slate-600">Organizza la sessione in sezioni: warm up, parte principale, accessori e defaticamento.</p></section>
            </aside>
          </div>
          <footer className="sticky bottom-0 z-20 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-white/95 px-5 py-4 backdrop-blur sm:px-8">
            <div className="flex flex-wrap gap-2">
              <button onClick={onCancel} className="btn-secondary">
                Annulla
              </button>
              {onDelete && (
                <button onClick={onDelete} className="text-red-600 text-sm px-3">
                  Elimina scheda
                </button>
              )}
            </div>
            <button onClick={handleSave} disabled={saving} className="btn-primary">
              {saving ? "Salvataggio…" : "Salva"}
            </button>
          </footer>
        </div>
      )}

      {sheetOpen && (
        <div className="fixed inset-0 z-[60] flex items-end bg-black/40" onClick={() => setSheetOpen(false)}>
          <div
            className="w-full sm:max-w-md sm:ml-auto bg-white rounded-t-3xl px-4 pt-3 pb-[max(1.5rem,env(safe-area-inset-bottom))]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-gray-200" />
            <div className="grid grid-cols-2 gap-2">
              {CATEGORY_CHOICES.map((c) => (
                <button
                  key={c.label}
                  type="button"
                  onClick={() => addBlock(c.type)}
                  className="rounded-2xl bg-gray-100 px-4 py-4 text-left text-[15px] font-medium active:bg-gray-200"
                >
                  {c.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => addBlock("Nota per l'atleta")}
              className="mt-2 w-full rounded-2xl bg-gray-100 px-4 py-3 text-[15px]"
            >
              Nota per l&apos;atleta
            </button>
          </div>
        </div>
      )}

      {showTemplatePrompt && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-[60] p-4">
          <div className="bg-white rounded-2xl w-full max-w-sm p-5 space-y-4">
            <p className="text-sm font-semibold text-gray-900">Nome del template</p>
            <input
              autoFocus
              className="input w-full"
              placeholder='es. "Push A"'
              value={templateNameDraft}
              onChange={(e) => setTemplateNameDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  const name = templateNameDraft;
                  setShowTemplatePrompt(false);
                  handleSaveAsTemplate(name);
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
                  handleSaveAsTemplate(name);
                }}
                className="btn-primary text-sm"
              >
                Salva
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

// Esercizio singolo: nome, serie, ripetizioni e recupero in campi separati.
function ExerciseFields({
  block,
  onChange,
}: {
  block: Block;
  onChange: (patch: Partial<Block>) => void;
}) {
  const [v, setV] = useState<ExerciseFieldsValue>(
    () => parseExercise(block.description) || { name: "", sets: "", reps: "", rest: "", pct: "", video: "" }
  );
  const scores = getBlockScoresRaw(block);
  const [newVideo, setNewVideo] = useState("");

  function addExerciseVideo() {
    const url = newVideo.trim();
    if (!/^https?:\/\/\S+$/i.test(url)) return;
    setNewVideo("");
    update({ video: v.video ? `${v.video}\n${url}` : url });
  }

  function update(patch: Partial<ExerciseFieldsValue>) {
    const next = { ...v, ...patch };
    setV(next);
    const out: Partial<Block> = {
      description: buildExerciseHtml(next),
      exerciseName: next.name.trim() || null,
    };
    if (patch.sets !== undefined && scores.length > 0) {
      const n = Math.min(10, Math.max(1, parseInt(next.sets, 10) || 1));
      out.scores = scores.map((s, i) => (i === 0 ? { ...s, sets: n } : s));
      out.score = null;
    }
    onChange(out);
  }

  function togglePeso(on: boolean) {
    if (on) {
      const n = Math.min(10, Math.max(1, parseInt(v.sets, 10) || 1));
      onChange({ scores: [{ ...emptyScoreConfig(), sets: n }], score: null });
    } else {
      onChange({ scores: [], score: null });
    }
  }

  const field = (label: string, key: "sets" | "reps" | "rest", mode: "numeric" | "text") => (
    <div className="rounded-xl bg-gray-100 px-3 py-1.5">
      <label className="block text-[11px] text-gray-500">{label}</label>
      <input
        inputMode={mode}
        className="w-full bg-transparent outline-none text-lg font-semibold"
        value={v[key]}
        onChange={(e) => update({ [key]: e.target.value } as Partial<ExerciseFieldsValue>)}
      />
    </div>
  );

  return (
    <div className="rounded-2xl border border-gray-200 p-3 space-y-3">
      <input
        autoFocus={!v.name}
        className="w-full border-none outline-none text-lg font-semibold placeholder:text-gray-300"
        placeholder="Nome esercizio"
        value={v.name}
        onChange={(e) => update({ name: e.target.value })}
      />
      <div className="grid grid-cols-3 gap-2">
        {field("Serie", "sets", "numeric")}
        {field("Rep", "reps", "text")}
        {field("Recupero (s)", "rest", "text")}
      </div>
      <div className="rounded-xl bg-gray-100 px-3 py-1.5">
        <label className="block text-[11px] text-gray-500">% del massimale (facoltativo)</label>
        <input
          inputMode="decimal"
          placeholder="es. 80"
          className="w-full bg-transparent outline-none text-lg font-semibold placeholder:text-gray-300"
          value={v.pct}
          onChange={(e) => update({ pct: e.target.value.replace(/[^\d.,]/g, "") })}
        />
      </div>
      <div className="rounded-xl bg-gray-100 px-3 py-1.5">
        <label className="block text-[11px] text-gray-500">Video (link, facoltativo, anche piu&apos; di uno)</label>
        {v.video
          .split("\n")
          .filter((u) => u.trim() !== "")
          .map((u, i, arr) => (
            <div key={i} className="flex items-center gap-2 py-1 text-sm">
              <span>🎥</span>
              <span className="flex-1 truncate text-gray-600">{u}</span>
              <button
                type="button"
                className="px-2 text-gray-400"
                onClick={() => update({ video: arr.filter((_, j) => j !== i).join("\n") })}
              >
                ✕
              </button>
            </div>
          ))}
        <input
          inputMode="url"
          placeholder="incolla un link e premi invio"
          className="w-full bg-transparent outline-none text-base placeholder:text-gray-300"
          value={newVideo}
          onChange={(e) => setNewVideo(e.target.value)}
          onBlur={addExerciseVideo}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              addExerciseVideo();
            }
          }}
        />
      </div>
      {v.pct.trim() && (
        <p className="text-xs text-gray-400 -mt-1">
          Il cliente vedrà i kg calcolati dal suo massimale di &quot;{v.name.trim() || "questo esercizio"}&quot;.
          Deve averlo salvato in Massimali con questo nome.
        </p>
      )}
      <ToggleSection label="Chiedi il peso al cliente" enabled={scores.length > 0} onToggle={togglePeso}>
        <p className="text-xs text-gray-400">
          Il cliente inserisce il peso di ogni serie ({scores[0]?.sets ?? 1}).
        </p>
      </ToggleSection>
    </div>
  );
}

// Testo semplice: una riga per ogni cosa da fare.
function LinesField({
  block,
  onChange,
}: {
  block: Block;
  onChange: (patch: Partial<Block>) => void;
}) {
  // I link dei video non sono scritti nel testo: nella casella compare solo
  // "[video1]" e l'indirizzo vive a parte, cosi' il testo resta pulito.
  const [init] = useState(() => {
    const urls: Record<string, string> = {};
    let n = 0;
    const withTokens = (block.description || "").replace(
      /<a\s[^>]*href="([^"]+)"[^>]*>.*?<\/a>/gi,
      (_m, url: string) => {
        n += 1;
        urls[String(n)] = url.replace(/&amp;/g, "&");
        return `🎥${n}`;
      }
    );
    return { text: htmlToLines(withTokens).join("\n"), urls };
  });
  const [text, setText] = useState(init.text);
  const [videos, setVideos] = useState<Record<string, string>>(init.urls);
  const [videoOpen, setVideoOpen] = useState(false);
  const [videoUrl, setVideoUrl] = useState("");
  const [videoLine, setVideoLine] = useState(-1);
  const textLines = text.split("\n").filter((l) => l.trim() !== "");

  function toHtml(value: string, urls: Record<string, string>) {
    const lines = value.split("\n").filter((l) => l.trim() !== "");
    return lines
      .map((l) => {
        const parts = l.split(/(🎥\d+)/g);
        const html = parts
          .map((p) => {
            const m = p.match(/^🎥(\d+)$/);
            if (m && urls[m[1]]) {
              return `<a href="${escHtml(urls[m[1]])}" target="_blank" rel="noopener noreferrer">🎥 video</a>`;
            }
            return linkify(escHtml(p));
          })
          .join("");
        return `<p>${html}</p>`;
      })
      .join("");
  }

  function applyText(next: string, urls: Record<string, string> = videos) {
    setText(next);
    onChange({ description: toHtml(next, urls) });
  }

  function addVideo() {
    const url = videoUrl.trim();
    if (!/^https?:\/\/\S+$/i.test(url)) return;
    const lines = text.split("\n").filter((l) => l.trim() !== "");
    const i = Math.min(Math.max(videoLine, 0), Math.max(0, lines.length - 1));
    const id = String(Math.max(0, ...Object.keys(videos).map(Number)) + 1);
    const urls = { ...videos, [id]: url };
    setVideos(urls);
    if (lines.length === 0) lines.push(`🎥${id}`);
    else lines[i] = `${lines[i].trim()} 🎥${id}`;
    applyText(lines.join("\n"), urls);
    setVideoUrl("");
  }

  const tokenRe = (id: string) => new RegExp(`\\s*🎥${id}(?!\\d)`, "g");

  function lineOfVideo(id: string) {
    const re = new RegExp(`🎥${id}(?!\\d)`);
    return textLines.findIndex((l) => re.test(l));
  }

  // Sposta il simbolo del video su un'altra riga (vicino all'esercizio giusto).
  function moveVideo(id: string, toLine: number) {
    const cleaned = text.replace(tokenRe(id), "");
    const lines = cleaned.split("\n").filter((l) => l.trim() !== "");
    if (lines.length === 0) return;
    const i = Math.min(Math.max(toLine, 0), lines.length - 1);
    lines[i] = `${lines[i].trim()} 🎥${id}`;
    applyText(lines.join("\n"));
  }

  function removeVideo(id: string) {
    const urls = { ...videos };
    delete urls[id];
    setVideos(urls);
    applyText(text.replace(new RegExp(`\\s*🎥${id}(?!\\d)`, "g"), ""), urls);
  }

  return (
    <div>
      <textarea
        autoFocus={!text}
        rows={7}
        className="w-full rounded-2xl border border-gray-200 p-3 text-base"
        placeholder="Scrivi una riga per ogni cosa da fare"
        value={text}
        onChange={(e) => applyText(e.target.value)}
      />
      <p className="text-xs text-gray-400 mt-1">
        Una riga per ogni cosa da fare. Il simbolo 🎥1 è un video: il cliente lo tocca e si apre il link.
      </p>
      <button
        type="button"
        onClick={() => setVideoOpen((o) => !o)}
        className="mt-2 rounded-full bg-gray-100 px-4 py-2 text-sm font-medium text-gray-700"
      >
        🎥 Aggiungi video a un esercizio
      </button>
      {videoOpen && (
        <div className="mt-2 rounded-2xl border border-gray-200 p-3 space-y-2">
          <label className="block text-[11px] text-gray-500">Accanto a quale esercizio?</label>
          <select
            className="input"
            value={videoLine}
            onChange={(e) => setVideoLine(Number(e.target.value))}
          >
            <option value={-1}>Scegli la riga…</option>
            {textLines.map((l, i) => (
              <option key={i} value={i}>
                {l.length > 40 ? l.slice(0, 40) + "…" : l}
              </option>
            ))}
          </select>
          <label className="block text-[11px] text-gray-500">Link del video (YouTube…)</label>
          <input
            inputMode="url"
            className="input"
            placeholder="incolla qui il link"
            value={videoUrl}
            onChange={(e) => setVideoUrl(e.target.value)}
          />
          <button
            type="button"
            onClick={addVideo}
            disabled={videoLine < 0 || !/^https?:\/\/\S+$/i.test(videoUrl.trim())}
            className="w-full rounded-full bg-brand px-4 py-2.5 text-sm font-semibold text-gray-900 disabled:opacity-40"
          >
            Aggiungi video
          </button>
          {Object.keys(videos).length > 0 && (
            <div className="pt-1">
              {Object.entries(videos).map(([id, u]) => (
                <div key={id} className="py-1.5 text-sm border-t border-gray-100 first:border-t-0">
                  <div className="flex items-center gap-2">
                    <span>🎥{id}</span>
                    <span className="flex-1 truncate text-gray-500">{u}</span>
                    <button type="button" className="px-2 text-gray-400" onClick={() => removeVideo(id)}>
                      ✕
                    </button>
                  </div>
                  <select
                    className="input mt-1 text-xs"
                    value={lineOfVideo(id)}
                    onChange={(e) => moveVideo(id, Number(e.target.value))}
                  >
                    {lineOfVideo(id) < 0 && <option value={-1}>Non collegato a una riga</option>}
                    {textLines.map((l, li) => (
                      <option key={li} value={li}>
                        Sposta qui: {l.replace(/\s*🎥\d+/g, "").slice(0, 34)}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      {/\d\s*%/.test(text) && (
        <p className="text-xs text-amber-700 bg-amber-50 rounded-xl px-3 py-2 mt-2">
          Hai scritto una percentuale. Il cliente vedrà i kg solo se ha salvato in Massimali il massimale con lo
          stesso nome scritto nella riga (es. &quot;Snatch 80%&quot;).
        </p>
      )}
    </div>
  );
}


function BlockEditor({
  block,
  index,
  total,
  onChange,
  onRemove,
  onMove,
  onDuplicate,
}: {
  block: Block;
  index: number;
  total: number;
  onChange: (patch: Partial<Block>) => void;
  onRemove: () => void;
  onMove: (direction: -1 | 1) => void;
  onDuplicate: () => void;
}) {
  const [showTimerPreview, setShowTimerPreview] = useState(false);
  const isCustomType = !BLOCK_TYPES.includes(block.type);
  const [showOptions, setShowOptions] = useState(false);
  const [exerciseParsable] = useState(() => parseExercise(block.description) !== null);
  const [useRich] = useState(() => !isPlainHtml(block.description));
  const structured = !!block.meta?.exercises;
  const exerciseMode = !structured && exerciseParsable && EXERCISE_TYPES.includes(block.type);
  const catKey = blockCategory(block.type);
  const defaultKind: ExKind = catKey === "weightlifting" ? "weightlifting" : catKey === "powerlifting" ? "powerlifting" : catKey === "skill" ? "ginnastica" : catKey === "endurance" ? "endurance" : catKey === "metcon" ? "metcon" : "forza";
  const meta = block.meta || {};
  const showAll = !exerciseMode || showOptions;
  const scores = getBlockScoresRaw(block);

  function updateScore(scoreIndex: number, patch: Partial<ScoreConfig>) {
    const next = scores.map((s, i) => (i === scoreIndex ? { ...s, ...patch } : s));
    onChange({ scores: next, score: null });
  }

  function addScore() {
    onChange({ scores: [...scores, emptyScoreConfig()], score: null });
  }

  function removeScore(scoreIndex: number) {
    const next = scores.filter((_, i) => i !== scoreIndex);
    onChange({ scores: next, score: null });
  }

  // Cambio tipo di blocco: se il nuovo tipo è tra quelli per cui ha senso
  // tracciare un carico (WOD, WOD Specifico, Bodybuilding, Il Movemax del
  // giorno) e il blocco non ha ancora nessun punteggio richiesto, attiva da
  // solo il campo "Peso (kg)" — così il cliente lo vede subito senza che il
  // trainer debba ricordarsi di spuntare "Chiedere un punteggio/obiettivo".
  function handleTypeChange(rawType: string) {
    const newType = rawType === "Altro" ? "" : rawType;
    const patch: Partial<Block> = { type: newType };
    if (scores.length === 0 && SCORE_DEFAULT_BLOCK_TYPES.includes(newType)) {
      patch.scores = [emptyScoreConfig()];
      patch.score = null;
    }
    onChange(patch);
  }

  return (
    <div className="space-y-4">
      <select
        className="input"
        value={isCustomType ? "Altro" : block.type}
        onChange={(e) => handleTypeChange(e.target.value)}
      >
        {BLOCK_TYPES.map((t) => (
          <option key={t} value={t}>
            {t}
          </option>
        ))}
      </select>

      {isCustomType && (
        <input
          className="input"
          placeholder="Scrivi il nome del blocco…"
          value={block.type}
          onChange={(e) => onChange({ type: e.target.value })}
        />
      )}

      <div className="grid grid-cols-3 gap-2">
        <label className="text-[11px] font-semibold text-gray-500">Durata (min)
          <input className="input mt-0.5 !py-1.5 text-sm" inputMode="numeric" value={meta.duration || ""} onChange={(e) => onChange({ meta: { ...meta, duration: e.target.value } })} placeholder="es. 12" />
        </label>
        <label className="text-[11px] font-semibold text-gray-500">Focus
          <input className="input mt-0.5 !py-1.5 text-sm" value={meta.focus || ""} onChange={(e) => onChange({ meta: { ...meta, focus: e.target.value } })} placeholder="es. Squat" />
        </label>
        <label className="text-[11px] font-semibold text-gray-500">Intensità
          <select className="input mt-0.5 !py-1.5 text-sm" value={meta.intensity || ""} onChange={(e) => onChange({ meta: { ...meta, intensity: e.target.value } })}>
            <option value="">—</option>
            {["Bassa", "Media", "Alta", "Massimale"].map((x) => <option key={x}>{x}</option>)}
          </select>
        </label>
      </div>

      <ToggleSection
        label="Esercizi con parametri (serie, carico, %1RM, RPE, recuperi, schemi)"
        enabled={structured}
        onToggle={(on) => {
          if (on) {
            const rows = block.description ? parseExerciseText(htmlToLines(block.description).join("\n"), defaultKind) : [];
            onChange({ meta: { ...meta, exercises: rows }, description: rows.length ? exercisesToHtml(rows) : block.description });
          } else {
            const { exercises: _drop, ...restMeta } = meta;
            onChange({ meta: restMeta });
          }
        }}
      >
        <ExerciseListEditor
          rows={meta.exercises || []}
          defaultKind={defaultKind}
          onChange={(rows) => onChange({ meta: { ...meta, exercises: rows }, description: exercisesToHtml(rows) })}
        />
      </ToggleSection>

      {structured ? null : exerciseMode ? (
        <ExerciseFields block={block} onChange={onChange} />
      ) : useRich ? (
        <RichTextEditor
          value={block.description}
          onChange={(html) => onChange({ description: html })}
          placeholder="Descrivi l'esercizio, le serie/ripetizioni, e incolla eventuali link a video…"
        />
      ) : (
        <LinesField block={block} onChange={onChange} />
      )}

      {exerciseMode && (
        <button
          type="button"
          onClick={() => setShowOptions((s) => !s)}
          className="text-sm text-gray-500 underline"
        >
          {showOptions ? "Nascondi altre opzioni" : "Altre opzioni (RPE, timer…)"}
        </button>
      )}

      {showAll && (
        <>
      {/* RPE */}
      <ToggleSection
        label="Aggiungere un RPE"
        enabled={block.rpe !== null}
        onToggle={(on) => onChange({ rpe: on ? 5 : null })}
      >
        {block.rpe !== null && (
          <div className="flex items-center gap-3">
            <input
              type="range"
              min={1}
              max={10}
              value={block.rpe}
              onChange={(e) => onChange({ rpe: Number(e.target.value) })}
              className="flex-1"
            />
            <span className="text-sm font-semibold w-6 text-center">{block.rpe}</span>
          </div>
        )}
      </ToggleSection>

      {!exerciseMode && (
      <>
      {/* Punteggio / Obiettivo */}
      <ToggleSection
        label="Chiedere un punteggio / obiettivo"
        enabled={scores.length > 0}
        onToggle={(on) =>
          onChange(on ? { scores: [emptyScoreConfig()], score: null } : { scores: [], score: null })
        }
      >
        {scores.map((score, si) => (
          <div key={si} className="border border-gray-200 rounded-lg p-2.5 mb-2 bg-white">
            {scores.length > 1 && (
              <div className="flex items-center justify-between mb-1.5">
                <p className="text-xs font-medium text-gray-500">Punteggio {si + 1}</p>
                <button
                  type="button"
                  onClick={() => removeScore(si)}
                  className="text-gray-400 hover:text-red-600 text-xs"
                  title="Rimuovi questo punteggio"
                >
                  ✕
                </button>
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <select
                className="input"
                value={score.type}
                onChange={(e) => updateScore(si, { type: e.target.value })}
              >
                {SCORE_TYPES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
              <input
                className="input"
                placeholder="Obiettivo (es. 100 kg, sub 5:00…)"
                value={score.target}
                onChange={(e) => updateScore(si, { target: e.target.value })}
              />
            </div>
            <div className="grid grid-cols-2 gap-2 mt-2">
              <div>
                <label className="text-xs text-gray-500">Numero di serie</label>
                <input
                  type="number"
                  min={1}
                  max={10}
                  className="input"
                  value={score.sets ?? 1}
                  onChange={(e) =>
                    updateScore(si, { sets: Math.min(10, Math.max(1, Number(e.target.value) || 1)) })
                  }
                />
              </div>
              <div>
                <label className="text-xs text-gray-500">Come combinare le serie</label>
                <select
                  className="input"
                  value={score.aggregation ?? "elenco"}
                  onChange={(e) => updateScore(si, { aggregation: e.target.value })}
                >
                  {AGGREGATION_TYPES.map((a) => (
                    <option key={a.value} value={a.value}>
                      {a.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        ))}
        {scores.length > 0 && (
          <button type="button" onClick={addScore} className="text-xs text-brand-dark hover:underline">
            + Aggiungere un altro campo (es. peso e ripetizioni separati)
          </button>
        )}
        {scores.length > 0 && (
          <div className="mt-2">
            <input
              className="input"
              placeholder="Nome esercizio per la progressione (es. Back Squat) — opzionale"
              value={block.exerciseName || ""}
              onChange={(e) => onChange({ exerciseName: e.target.value.trim() || null })}
            />
            <p className="text-xs text-gray-400 mt-1">
              Se lo compili, i punteggi inseriti dal cliente in blocchi con lo stesso nome
              finiscono automaticamente nel grafico di progressione (pagina Progressi). Se il blocco
              ha più campi punteggio, in grafico entra solo il primo.
            </p>
          </div>
        )}
      </ToggleSection>

      </>
      )}
      {/* Timer */}
      <ToggleSection
        label="Aggiungere un timer"
        enabled={block.timer !== null}
        onToggle={(on) =>
          onChange({
            timer: on ? { type: TIMER_TYPES[0], minutes: 20, seconds: 0 } : null,
          })
        }
      >
        {block.timer && (
          <div className="space-y-2">
            {TIMER_TYPES.map((t) => {
              const selected = block.timer!.type === t;
              const meta = TIMER_META[t];
              return (
                <div
                  key={t}
                  className={`rounded-xl border overflow-hidden ${
                    selected ? "border-gray-800" : "border-gray-200"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (t === "AMRAP") {
                        onChange({ timer: { type: "AMRAP", minutes: 20, seconds: 0 } });
                      } else if (t === "EMOM") {
                        onChange({ timer: { type: "EMOM", minutes: 1, seconds: 0, rounds: 10 } });
                      } else if (t === "E2MOM") {
                        onChange({ timer: { type: "E2MOM", minutes: 2, seconds: 0, rounds: 5 } });
                      } else if (t === "INTERVAL") {
                        onChange({ timer: { type: "INTERVAL", minutes: 3, seconds: 0, restMinutes: 1, restSeconds: 0, rounds: 5 } });
                      } else if (t === "TABATA") {
                        onChange({
                          timer: {
                            type: "TABATA",
                            minutes: 0,
                            seconds: 20,
                            restMinutes: 0,
                            restSeconds: 10,
                            rounds: 8,
                          },
                        });
                      } else {
                        onChange({ timer: { type: t, minutes: 10, seconds: 0 } });
                      }
                    }}
                    className="w-full flex items-center gap-3 p-3 text-left hover:bg-gray-50"
                  >
                    <span
                      className={`w-10 h-10 rounded-lg flex items-center justify-center text-white shrink-0 ${meta.color}`}
                    >
                      {meta.icon}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold text-sm text-gray-900">{TIMER_LABELS[t]}</span>
                      <span className="block text-xs text-gray-500 truncate">{meta.desc}</span>
                    </span>
                    <span className="text-gray-300 shrink-0">{selected ? "▴" : "▾"}</span>
                  </button>

                  {selected && (
                    <div className="px-3 pb-3">
                      {t === "AMRAP" ? (
                        <AmrapEditor timer={block.timer!} onChange={(nt) => onChange({ timer: nt })} />
                      ) : t === "EMOM" || t === "E2MOM" ? (
                        <EmomEditor timer={block.timer!} onChange={(nt) => onChange({ timer: nt })} />
                      ) : t === "TABATA" || t === "INTERVAL" ? (
                        <TabataEditor timer={block.timer!} onChange={(nt) => onChange({ timer: nt })} />
                      ) : (
                        <div className="space-y-2">
                          <label className="flex items-center gap-2 text-sm cursor-pointer">
                            <input
                              type="checkbox"
                              checked={!!block.timer!.noCap}
                              onChange={(e) => onChange({ timer: { ...block.timer!, noCap: e.target.checked } })}
                            />
                            Senza tempo prestabilito (cronometro libero)
                          </label>
                          {block.timer!.noCap ? (
                            <p className="text-xs text-gray-400">
                              Il cronometro parte da zero e conta il tempo impiegato, senza un obiettivo fisso: utile
                              per un lavoro da cronometrare libero, sia che lo diriga tu dal vivo sia che lo faccia
                              il cliente per conto suo.
                            </p>
                          ) : (
                            <>
                              <DurationField
                                minutes={block.timer!.minutes ?? 0}
                                seconds={block.timer!.seconds ?? 0}
                                onMinutes={(m) => onChange({ timer: { ...block.timer!, minutes: m } })}
                                onSeconds={(s) => onChange({ timer: { ...block.timer!, seconds: s } })}
                                label="Durata"
                              />
                              <p className="text-xs text-gray-400">
                                Tempo massimo per completare l&apos;allenamento. Il cliente registra il tempo
                                impiegato quando finisce.
                              </p>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
        {block.timer && (
          <button
            type="button"
            onClick={() => setShowTimerPreview((s) => !s)}
            className="text-xs text-brand-dark hover:underline mt-1"
          >
            {showTimerPreview ? "Nascondi anteprima timer" : "Prova il timer"}
          </button>
        )}
        {block.timer && showTimerPreview && <WorkoutTimer timer={block.timer} />}
      </ToggleSection>
        </>
      )}

      <div className="flex items-center justify-between text-xs text-gray-500 pt-2">
        <div className="flex gap-1">
          <button type="button" onClick={() => onMove(-1)} disabled={index === 0} className="px-2.5 py-1 rounded-full border border-gray-200 bg-white disabled:opacity-30">
            ↑ Sposta su
          </button>
          <button type="button" onClick={() => onMove(1)} disabled={index === total - 1} className="px-2.5 py-1 rounded-full border border-gray-200 bg-white disabled:opacity-30">
            ↓ Sposta giù
          </button>
        </div>
        <div className="flex items-center gap-1">
          <button type="button" onClick={onDuplicate} className="px-2.5 py-1 rounded-full border border-gray-200 bg-white">⧉ Duplica blocco</button>
          <button type="button" onClick={onRemove} className="text-red-600 px-2 py-1">
            Elimina blocco
          </button>
        </div>
      </div>
    </div>
  );
}

// AMRAP semplice: un solo campo "Durata" (i giri li conta l'atleta durante
// l'allenamento, non si impostano qui). "Aggiungere un set" è un'opzione
// avanzata per chi vuole più finestre AMRAP con riposo tra una e l'altra —
// da quel momento in poi si passa a TimerSetsEditor.
function AmrapEditor({ timer, onChange }: { timer: TimerConfig; onChange: (t: TimerConfig) => void }) {
  if (timer.sets && timer.sets.length > 0) {
    return <TimerSetsEditor timer={timer} onChange={onChange} />;
  }
  const minutes = timer.minutes ?? 20;
  const seconds = timer.seconds ?? 0;
  return (
    <div className="space-y-2">
      <DurationField
        minutes={minutes}
        seconds={seconds}
        onMinutes={(m) => onChange({ type: "AMRAP", minutes: m, seconds })}
        onSeconds={(s) => onChange({ type: "AMRAP", minutes, seconds: s })}
        label="Durata"
      />
      <p className="text-xs text-gray-400">
        Un solo campo: quanto dura l&apos;amrap. I giri li conta l&apos;atleta durante l&apos;allenamento.
      </p>
      <button
        type="button"
        onClick={() =>
          onChange({
            type: "AMRAP",
            sets: [
              { minutes, seconds, restMinutes: 0, restSeconds: 0 },
              { minutes, seconds, restMinutes: 1, restSeconds: 0 },
            ],
          })
        }
        className="text-xs text-gray-400 hover:text-gray-600"
      >
        + Aggiungere un set (opzionale)
      </button>
      <p className="text-xs text-gray-400">
        Come oggi, resta possibile aggiungere set extra con riposo tra uno e l&apos;altro, ma non è più il punto di partenza obbligato.
      </p>
    </div>
  );
}

// EMOM semplice: "Durata" per giro + "Giri" che moltiplica da solo, senza
// dover aggiungere ogni giro a mano. "Aggiungere un set" resta disponibile
// come opzione avanzata (più blocchi EMOM diversi in sequenza).
function EmomEditor({ timer, onChange }: { timer: TimerConfig; onChange: (t: TimerConfig) => void }) {
  if (timer.sets && timer.sets.length > 0) {
    return <TimerSetsEditor timer={timer} onChange={onChange} />;
  }
  const type = timer.type === "E2MOM" ? "E2MOM" : "EMOM";
  const minutes = timer.minutes ?? (type === "E2MOM" ? 2 : 1);
  const seconds = timer.seconds ?? 0;
  const rounds = timer.rounds ?? 10;
  const total = (minutes * 60 + seconds) * rounds;
  return (
    <div className="space-y-2">
      <DurationField
        minutes={minutes}
        seconds={seconds}
        onMinutes={(m) => onChange({ type, minutes: m, seconds, rounds })}
        onSeconds={(s) => onChange({ type, minutes, seconds: s, rounds })}
        label="Durata/giro"
      />
      <div className="flex items-center gap-1.5 border border-gray-200 rounded-xl px-3 py-2">
        <input
          type="number"
          min={1}
          className="w-14 outline-none bg-transparent"
          value={rounds}
          onChange={(e) =>
            onChange({ type, minutes, seconds, rounds: Math.max(1, Number(e.target.value) || 1) })
          }
        />
        <span className="ml-auto text-xs text-gray-400 shrink-0">Giri</span>
      </div>
      <p className="text-xs text-gray-400">
        Due campi: quanto dura ogni giro e quanti giri fare. Il totale si calcola da solo.
      </p>
      <button
        type="button"
        onClick={() =>
          onChange({
            type,
            sets: [
              { minutes, seconds, restMinutes: 0, restSeconds: 0 },
              { minutes, seconds, restMinutes: 0, restSeconds: 0 },
            ],
          })
        }
        className="text-xs text-gray-400 hover:text-gray-600"
      >
        + Aggiungere un set (opzionale)
      </button>
      <p className="text-xs text-gray-400">
        Come oggi, resta possibile aggiungere set extra con riposo tra uno e l&apos;altro, ma non è più il punto di partenza obbligato.
      </p>
      <div className="flex items-center justify-between text-xs pt-2 border-t border-gray-200">
        <span className="text-gray-500">Durata totale</span>
        <span className="font-semibold text-gray-700">{formatClock(total)}</span>
      </div>
    </div>
  );
}

// TABATA: lavoro, recupero e round come campi separati e liberi (di default
// 20"/10"/8 round, il tabata classico, ma modificabili).
function TabataEditor({ timer, onChange }: { timer: TimerConfig; onChange: (t: TimerConfig) => void }) {
  const type = timer.type === "INTERVAL" ? "INTERVAL" : "TABATA";
  const minutes = timer.minutes ?? 0;
  const seconds = timer.seconds ?? 20;
  const restMinutes = timer.restMinutes ?? 0;
  const restSeconds = timer.restSeconds ?? 10;
  const rounds = timer.rounds ?? 8;
  const total = (minutes * 60 + seconds + restMinutes * 60 + restSeconds) * rounds;

  function patch(p: Partial<TimerConfig>) {
    onChange({ type, minutes, seconds, restMinutes, restSeconds, rounds, ...p });
  }

  return (
    <div className="space-y-2">
      <DurationField
        minutes={minutes}
        seconds={seconds}
        onMinutes={(m) => patch({ minutes: m })}
        onSeconds={(s) => patch({ seconds: s })}
        label="Lavoro"
      />
      <DurationField
        minutes={restMinutes}
        seconds={restSeconds}
        onMinutes={(m) => patch({ restMinutes: m })}
        onSeconds={(s) => patch({ restSeconds: s })}
        label="Recupero"
      />
      <div className="flex items-center gap-1.5 border border-gray-200 rounded-xl px-3 py-2">
        <input
          type="number"
          min={1}
          className="w-14 outline-none bg-transparent"
          value={rounds}
          onChange={(e) => patch({ rounds: Math.max(1, Number(e.target.value) || 1) })}
        />
        <span className="ml-auto text-xs text-gray-400 shrink-0">Round</span>
      </div>
      <p className="text-xs text-gray-400">
        Tre campi: lavoro, recupero e round. Il timer alterna da solo lavoro e recupero per ogni round.
      </p>
      <div className="flex items-center justify-between text-xs pt-2 border-t border-gray-200">
        <span className="text-gray-500">Durata totale</span>
        <span className="font-semibold text-gray-700">{formatClock(total)}</span>
      </div>
    </div>
  );
}

// Elenco dei set di un timer AMRAP/EMOM: il primo set ha solo la durata, ogni
// set successivo ha anche un riposo (in min/sec) prima che inizi. In fondo
// mostra la durata totale calcolata automaticamente (somma di tutto).
function TimerSetsEditor({
  timer,
  onChange,
}: {
  timer: TimerConfig;
  onChange: (t: TimerConfig) => void;
}) {
  const sets = getTimerSets(timer);
  const showRest = timer.type === "AMRAP"; // l'EMOM passa da un giro all'altro senza riposo

  function updateSet(i: number, patch: Partial<TimerSet>) {
    const next = sets.map((s, idx) => (idx === i ? { ...s, ...patch } : s));
    onChange({ type: timer.type, sets: next });
  }

  function addSet() {
    const last = sets[sets.length - 1];
    onChange({
      type: timer.type,
      sets: [...sets, { minutes: last.minutes, seconds: last.seconds, restMinutes: 0, restSeconds: 0 }],
    });
  }

  function removeSet(i: number) {
    if (sets.length <= 1) return;
    onChange({ type: timer.type, sets: sets.filter((_, idx) => idx !== i) });
  }

  const total = totalTimerSeconds(sets);

  return (
    <div className="space-y-3">
      {sets.map((s, i) => (
        <div key={i} className="space-y-1.5">
          {i > 0 && (
            <div className="flex items-center justify-between gap-2 pt-1">
              <p className="text-xs font-medium text-gray-500">
                {TIMER_LABELS[timer.type]} {i + 1}
              </p>
              <button
                type="button"
                onClick={() => removeSet(i)}
                className="text-gray-400 hover:text-red-600 text-xs"
                title="Rimuovi set"
              >
                ✕
              </button>
            </div>
          )}
          {i > 0 && showRest && (
            <DurationField
              minutes={s.restMinutes}
              seconds={s.restSeconds}
              onMinutes={(m) => updateSet(i, { restMinutes: m })}
              onSeconds={(sec) => updateSet(i, { restSeconds: sec })}
              label="Riposo"
            />
          )}
          <DurationField
            minutes={s.minutes}
            seconds={s.seconds}
            onMinutes={(m) => updateSet(i, { minutes: m })}
            onSeconds={(sec) => updateSet(i, { seconds: sec })}
            label="Durata"
          />
        </div>
      ))}
      <button type="button" onClick={addSet} className="btn-secondary text-xs w-full">
        + Aggiungere un set
      </button>
      <div className="flex items-center justify-between text-xs pt-2 border-t border-gray-200">
        <span className="text-gray-500">Durata totale</span>
        <span className="font-semibold text-gray-700">{formatClock(total)}</span>
      </div>
    </div>
  );
}

function ToggleSection({
  label,
  enabled,
  onToggle,
  children,
}: {
  label: string;
  enabled: boolean;
  onToggle: (on: boolean) => void;
  children: React.ReactNode;
}) {
  return (
    <div>
      <button
        type="button"
        onClick={() => onToggle(!enabled)}
        className="w-full flex items-center justify-between gap-3 py-1.5 text-sm font-medium text-left"
      >
        <span>{label}</span>
        <span
          className={`shrink-0 w-11 h-6 rounded-full p-0.5 transition ${enabled ? "bg-brand" : "bg-gray-200"}`}
        >
          <span
            className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
              enabled ? "translate-x-5" : ""
            }`}
          />
        </span>
      </button>
      {enabled && <div className="mt-2">{children}</div>}
    </div>
  );
}
