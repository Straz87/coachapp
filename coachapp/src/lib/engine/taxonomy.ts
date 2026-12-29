// Tassonomia ESPLICITA dei movimenti e classificazione delle PRESCRIZIONI nelle tre dimensioni Hybridmethod
// (neurale, muscolare, metabolica). Nessuna attribuzione arbitraria:
//  - ogni movimento del catalogo ha dominio, pattern, ruolo, attrezzatura e se ha un 1RM tracciabile;
//  - la dimensione NON e' una proprieta' fissa dell'esercizio: dipende da COME e' prescritto
//    (ripetizioni, intensita', recupero, durata). `classifyPrescription` applica regole numeriche documentate
//    in docs/AI_ENGINE.md; se i parametri non bastano restituisce `null` (non classificabile), mai un'ipotesi.
// Funzioni pure, nessun accesso al database.

import type { ExerciseRow } from "@/lib/exerciseModel";
import { normalizeName, parsePct } from "@/lib/loadCalc";

export type Dimension = "neurale" | "muscolare" | "metabolica";
export const DIMENSIONS: Dimension[] = ["neurale", "muscolare", "metabolica"];
export const DIMENSION_LABEL: Record<Dimension, string> = { neurale: "Neurale", muscolare: "Muscolare", metabolica: "Metabolica" };

export type EngineDomain = "powerlifting" | "weightlifting" | "ginnastica" | "endurance" | "metcon" | "forza";
export const ENGINE_DOMAINS: EngineDomain[] = ["powerlifting", "weightlifting", "ginnastica", "endurance", "metcon", "forza"];

export type Pattern = "squat" | "hinge" | "push" | "pull" | "olympic" | "overhead" | "core" | "carry" | "monostructural" | "gymnastic-skill" | "conditioning" | "lunge";
export type Role = "main" | "secondary" | "accessory" | "skill" | "conditioning";
export type Implement = "barbell" | "dumbbell" | "kettlebell" | "machine" | "bodyweight" | "cardio";

export type Movement = {
  id: string;
  name: string; // nome canonico (coincide con il nome del massimale in client_maxes quando tracksMax)
  aliases: string[];
  domain: EngineDomain;
  pattern: Pattern;
  role: Role;
  implement: Implement;
  tracksMax: boolean; // ha senso un 1RM / percentuale
  maxCategory: "strength" | "weightlifting" | "gymnastics" | "monostructural" | null; // categoria in client_maxes
  // Movimenti sostitutivi dello stesso pattern (stessa funzione, attrezzatura diversa o carico inferiore).
  substitutes: string[];
};

const M = (m: Omit<Movement, "substitutes" | "aliases" | "maxCategory"> & { aliases?: string[]; substitutes?: string[]; maxCategory?: Movement["maxCategory"] }): Movement => ({
  aliases: [], substitutes: [], maxCategory: m.tracksMax ? (m.domain === "weightlifting" ? "weightlifting" : "strength") : null, ...m,
});

export const MOVEMENTS: Movement[] = [
  // Powerlifting / forza di base
  M({ id: "back_squat", name: "Back Squat", aliases: ["squat", "back squat"], domain: "powerlifting", pattern: "squat", role: "main", implement: "barbell", tracksMax: true, substitutes: ["front_squat", "goblet_squat", "leg_press"] }),
  M({ id: "front_squat", name: "Front Squat", domain: "weightlifting", pattern: "squat", role: "secondary", implement: "barbell", tracksMax: true, substitutes: ["goblet_squat", "back_squat"] }),
  M({ id: "deadlift", name: "Deadlift", aliases: ["stacco", "stacco da terra"], domain: "powerlifting", pattern: "hinge", role: "main", implement: "barbell", tracksMax: true, substitutes: ["romanian_deadlift", "kb_deadlift"] }),
  M({ id: "bench_press", name: "Bench Press", aliases: ["panca", "panca piana"], domain: "powerlifting", pattern: "push", role: "main", implement: "barbell", tracksMax: true, substitutes: ["db_bench_press", "chest_press", "push_up"] }),
  M({ id: "romanian_deadlift", name: "Romanian Deadlift", aliases: ["rdl"], domain: "forza", pattern: "hinge", role: "secondary", implement: "barbell", tracksMax: true, substitutes: ["db_rdl", "kb_deadlift"] }),
  M({ id: "overhead_press", name: "Overhead Press", aliases: ["strict press", "military press"], domain: "forza", pattern: "overhead", role: "secondary", implement: "barbell", tracksMax: true, substitutes: ["db_shoulder_press", "pike_push_up"] }),
  M({ id: "barbell_row", name: "Barbell Row", aliases: ["rematore"], domain: "forza", pattern: "pull", role: "secondary", implement: "barbell", tracksMax: true, substitutes: ["db_row", "seated_row"] }),
  // Weightlifting
  M({ id: "snatch", name: "Snatch", aliases: ["strappo"], domain: "weightlifting", pattern: "olympic", role: "main", implement: "barbell", tracksMax: true, substitutes: ["power_snatch", "snatch_pull"] }),
  M({ id: "clean_and_jerk", name: "Clean & Jerk", aliases: ["slancio", "clean and jerk"], domain: "weightlifting", pattern: "olympic", role: "main", implement: "barbell", tracksMax: true, substitutes: ["power_clean", "clean_pull"] }),
  M({ id: "power_snatch", name: "Power Snatch", domain: "weightlifting", pattern: "olympic", role: "secondary", implement: "barbell", tracksMax: true, substitutes: ["snatch_pull"] }),
  M({ id: "power_clean", name: "Power Clean", domain: "weightlifting", pattern: "olympic", role: "secondary", implement: "barbell", tracksMax: true, substitutes: ["clean_pull"] }),
  M({ id: "snatch_pull", name: "Snatch Pull", domain: "weightlifting", pattern: "hinge", role: "accessory", implement: "barbell", tracksMax: false }),
  M({ id: "clean_pull", name: "Clean Pull", domain: "weightlifting", pattern: "hinge", role: "accessory", implement: "barbell", tracksMax: false }),
  M({ id: "push_jerk", name: "Push Jerk", domain: "weightlifting", pattern: "overhead", role: "secondary", implement: "barbell", tracksMax: true, substitutes: ["push_press"] }),
  M({ id: "push_press", name: "Push Press", domain: "weightlifting", pattern: "overhead", role: "secondary", implement: "barbell", tracksMax: true, substitutes: ["db_shoulder_press"] }),
  // Accessori / palestra
  M({ id: "goblet_squat", name: "Goblet Squat", domain: "forza", pattern: "squat", role: "accessory", implement: "dumbbell", tracksMax: false, substitutes: ["bodyweight_squat"] }),
  M({ id: "leg_press", name: "Leg Press", domain: "forza", pattern: "squat", role: "accessory", implement: "machine", tracksMax: false }),
  M({ id: "split_squat", name: "Split Squat", domain: "forza", pattern: "lunge", role: "accessory", implement: "bodyweight", tracksMax: false }),
  M({ id: "reverse_lunge", name: "Reverse Lunge", domain: "forza", pattern: "lunge", role: "accessory", implement: "bodyweight", tracksMax: false }),
  M({ id: "db_rdl", name: "Dumbbell Romanian Deadlift", domain: "forza", pattern: "hinge", role: "accessory", implement: "dumbbell", tracksMax: false }),
  M({ id: "kb_deadlift", name: "Kettlebell Deadlift", domain: "forza", pattern: "hinge", role: "accessory", implement: "kettlebell", tracksMax: false }),
  M({ id: "kb_swing", name: "Kettlebell Swing", domain: "metcon", pattern: "hinge", role: "conditioning", implement: "kettlebell", tracksMax: false }),
  M({ id: "db_bench_press", name: "Dumbbell Bench Press", aliases: ["dumbbell floor press"], domain: "forza", pattern: "push", role: "accessory", implement: "dumbbell", tracksMax: false }),
  M({ id: "chest_press", name: "Chest Press", domain: "forza", pattern: "push", role: "accessory", implement: "machine", tracksMax: false }),
  M({ id: "db_shoulder_press", name: "Dumbbell Shoulder Press", domain: "forza", pattern: "overhead", role: "accessory", implement: "dumbbell", tracksMax: false }),
  M({ id: "db_row", name: "Dumbbell Row", domain: "forza", pattern: "pull", role: "accessory", implement: "dumbbell", tracksMax: false }),
  M({ id: "seated_row", name: "Seated Row", domain: "forza", pattern: "pull", role: "accessory", implement: "machine", tracksMax: false }),
  M({ id: "lat_machine", name: "Lat Machine", aliases: ["lat pulldown"], domain: "forza", pattern: "pull", role: "accessory", implement: "machine", tracksMax: false }),
  M({ id: "push_up", name: "Push-up", aliases: ["piegamenti"], domain: "ginnastica", pattern: "push", role: "accessory", implement: "bodyweight", tracksMax: false, maxCategory: "gymnastics" }),
  M({ id: "pike_push_up", name: "Pike Push-up", domain: "ginnastica", pattern: "overhead", role: "accessory", implement: "bodyweight", tracksMax: false }),
  M({ id: "bodyweight_squat", name: "Squat a corpo libero", aliases: ["air squat"], domain: "forza", pattern: "squat", role: "accessory", implement: "bodyweight", tracksMax: false }),
  M({ id: "glute_bridge", name: "Glute Bridge", domain: "forza", pattern: "hinge", role: "accessory", implement: "bodyweight", tracksMax: false }),
  M({ id: "dead_bug", name: "Dead Bug", domain: "forza", pattern: "core", role: "accessory", implement: "bodyweight", tracksMax: false }),
  M({ id: "side_plank", name: "Side Plank", domain: "forza", pattern: "core", role: "accessory", implement: "bodyweight", tracksMax: false }),
  M({ id: "farmer_carry", name: "Farmer Carry", domain: "forza", pattern: "carry", role: "accessory", implement: "dumbbell", tracksMax: false }),
  // Ginnastica
  M({ id: "pull_up", name: "Pull-up", aliases: ["trazioni", "strict pull-up"], domain: "ginnastica", pattern: "pull", role: "main", implement: "bodyweight", tracksMax: true, maxCategory: "gymnastics", substitutes: ["lat_machine", "db_row"] }),
  M({ id: "chest_to_bar", name: "Chest to Bar Pull-up", aliases: ["ctb"], domain: "ginnastica", pattern: "pull", role: "secondary", implement: "bodyweight", tracksMax: true, maxCategory: "gymnastics", substitutes: ["pull_up"] }),
  M({ id: "muscle_up", name: "Muscle-up", aliases: ["bar muscle-up", "ring muscle-up"], domain: "ginnastica", pattern: "gymnastic-skill", role: "skill", implement: "bodyweight", tracksMax: true, maxCategory: "gymnastics", substitutes: ["chest_to_bar"] }),
  M({ id: "hspu", name: "Handstand Push-up", aliases: ["hspu"], domain: "ginnastica", pattern: "overhead", role: "main", implement: "bodyweight", tracksMax: true, maxCategory: "gymnastics", substitutes: ["pike_push_up"] }),
  M({ id: "handstand_walk", name: "Handstand Walk", domain: "ginnastica", pattern: "gymnastic-skill", role: "skill", implement: "bodyweight", tracksMax: false }),
  M({ id: "toes_to_bar", name: "Toes to Bar", aliases: ["t2b"], domain: "ginnastica", pattern: "core", role: "secondary", implement: "bodyweight", tracksMax: true, maxCategory: "gymnastics" }),
  M({ id: "ring_dip", name: "Ring Dip", aliases: ["dip"], domain: "ginnastica", pattern: "push", role: "secondary", implement: "bodyweight", tracksMax: true, maxCategory: "gymnastics", substitutes: ["push_up"] }),
  M({ id: "hollow_hold", name: "Hollow Hold", domain: "ginnastica", pattern: "core", role: "accessory", implement: "bodyweight", tracksMax: false }),
  // Endurance / monostrutturali
  M({ id: "run", name: "Corsa", aliases: ["running", "run"], domain: "endurance", pattern: "monostructural", role: "main", implement: "cardio", tracksMax: true, maxCategory: "monostructural", substitutes: ["row", "bike"] }),
  M({ id: "row", name: "Row", aliases: ["remoergometro", "rower"], domain: "endurance", pattern: "monostructural", role: "main", implement: "cardio", tracksMax: true, maxCategory: "monostructural", substitutes: ["bike"] }),
  M({ id: "bike", name: "Bike", aliases: ["assault bike", "air bike", "cyclette"], domain: "endurance", pattern: "monostructural", role: "main", implement: "cardio", tracksMax: true, maxCategory: "monostructural", substitutes: ["row"] }),
  M({ id: "ski", name: "SkiErg", aliases: ["ski erg"], domain: "endurance", pattern: "monostructural", role: "main", implement: "cardio", tracksMax: true, maxCategory: "monostructural" }),
  M({ id: "jump_rope", name: "Salto con la corda", aliases: ["double under", "du"], domain: "endurance", pattern: "monostructural", role: "conditioning", implement: "bodyweight", tracksMax: false }),
  // Metcon
  M({ id: "burpee", name: "Burpee", domain: "metcon", pattern: "conditioning", role: "conditioning", implement: "bodyweight", tracksMax: false }),
  M({ id: "thruster", name: "Thruster", domain: "metcon", pattern: "conditioning", role: "conditioning", implement: "barbell", tracksMax: true, substitutes: ["db_thruster"] }),
  M({ id: "db_thruster", name: "Dumbbell Thruster", domain: "metcon", pattern: "conditioning", role: "conditioning", implement: "dumbbell", tracksMax: false }),
  M({ id: "wall_ball", name: "Wall Ball", domain: "metcon", pattern: "conditioning", role: "conditioning", implement: "bodyweight", tracksMax: false }),
  M({ id: "box_jump", name: "Box Jump", domain: "metcon", pattern: "conditioning", role: "conditioning", implement: "bodyweight", tracksMax: false }),
  M({ id: "step_up", name: "Step-up", domain: "metcon", pattern: "lunge", role: "conditioning", implement: "bodyweight", tracksMax: false }),
  M({ id: "mountain_climber", name: "Mountain Climber", domain: "metcon", pattern: "conditioning", role: "conditioning", implement: "bodyweight", tracksMax: false }),
];

const BY_ID = new Map(MOVEMENTS.map((m) => [m.id, m]));
const BY_NAME = new Map<string, Movement>();
for (const m of MOVEMENTS) {
  BY_NAME.set(normalizeName(m.name), m);
  for (const a of m.aliases) if (!BY_NAME.has(normalizeName(a))) BY_NAME.set(normalizeName(a), m);
}

export const movementById = (id: string): Movement | null => BY_ID.get(id) ?? null;
// Corrispondenza ESATTA su nome canonico o alias normalizzato: niente "somiglianze" che potrebbero attribuire dati sbagliati.
export const findMovement = (name: string | null | undefined): Movement | null => (name ? BY_NAME.get(normalizeName(name)) ?? null : null);

export type EquipmentTag = "barbell" | "dumbbells" | "kettlebells" | "machines" | "bodyweight" | "rower" | "bike" | "running";
// Un movimento e' eseguibile se l'attrezzatura dichiarata lo consente. Senza attrezzatura dichiarata si assume solo corpo libero (prudente).
export function isAvailable(m: Movement, equipment: EquipmentTag[]): boolean {
  if (m.implement === "bodyweight") return true;
  if (m.implement === "barbell") return equipment.includes("barbell");
  if (m.implement === "dumbbell") return equipment.includes("dumbbells");
  if (m.implement === "kettlebell") return equipment.includes("kettlebells");
  if (m.implement === "machine") return equipment.includes("machines");
  if (m.implement === "cardio") {
    if (m.id === "row") return equipment.includes("rower");
    if (m.id === "bike") return equipment.includes("bike");
    if (m.id === "run") return equipment.includes("running") || true; // la corsa non richiede attrezzatura
    return equipment.includes("rower") || equipment.includes("bike");
  }
  return true;
}

// ---------- Classificazione della PRESCRIZIONE nelle tre dimensioni --------------------------------
// Regole numeriche (verificabili, vedi docs/AI_ENGINE.md §Tassonomia):
//  NEURALE    forza/potenza/tecnica con carico sostanzioso e poche ripetizioni: reps <= 5 con (%1RM >= 70 oppure RPE >= 6,5)
//             e recupero >= 90" (o non indicato); per movimenti tecnici (olimpici, skill) reps <= 3 con recupero >= 90".
//  MUSCOLARE  volume/ipertrofia/forza-resistenza: 6 <= reps <= 15 con carico (%1RM 55..84 oppure RPE 6..9) e recupero 45..180".
//  METABOLICA lavoro a densita'/tempo: schemi AMRAP/EMOM/E2MOM/Tabata/For Time/Intervalli, oppure lavoro continuo/ripetute di
//             endurance (distanza/tempo/calorie), oppure reps > 15.
// Se i parametri non permettono di applicare nessuna regola: null (non classificabile).
export type DimensionResult = { dimension: Dimension; why: string };

function restSeconds(raw: string): number | null {
  const s = String(raw || "").trim().toLowerCase();
  if (!s) return null;
  const mm = s.match(/^(\d+)\s*'\s*(\d+)?/);
  if (mm) return Number(mm[1]) * 60 + (mm[2] ? Number(mm[2]) : 0);
  const n = s.match(/(\d+(?:[.,]\d+)?)/);
  if (!n) return null;
  const v = Number(n[1].replace(",", "."));
  if (/min/.test(s) || /'/.test(s)) return v * 60;
  return v; // secondi (s, ", o senza unita')
}
function repsMax(raw: string): number | null {
  if (!raw) return null;
  const nums = String(raw).match(/\d+/g);
  if (!nums) return null;
  if (String(raw).includes("+")) return nums.reduce((a, b) => a + Number(b), 0);
  return Math.max(...nums.map(Number));
}

export function classifyPrescription(r: Pick<ExerciseRow, "name" | "kind" | "scheme" | "sets" | "reps" | "pct" | "rpe" | "rest" | "distance" | "calories" | "time" | "cluster">): DimensionResult | null {
  const timed = ["amrap", "emom", "e2mom", "tabata", "fortime", "intervals"].includes(r.scheme);
  if (timed) return { dimension: "metabolica", why: `schema a tempo/densita' (${r.scheme})` };
  if (r.kind === "endurance") {
    if (r.distance || r.time || r.calories) return { dimension: "metabolica", why: "lavoro di endurance (distanza/tempo/calorie)" };
    return null;
  }
  const reps = r.scheme === "cluster" && r.cluster ? repsMax(r.cluster.split("+")[0]) : repsMax(r.reps);
  const pct = parsePct(r.pct);
  const rpe = r.rpe ? Number(String(r.rpe).replace(",", ".")) : null;
  const rest = restSeconds(r.rest);
  if (reps == null) return null;
  const mov = findMovement(r.name);
  const technical = !!mov && (mov.pattern === "olympic" || mov.pattern === "gymnastic-skill");
  if (reps <= 5 && ((pct != null && pct >= 70) || (rpe != null && rpe >= 6.5)) && (rest == null || rest >= 90)) return { dimension: "neurale", why: `${reps} rip. con carico sostanzioso (${pct != null ? `${pct}%` : `RPE ${rpe}`}) e recupero lungo` };
  if (technical && reps <= 3 && (rest == null || rest >= 90)) return { dimension: "neurale", why: "movimento tecnico a basse ripetizioni con recupero completo" };
  if (reps > 15) return { dimension: "metabolica", why: `${reps} ripetizioni: lavoro di densita'/resistenza` };
  if (reps >= 6 && reps <= 15) {
    const loaded = (pct != null && pct >= 55 && pct <= 84) || (rpe != null && rpe >= 6 && rpe <= 9);
    if (loaded && (rest == null || (rest >= 45 && rest <= 180))) return { dimension: "muscolare", why: `${reps} rip. con carico moderato (${pct != null ? `${pct}%` : `RPE ${rpe}`})` };
  }
  return null;
}

// Distribuzione per dimensione di un insieme di righe: chi non e' classificabile resta fuori e viene contato a parte.
export function dimensionMix(rows: Parameters<typeof classifyPrescription>[0][]): { counts: Record<Dimension, number>; unclassified: number; total: number } {
  const counts: Record<Dimension, number> = { neurale: 0, muscolare: 0, metabolica: 0 };
  let unclassified = 0;
  for (const r of rows) {
    const c = classifyPrescription(r);
    if (c) counts[c.dimension] += 1;
    else unclassified += 1;
  }
  return { counts, unclassified, total: rows.length };
}
