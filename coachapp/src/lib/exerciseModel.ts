// Modello degli esercizi strutturati di un blocco (Weightlifting, Powerlifting, Ginnastica,
// Forza, Endurance, Metcon). Vive dentro `block.meta.exercises` e viene sempre riversato in
// `block.description` (HTML a righe), cosi' atleta, timer e punteggi continuano a funzionare.

export type ExKind = "forza" | "weightlifting" | "powerlifting" | "ginnastica" | "endurance" | "metcon";
export type ExScheme = "standard" | "approach" | "backoff" | "cluster" | "drop" | "amrap" | "emom" | "e2mom" | "tabata" | "fortime" | "intervals" | "test1rm";

export type ExerciseRow = {
  id: string;
  name: string;
  kind: ExKind;
  scheme: ExScheme;
  sets: string;
  reps: string;
  load: string; // kg
  pct: string; // % 1RM
  rpe: string;
  rest: string; // es. 90s, 3'
  tempo: string; // es. 30X1
  distance: string; // es. 500 m
  calories: string;
  time: string; // durata / cap / hold
  cluster: string; // es. 2+2+2
  drops: string; // es. -20% x2
  progression: string; // es. +2.5kg a settimana
  notes: string;
};

export const KIND_LABEL: Record<ExKind, string> = {
  forza: "Forza",
  weightlifting: "Weightlifting",
  powerlifting: "Powerlifting",
  ginnastica: "Ginnastica",
  endurance: "Endurance",
  metcon: "Metcon / WOD",
};

export const SCHEME_LABEL: Record<ExScheme, string> = {
  standard: "Serie standard",
  approach: "Avvicinamento",
  backoff: "Back-off",
  cluster: "Cluster",
  drop: "Drop set",
  amrap: "AMRAP",
  emom: "EMOM",
  e2mom: "E2MOM",
  tabata: "Tabata",
  fortime: "For Time",
  intervals: "Interval Method",
  test1rm: "Test 1RM",
};

// Schemi disponibili per tipo di esercizio.
export const SCHEMES_BY_KIND: Record<ExKind, ExScheme[]> = {
  forza: ["standard", "approach", "backoff", "cluster", "drop", "test1rm"],
  weightlifting: ["standard", "approach", "backoff", "cluster", "test1rm"],
  powerlifting: ["standard", "approach", "backoff", "cluster", "drop", "test1rm"],
  ginnastica: ["standard", "emom", "e2mom", "tabata", "amrap", "intervals"],
  endurance: ["standard", "intervals", "tabata", "fortime"],
  metcon: ["amrap", "emom", "e2mom", "tabata", "fortime", "intervals", "standard"],
};

export type ParamKey = keyof Pick<ExerciseRow, "sets" | "reps" | "load" | "pct" | "rpe" | "rest" | "tempo" | "distance" | "calories" | "time" | "cluster" | "drops" | "progression">;

export const PARAM_LABEL: Record<ParamKey, string> = {
  sets: "Serie / round",
  reps: "Rip.",
  load: "Carico kg",
  pct: "% 1RM",
  rpe: "RPE",
  rest: "Recupero",
  tempo: "Tempo",
  distance: "Distanza",
  calories: "Calorie",
  time: "Tempo / cap",
  cluster: "Cluster",
  drops: "Drop",
  progression: "Progressione",
};

// Parametri mostrati per tipo + schema.
export function paramsFor(kind: ExKind, scheme: ExScheme): ParamKey[] {
  const strength: ParamKey[] = ["sets", "reps", "pct", "load", "rpe", "rest", "tempo"];
  let base: ParamKey[];
  switch (kind) {
    case "forza":
    case "weightlifting":
    case "powerlifting":
      base = kind === "weightlifting" ? ["sets", "reps", "pct", "load", "rpe", "rest"] : strength;
      break;
    case "ginnastica":
      base = ["sets", "reps", "time", "load", "rest", "tempo", "rpe"];
      break;
    case "endurance":
      base = ["sets", "distance", "time", "calories", "rpe", "rest"];
      break;
    default:
      base = ["sets", "reps", "time", "distance", "calories", "load", "pct", "rpe", "rest"];
  }
  if (scheme === "cluster") base = [...base, "cluster"];
  if (scheme === "drop") base = [...base, "drops"];
  if (scheme === "amrap" || scheme === "emom" || scheme === "e2mom" || scheme === "fortime") base = Array.from(new Set<ParamKey>([...base, "time"]));
  if (scheme === "intervals" || scheme === "tabata") base = Array.from(new Set<ParamKey>([...base, "time", "rest"]));
  // Test 1RM: un solo tentativo massimale per volta, percentuale/carico di riferimento, RPE e recupero.
  if (scheme === "test1rm") base = ["sets", "reps", "pct", "load", "rpe", "rest"];
  return [...base, "progression"];
}

let counter = 0;
export function newExercise(kind: ExKind = "forza"): ExerciseRow {
  counter += 1;
  return {
    id: `ex-${Date.now().toString(36)}-${counter}`,
    name: "",
    kind,
    scheme: SCHEMES_BY_KIND[kind][0],
    sets: "", reps: "", load: "", pct: "", rpe: "", rest: "", tempo: "",
    distance: "", calories: "", time: "", cluster: "", drops: "", progression: "", notes: "",
  };
}

export function duplicateExercise(row: ExerciseRow): ExerciseRow {
  return { ...newExercise(row.kind), ...row, id: newExercise(row.kind).id };
}

// Riga di testo leggibile: "Back Squat · 5×5 @80% · RPE 8 · rec 3'"
// Schemi a tempo (il parametro "time" e' la durata del lavoro e va mostrato senza il prefisso "tempo").
export const TIMED_SCHEMES: ExScheme[] = ["amrap", "emom", "e2mom", "tabata", "fortime", "intervals"];

export function exerciseSummary(r: ExerciseRow): string {
  const parts: string[] = [];
  const sr = r.sets && r.reps ? `${r.sets}×${r.reps}` : r.sets ? `${r.sets} serie` : r.reps ? `${r.reps} rip.` : "";
  if (r.scheme === "cluster" && r.cluster) parts.push(`${r.sets ? r.sets + "× " : ""}cluster ${r.cluster}`);
  else if (sr) parts.push(sr);
  if (r.pct) parts.push(`@${r.pct}%`);
  if (r.load) parts.push(`${r.load} kg`);
  if (r.rpe) parts.push(`RPE ${r.rpe}`);
  if (r.distance) parts.push(r.distance);
  if (r.calories) parts.push(`${r.calories} cal`);
  if (r.time) parts.push(TIMED_SCHEMES.includes(r.scheme) ? `${r.time}` : `tempo ${r.time}`);
  if (r.tempo) parts.push(`tempo ${r.tempo}`);
  if (r.rest) parts.push(`rec ${r.rest}`);
  if (r.scheme === "drop" && r.drops) parts.push(`drop ${r.drops}`);
  if (r.progression) parts.push(`prog. ${r.progression}`);
  const tag = r.scheme === "standard" || r.scheme === "cluster" ? "" : `[${SCHEME_LABEL[r.scheme]}] `;
  return `${tag}${parts.join(" · ")}`.trim();
}

export function exerciseLine(r: ExerciseRow): string {
  const s = exerciseSummary(r);
  const n = r.name.trim() || "Esercizio";
  return s ? `${n} — ${s}` : n;
}

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function exercisesToHtml(rows: ExerciseRow[]): string {
  return rows
    .filter((r) => r.name.trim() || exerciseSummary(r))
    .map((r) => `<p>${esc(exerciseLine(r))}${r.notes.trim() ? ` (${esc(r.notes.trim())})` : ""}</p>`)
    .join("");
}

// Incolla veloce: una riga per esercizio, es. "Back Squat 5x5 @80% rec 3'".
export function parseExerciseText(text: string, kind: ExKind): ExerciseRow[] {
  const rows: ExerciseRow[] = [];
  for (const raw of text.split(/\n+/)) {
    const line = raw.trim();
    if (!line) continue;
    const r = newExercise(kind);
    let rest = line;
    const sr = rest.match(/(\d+)\s*[x×]\s*(\d+(?:[-–]\d+)?)/i);
    if (sr) { r.sets = sr[1]; r.reps = sr[2]; rest = rest.replace(sr[0], " "); }
    const pct = rest.match(/@?\s*(\d+(?:[.,]\d+)?)\s*%/);
    if (pct) { r.pct = pct[1]; rest = rest.replace(pct[0], " "); }
    const rpe = rest.match(/rpe\s*(\d+(?:[.,]\d)?)/i);
    if (rpe) { r.rpe = rpe[1]; rest = rest.replace(rpe[0], " "); }
    const rec = rest.match(/(?:rec(?:upero)?|rest)\s*[:.]?\s*(\d+(?:[.,]\d+)?\s*(?:'|"|min|sec|s)?)/i);
    if (rec) { r.rest = rec[1].trim(); rest = rest.replace(rec[0], " "); }
    const kg = rest.match(/(\d+(?:[.,]\d+)?)\s*kg/i);
    if (kg) { r.load = kg[1]; rest = rest.replace(kg[0], " "); }
    const dist = rest.match(/(\d+(?:[.,]\d+)?\s*(?:km|m)\b)/i);
    if (dist) { r.distance = dist[1].replace(/\s+/g, " "); rest = rest.replace(dist[0], " "); }
    const cal = rest.match(/(\d+)\s*cal/i);
    if (cal) { r.calories = cal[1]; rest = rest.replace(cal[0], " "); }
    r.name = rest.replace(/[·—\-–,;:@]+/g, " ").replace(/\s+/g, " ").trim();
    rows.push(r);
  }
  return rows;
}
