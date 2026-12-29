// Valutazioni dell'atleta: valutazione iniziale, test periodici e rivalutazioni. Modulo PURO.
//
// Cosa e' e cosa NON e':
//  - e' un registro di MISURE oggettive con unita' e direzione ("meglio se piu' alto/basso");
//  - NON contiene valori normativi, soglie "normale/anormale", diagnosi o interpretazioni cliniche;
//  - la mobilita' e' misurata con test di campo (distanze, tempi di tenuta), non con giudizi clinici;
//  - le osservazioni qualitative usano una scala definita dal trainer, dichiarata come tale;
//  - i massimali restano nella tabella esistente client_maxes e i benchmark WOD in benchmarks.ts: qui non si duplicano.
// Il trainer puo' aggiungere test personalizzati (nome, unita', direzione).

import { parseDurationSec } from "./exerciseLog";

export type AssessmentArea = "forza" | "endurance" | "metabolica" | "mobilita" | "capacita_motorie" | "antropometria";
export const AREA_LABEL: Record<AssessmentArea, string> = {
  forza: "Forza e massimali",
  endurance: "Endurance",
  metabolica: "Capacita' metabolica",
  mobilita: "Mobilita' (test di campo)",
  capacita_motorie: "Capacita' motorie",
  antropometria: "Misure corporee",
};

export type Metric = "kg" | "reps" | "time_sec" | "distance_m" | "cm" | "calories" | "score";
export type BetterWhen = "higher" | "lower" | "none";

export interface AssessmentItem {
  id: string;
  label: string;
  area: AssessmentArea;
  metric: Metric;
  betterWhen: BetterWhen;
  bilateral?: boolean; // si registra dx e sx
  protocol: string; // come si misura (descrizione fattuale)
  custom?: boolean;
  // "score" = scala definita dal trainer: l'intervallo e' dichiarato, non e' una scala clinica
  scoreRange?: { min: number; max: number };
  allowNegative?: boolean; // misure con zero convenzionale (es. sit-and-reach: negativo = prima dei piedi)
}

export const UNIT_LABEL: Record<Metric, string> = { kg: "kg", reps: "rip.", time_sec: "s", distance_m: "m", cm: "cm", calories: "cal", score: "punti" };

export const ASSESSMENT_CATALOG: AssessmentItem[] = [
  // Forza: massimali (1RM), tempi monostrutturali (2 km row, 5 km run...) e max unbroken ginnastica vivono GIA' in
  // client_maxes / benchmarks.ts (sezione "Massimali e benchmark"): qui non si duplicano.
  { id: "max_push_up", label: "Push-up massimi consecutivi", area: "forza", metric: "reps", betterWhen: "higher", protocol: "Ripetizioni consecutive senza pause a terra, petto a terra e gomiti distesi in alto." },
  { id: "dead_hang", label: "Dead hang (tenuta alla sbarra)", area: "forza", metric: "time_sec", betterWhen: "higher", protocol: "Tempo di tenuta a braccia distese, presa a scelta dichiarata." },
  { id: "plank_hold", label: "Plank (tenuta)", area: "forza", metric: "time_sec", betterWhen: "higher", protocol: "Tempo di tenuta in appoggio sugli avambracci con allineamento mantenuto." },
  // Endurance
  { id: "run_12min", label: "Corsa 12 minuti (distanza)", area: "endurance", metric: "distance_m", betterWhen: "higher", protocol: "Distanza percorsa in 12 minuti." },
  // Capacita' metabolica (i WOD benchmark restano in benchmarks.ts)
  { id: "row_1min_cal", label: "Remoergometro 1 minuto (calorie)", area: "metabolica", metric: "calories", betterWhen: "higher", protocol: "Calorie massime in 60 secondi." },
  { id: "bike_10cal_time", label: "Bike: tempo per 10 calorie", area: "metabolica", metric: "time_sec", betterWhen: "lower", protocol: "Tempo per accumulare 10 calorie sulla bike." },
  { id: "air_squat_1min", label: "Air squat in 1 minuto", area: "metabolica", metric: "reps", betterWhen: "higher", protocol: "Ripetizioni valide in 60 secondi, profondita' dichiarata." },
  // Mobilita': test di campo misurabili, nessun giudizio clinico
  { id: "knee_to_wall", label: "Knee-to-wall (distanza)", area: "mobilita", metric: "cm", betterWhen: "higher", bilateral: true, protocol: "Distanza massima dell'alluce dalla parete con tallone a terra e ginocchio che tocca la parete." },
  { id: "sit_and_reach", label: "Sit-and-reach", area: "mobilita", metric: "cm", betterWhen: "higher", allowNegative: true, protocol: "Distanza raggiunta rispetto alla linea dei piedi: positiva oltre i piedi, negativa prima dei piedi." },
  { id: "deep_squat_hold", label: "Deep squat (tenuta)", area: "mobilita", metric: "time_sec", betterWhen: "higher", protocol: "Tempo di tenuta della posizione a squat profondo con talloni a terra." },
  // Capacita' motorie
  { id: "broad_jump", label: "Salto in lungo da fermo", area: "capacita_motorie", metric: "cm", betterWhen: "higher", protocol: "Distanza dal punto di stacco all'appoggio del tallone piu' vicino, migliore di 3 tentativi." },
  { id: "vertical_jump", label: "Salto verticale", area: "capacita_motorie", metric: "cm", betterWhen: "higher", protocol: "Altezza del salto con metodo dichiarato (es. segno a parete), migliore di 3 tentativi." },
  { id: "single_leg_stance", label: "Equilibrio monopodalico (occhi aperti)", area: "capacita_motorie", metric: "time_sec", betterWhen: "higher", bilateral: true, protocol: "Tempo di tenuta su una gamba, massimo 60 s." },
  // Misure corporee
  { id: "body_weight", label: "Peso corporeo", area: "antropometria", metric: "kg", betterWhen: "none", protocol: "Peso a digiuno, stessa bilancia e stesso orario se possibile." },
];

const BY_ID = new Map(ASSESSMENT_CATALOG.map((i) => [i.id, i]));
export const itemById = (id: string): AssessmentItem | null => BY_ID.get(id) ?? null;

export type AssessmentKind = "iniziale" | "periodica" | "rivalutazione";
export const KIND_LABEL: Record<AssessmentKind, string> = { iniziale: "Valutazione iniziale", periodica: "Test periodico", rivalutazione: "Rivalutazione" };

export interface AssessmentResult {
  item_id: string;
  label?: string | null; // obbligatorio per i test personalizzati
  area?: AssessmentArea | null;
  metric?: Metric | null;
  better_when?: BetterWhen | null;
  value: number;
  side?: "dx" | "sx" | null;
  note?: string | null;
}
export interface Assessment {
  id: string;
  client_id: string;
  assessed_on: string; // YYYY-MM-DD
  kind: AssessmentKind;
  notes?: string | null;
  results: AssessmentResult[];
}

// Definizione effettiva di un risultato: catalogo, oppure test personalizzato dichiarato nel risultato.
export function definitionOf(r: AssessmentResult): AssessmentItem | null {
  const cat = itemById(r.item_id);
  if (cat) return cat;
  if (r.item_id.startsWith("custom:") && r.label && r.area && r.metric) {
    return { id: r.item_id, label: r.label, area: r.area, metric: r.metric, betterWhen: r.better_when ?? "none", protocol: "Test personalizzato dal trainer", custom: true };
  }
  return null;
}

// ---------- Validazione ----------

export interface ResultInput {
  item_id: string;
  value: unknown; // numero o stringa (tempo "2:05", virgola decimale)
  side?: unknown;
  note?: unknown;
  label?: unknown;
  area?: unknown;
  metric?: unknown;
  better_when?: unknown;
}

const METRIC_MAX: Record<Metric, number> = { kg: 1000, reps: 10000, time_sec: 86400, distance_m: 1_000_000, cm: 1000, calories: 10000, score: 1000 };
const AREAS = Object.keys(AREA_LABEL) as AssessmentArea[];
const METRICS = Object.keys(UNIT_LABEL) as Metric[];

export function validateResult(input: ResultInput): { ok: boolean; errors: string[]; value: AssessmentResult | null } {
  const errors: string[] = [];
  const cat = itemById(String(input.item_id));
  let def: AssessmentItem | null = cat;
  let label: string | null = null;
  let area: AssessmentArea | null = null;
  let metric: Metric | null = null;
  let better: BetterWhen | null = null;

  if (!cat) {
    if (!String(input.item_id).startsWith("custom:")) errors.push("test non presente nel catalogo");
    else {
      label = typeof input.label === "string" ? input.label.trim().slice(0, 80) : "";
      if (!label) errors.push("nome del test personalizzato mancante");
      area = AREAS.includes(input.area as AssessmentArea) ? (input.area as AssessmentArea) : null;
      if (!area) errors.push("area del test personalizzato mancante");
      metric = METRICS.includes(input.metric as Metric) ? (input.metric as Metric) : null;
      if (!metric) errors.push("unita' del test personalizzato mancante");
      better = (["higher", "lower", "none"] as const).includes(input.better_when as BetterWhen) ? (input.better_when as BetterWhen) : null;
      if (!better) errors.push("direzione (meglio se piu' alto/basso/neutra) mancante");
      if (label && area && metric && better) def = { id: String(input.item_id), label, area, metric, betterWhen: better, protocol: "", custom: true };
    }
  }
  if (!def) return { ok: false, errors, value: null };

  let value: number | null = null;
  if (def.metric === "time_sec") {
    const t = parseDurationSec(input.value, "sec");
    if (t == null || Number.isNaN(t)) errors.push("tempo non valido (usa 125, 2:05 o 45s)");
    else value = t;
  } else {
    const raw = typeof input.value === "number" ? String(input.value) : String(input.value ?? "").trim().replace(",", ".");
    const re = def.allowNegative ? /^-?\d+(\.\d+)?$/ : /^\d+(\.\d+)?$/;
    if (!re.test(raw)) errors.push(def.allowNegative ? "valore non valido (numero)" : "valore non valido (numero maggiore o uguale a zero)");
    else value = Number(raw);
  }
  if (value != null) {
    if (Math.abs(value) > METRIC_MAX[def.metric]) errors.push(`valore fuori intervallo (massimo ${METRIC_MAX[def.metric]})`);
    if (def.metric === "reps" && !Number.isInteger(value)) errors.push("le ripetizioni devono essere un numero intero");
    if (def.scoreRange && (value < def.scoreRange.min || value > def.scoreRange.max)) errors.push("punteggio fuori scala");
  }
  let side: "dx" | "sx" | null = null;
  if (input.side != null && input.side !== "") {
    if (input.side !== "dx" && input.side !== "sx") errors.push("lato non valido (dx o sx)");
    else if (!def.bilateral) errors.push("questo test non e' bilaterale");
    else side = input.side;
  }
  if (def.bilateral && side == null) errors.push("indica il lato (dx o sx)");
  if (errors.length || value == null) return { ok: false, errors, value: null };
  return {
    ok: true,
    errors: [],
    value: {
      item_id: def.id,
      label: def.custom ? def.label : null,
      area: def.custom ? def.area : null,
      metric: def.custom ? def.metric : null,
      better_when: def.custom ? def.betterWhen : null,
      value,
      side,
      note: typeof input.note === "string" && input.note.trim() ? input.note.trim().slice(0, 300) : null,
    },
  };
}

// ---------- Confronto e storico ----------

export type Trend = "improved" | "worsened" | "unchanged" | "neutral";
export interface ItemComparison {
  item_id: string;
  label: string;
  side: "dx" | "sx" | null;
  metric: Metric;
  previous: { value: number; date: string } | null;
  current: { value: number; date: string };
  delta: number | null;
  pctChange: number | null; // null se il precedente e' 0
  trend: Trend | null; // null = non confrontabile
  reason?: string; // perche' non confrontabile
}

const key = (r: AssessmentResult) => `${r.item_id}|${r.side ?? ""}`;
const rd = (n: number) => Math.round(n * 100) / 100;

// Confronta l'ultima misura di ogni test con la precedente (stesso test, stesso lato). Solo dati reali.
export function compareLatest(assessments: Assessment[]): ItemComparison[] {
  const sorted = [...assessments].sort((a, b) => (a.assessed_on < b.assessed_on ? -1 : a.assessed_on > b.assessed_on ? 1 : 0));
  const hist = new Map<string, { date: string; r: AssessmentResult }[]>();
  for (const a of sorted) for (const r of a.results) {
    const k = key(r);
    hist.set(k, [...(hist.get(k) || []), { date: a.assessed_on, r }]);
  }
  const out: ItemComparison[] = [];
  for (const [, list] of hist) {
    const cur = list[list.length - 1];
    const prev = list.length > 1 ? list[list.length - 2] : null;
    const def = definitionOf(cur.r);
    if (!def) continue;
    const base: ItemComparison = {
      item_id: def.id,
      label: def.label,
      side: cur.r.side ?? null,
      metric: def.metric,
      previous: prev ? { value: prev.r.value, date: prev.date } : null,
      current: { value: cur.r.value, date: cur.date },
      delta: null,
      pctChange: null,
      trend: null,
    };
    if (!prev) {
      out.push({ ...base, reason: "prima misura: nessun confronto" });
      continue;
    }
    const pdef = definitionOf(prev.r);
    if (!pdef || pdef.metric !== def.metric) {
      out.push({ ...base, reason: "unita' di misura diversa" });
      continue;
    }
    const delta = rd(cur.r.value - prev.r.value);
    const pct = prev.r.value === 0 ? null : rd((delta / prev.r.value) * 100);
    const trend: Trend = delta === 0 ? "unchanged" : def.betterWhen === "none" ? "neutral" : (delta > 0) === (def.betterWhen === "higher") ? "improved" : "worsened";
    out.push({ ...base, delta, pctChange: pct, trend });
  }
  return out.sort((a, b) => a.label.localeCompare(b.label, "it"));
}

export function timeline(assessments: Assessment[], itemId: string, side: "dx" | "sx" | null = null): { date: string; value: number }[] {
  const out: { date: string; value: number }[] = [];
  for (const a of assessments) for (const r of a.results) if (r.item_id === itemId && (r.side ?? null) === side) out.push({ date: a.assessed_on, value: r.value });
  return out.sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0));
}

// Ultimo valore noto per test (e lato), con eta' in giorni: per il profilo e il motore. Nessuna stima dove manca.
export function latestValues(assessments: Assessment[], todayIso: string): { item_id: string; side: "dx" | "sx" | null; value: number; date: string; ageDays: number | null; area: AssessmentArea; metric: Metric }[] {
  const latest = new Map<string, { date: string; r: AssessmentResult }>();
  for (const a of [...assessments].sort((x, y) => (x.assessed_on < y.assessed_on ? -1 : 1))) for (const r of a.results) latest.set(key(r), { date: a.assessed_on, r });
  const out: ReturnType<typeof latestValues> = [];
  for (const { date, r } of latest.values()) {
    const def = definitionOf(r);
    if (!def) continue;
    const a = Date.parse(`${date}T00:00:00Z`);
    const t = Date.parse(`${todayIso.slice(0, 10)}T00:00:00Z`);
    out.push({ item_id: def.id, side: r.side ?? null, value: r.value, date, ageDays: Number.isNaN(a) || Number.isNaN(t) ? null : Math.round((t - a) / 86400000), area: def.area, metric: def.metric });
  }
  return out;
}

// Copertura della valutazione iniziale: quali aree hanno almeno una misura e quali mancano. Non giudica i valori.
export function initialCoverage(assessments: Assessment[]): { area: AssessmentArea; covered: boolean; items: number }[] {
  const initial = assessments.filter((a) => a.kind === "iniziale");
  return (Object.keys(AREA_LABEL) as AssessmentArea[]).map((area) => {
    const n = initial.flatMap((a) => a.results).filter((r) => definitionOf(r)?.area === area).length;
    return { area, covered: n > 0, items: n };
  });
}

// Test da ripetere: ultimo valore piu' vecchio di `staleAfterDays` (soglia provvisoria, da validare).
export const STALE_AFTER_DAYS = 90;
export function dueRetests(assessments: Assessment[], todayIso: string, staleAfterDays = STALE_AFTER_DAYS): { item_id: string; label: string; ageDays: number }[] {
  const seen = new Map<string, { label: string; ageDays: number }>();
  for (const v of latestValues(assessments, todayIso)) {
    if (v.ageDays == null || v.ageDays <= staleAfterDays) continue;
    const def = itemById(v.item_id);
    seen.set(v.item_id, { label: def?.label ?? v.item_id, ageDays: Math.min(seen.get(v.item_id)?.ageDays ?? Infinity, v.ageDays) });
  }
  return [...seen.entries()].map(([item_id, x]) => ({ item_id, ...x })).sort((a, b) => b.ageDays - a.ageDays);
}
