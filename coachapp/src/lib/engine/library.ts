// Exercise Library: varianti, regressioni/progressioni, attrezzatura, categoria e disciplina.
// Estende la tassonomia (taxonomy.ts) SENZA duplicarla: i movimenti restano definiti li';
// qui ci sono solo relazioni tra movimenti e modificatori di esecuzione.
//
// REGOLA: ogni voce ha uno stato di validazione esplicito.
//   "proposta"  = pratica comune di allenamento, messa qui come PUNTO DI PARTENZA, NON ancora convalidata dal trainer;
//   "validata"  = confermata esplicitamente da Domenico (oggi nessuna).
// Il motore NON usa le voci "proposta" per decidere da solo: le mostra come suggerimento e le usa nei
// suggerimenti di adattamento solo se il trainer lo abilita (`includeProposed`).
// I criteri numerici di avanzamento sono PROPOSTE da confermare: non sono valori metodologici definitivi.

import { movementById, MOVEMENTS, type Movement, type Pattern, type Role, type Implement, type EngineDomain } from "./taxonomy";

export type ValidationStatus = "proposta" | "validata";

export const DOMAIN_LABEL: Record<EngineDomain, string> = {
  powerlifting: "Powerlifting",
  weightlifting: "Weightlifting",
  ginnastica: "Ginnastica",
  endurance: "Endurance",
  metcon: "Metcon / WOD",
  forza: "Forza generale",
};
export const PATTERN_LABEL: Record<Pattern, string> = {
  squat: "Squat",
  hinge: "Hinge (stacco)",
  push: "Spinta orizzontale",
  pull: "Trazione",
  olympic: "Sollevamenti olimpici",
  overhead: "Spinta verticale",
  core: "Core",
  carry: "Trasporti",
  monostructural: "Monostrutturale",
  "gymnastic-skill": "Skill ginnastica",
  conditioning: "Condizionamento",
  lunge: "Affondi / monolaterale",
};
export const ROLE_LABEL: Record<Role, string> = { main: "Principale", secondary: "Secondario", accessory: "Accessorio", skill: "Skill", conditioning: "Condizionamento" };
export const IMPLEMENT_LABEL: Record<Implement, string> = { barbell: "Bilanciere", dumbbell: "Manubri", kettlebell: "Kettlebell", machine: "Macchinari", bodyweight: "Corpo libero", cardio: "Cardio" };

// ---------- Attrezzatura aggiuntiva (descrittiva, fattuale) ----------
// Oltre all'attrezzo principale (implement) alcuni movimenti richiedono strutture specifiche.
export const EXTRA_EQUIPMENT: Record<string, string[]> = {
  pull_up: ["sbarra per trazioni"],
  chest_to_bar: ["sbarra per trazioni"],
  muscle_up: ["sbarra per trazioni o anelli"],
  toes_to_bar: ["sbarra per trazioni"],
  ring_dip: ["anelli"],
  hspu: ["parete"],
  handstand_walk: ["spazio libero", "parete (per le progressioni)"],
  box_jump: ["box"],
  step_up: ["box o panca"],
  wall_ball: ["palla medica", "parete"],
  jump_rope: ["corda"],
  lat_machine: ["lat machine"],
  seated_row: ["rematore a cavi"],
  bench_press: ["panca", "rack"],
  back_squat: ["rack"],
  front_squat: ["rack"],
  overhead_press: ["rack"],
  chest_press: ["chest press"],
  leg_press: ["leg press"],
  run: ["spazio o tapis roulant"],
  row: ["remoergometro"],
  bike: ["bike (air/assault o cyclette)"],
  ski: ["SkiErg"],
};
export const equipmentFor = (movementId: string): string[] => {
  const m = movementById(movementId);
  if (!m) return [];
  return [IMPLEMENT_LABEL[m.implement], ...(EXTRA_EQUIPMENT[movementId] || [])].filter((x, i, a) => a.indexOf(x) === i);
};

// ---------- Modificatori di esecuzione (varianti) ----------
export type VariantDirection = "harder" | "easier" | "different";
export interface VariantModifier {
  id: string;
  label: string;
  description: string; // definizione fattuale
  direction: VariantDirection;
  appliesTo: Pattern[];
  needsParam?: string; // parametro che sceglie il trainer (nessun valore predefinito)
  validation: ValidationStatus;
}
export const VARIANT_MODIFIERS: VariantModifier[] = [
  { id: "pause", label: "Con pausa", description: "Pausa isometrica nel punto indicato (es. buca dello squat, petto sulla panca) prima di ripartire.", direction: "harder", appliesTo: ["squat", "hinge", "push", "olympic", "overhead"], needsParam: "durata della pausa (s)", validation: "proposta" },
  { id: "tempo", label: "Con cadenza", description: "Cadenza prescritta di discesa, pausa, salita e pausa in alto (campo Tempo, es. 30X1).", direction: "harder", appliesTo: ["squat", "hinge", "push", "pull", "lunge", "overhead"], needsParam: "cadenza (es. 30X1)", validation: "proposta" },
  { id: "deficit", label: "Da rialzo (deficit)", description: "Partenza da una pedana rialzata: aumenta il range di movimento.", direction: "harder", appliesTo: ["hinge"], validation: "proposta" },
  { id: "from_blocks", label: "Da rialzi / hang", description: "Partenza da sospensione (hang) o da blocchi: riduce il range o isola una fase del gesto.", direction: "different", appliesTo: ["olympic", "hinge"], needsParam: "altezza di partenza", validation: "proposta" },
  { id: "power", label: "Power (senza squat completo)", description: "Ricezione sopra il parallelo invece che a squat completo.", direction: "easier", appliesTo: ["olympic"], validation: "proposta" },
  { id: "one_and_half", label: "Ripetizione e mezza", description: "Ogni ripetizione comprende una discesa, una risalita parziale, una nuova discesa e la risalita completa.", direction: "harder", appliesTo: ["squat", "push"], validation: "proposta" },
  { id: "unilateral", label: "Monolaterale", description: "Esecuzione con un arto alla volta.", direction: "different", appliesTo: ["squat", "hinge", "push", "pull", "lunge", "overhead"], validation: "proposta" },
  { id: "assisted", label: "Assistito", description: "Con assistenza (elastico, macchina o appoggio) che riduce il carico effettivo.", direction: "easier", appliesTo: ["pull", "push", "gymnastic-skill", "core"], validation: "proposta" },
  { id: "weighted", label: "Zavorrato", description: "Movimento a corpo libero con carico esterno aggiunto (registrato come zavorra).", direction: "harder", appliesTo: ["pull", "push", "squat", "core", "lunge"], validation: "proposta" },
  { id: "tempo_eccentric", label: "Solo eccentrica", description: "Si esegue solo la fase di discesa controllata (negativa) con durata prescritta.", direction: "easier", appliesTo: ["pull", "push", "gymnastic-skill", "core"], needsParam: "durata della discesa (s)", validation: "proposta" },
];
export const variantsFor = (movementId: string): VariantModifier[] => {
  const m = movementById(movementId);
  return m ? VARIANT_MODIFIERS.filter((v) => v.appliesTo.includes(m.pattern)) : [];
};

// ---------- Catene di progressione ----------
export interface ProgressionStep {
  movementId?: string; // presente nel catalogo: selezionabile dal motore
  label: string; // sempre presente; per i passi fuori catalogo e' l'unico dato
  inCatalog: boolean;
  note?: string;
}
export interface AdvanceCriterion {
  kind: "unbroken_sets" | "hold_seconds" | "quality";
  // Valori SUGGERITI (proposta): il trainer li sostituisce con i propri.
  suggested: { sets?: number; reps?: number; holdSec?: number; rpeMax?: number };
  description: string;
}
export interface ProgressionChain {
  id: string;
  label: string;
  discipline: EngineDomain;
  steps: ProgressionStep[]; // dal piu' facile al piu' difficile
  advance: AdvanceCriterion;
  validation: ValidationStatus;
  source: string; // origine della proposta, per trasparenza
}

const S = (movementId: string, note?: string): ProgressionStep => ({ movementId, label: movementById(movementId)?.name ?? movementId, inCatalog: true, note });
const F = (label: string, note?: string): ProgressionStep => ({ label, inCatalog: false, note });
const SRC = "Pratica comune di allenamento; proposta del sistema, da validare con Domenico.";

export const PROGRESSION_CHAINS: ProgressionChain[] = [
  {
    id: "pull_vertical",
    label: "Trazione alla sbarra",
    discipline: "ginnastica",
    steps: [F("Trazioni inverse (ring row)"), F("Trazione assistita con elastico"), F("Negative (solo eccentrica)"), S("pull_up"), S("chest_to_bar"), S("muscle_up", "skill: richiede trazione esplosiva e transizione")],
    advance: { kind: "unbroken_sets", suggested: { sets: 3, reps: 8, rpeMax: 8 }, description: "Avanza quando completa le serie programmate senza pause e con esecuzione pulita entro l'RPE indicato." },
    validation: "proposta",
    source: SRC,
  },
  {
    id: "push_vertical",
    label: "Spinta verticale in verticale",
    discipline: "ginnastica",
    steps: [S("pike_push_up"), F("Pike push-up con piedi rialzati"), F("HSPU con appoggio dei piedi al muro e deficit ridotto"), S("hspu")],
    advance: { kind: "unbroken_sets", suggested: { sets: 3, reps: 6, rpeMax: 8 }, description: "Avanza quando completa le serie senza pause con ampiezza costante." },
    validation: "proposta",
    source: SRC,
  },
  {
    id: "push_horizontal_bw",
    label: "Spinta orizzontale a corpo libero",
    discipline: "ginnastica",
    steps: [F("Push-up in appoggio rialzato"), S("push_up"), F("Push-up con piedi rialzati"), S("ring_dip", "richiede stabilita' alle anelli")],
    advance: { kind: "unbroken_sets", suggested: { sets: 3, reps: 12, rpeMax: 8 }, description: "Avanza quando completa le serie senza pause." },
    validation: "proposta",
    source: SRC,
  },
  {
    id: "core_hanging",
    label: "Core: dal pavimento alla sbarra",
    discipline: "ginnastica",
    steps: [S("dead_bug"), S("hollow_hold"), F("Sollevamento ginocchia alla sbarra"), S("toes_to_bar")],
    advance: { kind: "hold_seconds", suggested: { sets: 3, holdSec: 30, rpeMax: 8 }, description: "Per le tenute: avanza quando mantiene la posizione corretta per il tempo indicato; per i movimenti dinamici, serie pulite senza pause." },
    validation: "proposta",
    source: SRC,
  },
  {
    id: "squat_pattern",
    label: "Squat: dal corpo libero al bilanciere",
    discipline: "forza",
    steps: [S("bodyweight_squat"), S("goblet_squat"), S("front_squat"), S("back_squat")],
    advance: { kind: "quality", suggested: { sets: 3, reps: 10, rpeMax: 7 }, description: "Avanza quando completa le serie con tecnica costante e RPE entro il limite; passaggi di carico decisi dal trainer." },
    validation: "proposta",
    source: SRC,
  },
  {
    id: "hinge_pattern",
    label: "Hinge: dal ponte glutei allo stacco",
    discipline: "forza",
    steps: [S("glute_bridge"), S("kb_deadlift"), S("romanian_deadlift"), S("deadlift")],
    advance: { kind: "quality", suggested: { sets: 3, reps: 8, rpeMax: 7 }, description: "Avanza con schiena neutra mantenuta e RPE entro il limite." },
    validation: "proposta",
    source: SRC,
  },
  {
    id: "push_horizontal_load",
    label: "Spinta orizzontale con carico",
    discipline: "forza",
    steps: [S("push_up"), S("db_bench_press"), S("bench_press")],
    advance: { kind: "quality", suggested: { sets: 3, reps: 10, rpeMax: 7 }, description: "Avanza con esecuzione completa e RPE entro il limite." },
    validation: "proposta",
    source: SRC,
  },
];

const BY_CHAIN = new Map(PROGRESSION_CHAINS.map((c) => [c.id, c]));
export const chainById = (id: string): ProgressionChain | null => BY_CHAIN.get(id) ?? null;
export const chainsFor = (movementId: string, opts: { includeProposed?: boolean } = {}): ProgressionChain[] =>
  PROGRESSION_CHAINS.filter((c) => (opts.includeProposed || c.validation === "validata") && c.steps.some((s) => s.movementId === movementId));

export interface Neighbors {
  chainId: string;
  regression: ProgressionStep | null; // un passo piu' facile
  progression: ProgressionStep | null; // un passo piu' difficile
  validation: ValidationStatus;
}
// Passo piu' facile / piu' difficile di un movimento, per catena. Senza `includeProposed` restituisce solo voci validate.
export function neighborsOf(movementId: string, opts: { includeProposed?: boolean } = {}): Neighbors[] {
  return chainsFor(movementId, opts).map((c) => {
    const i = c.steps.findIndex((s) => s.movementId === movementId);
    return { chainId: c.id, regression: i > 0 ? c.steps[i - 1] : null, progression: i < c.steps.length - 1 ? c.steps[i + 1] : null, validation: c.validation };
  });
}

export type VariantSignal = "too_hard" | "too_easy";
export interface VariantSuggestion {
  movementId: string;
  signal: VariantSignal;
  chainId: string;
  target: ProgressionStep;
  validation: ValidationStatus;
  criterion: AdvanceCriterion;
}
// Suggerisce il passo adiacente: mai applicato automaticamente, solo proposto al trainer.
export function suggestVariantMove(movementId: string, signal: VariantSignal, opts: { includeProposed?: boolean } = {}): VariantSuggestion[] {
  const out: VariantSuggestion[] = [];
  for (const n of neighborsOf(movementId, opts)) {
    const target = signal === "too_hard" ? n.regression : n.progression;
    if (!target) continue;
    out.push({ movementId, signal, chainId: n.chainId, target, validation: n.validation, criterion: chainById(n.chainId)!.advance });
  }
  return out;
}

// ---------- Scheda completa di un movimento ----------
export interface MovementCard {
  movement: Movement;
  disciplineLabel: string;
  patternLabel: string;
  roleLabel: string;
  equipment: string[];
  variants: VariantModifier[];
  substitutes: Movement[]; // stessa funzione, definiti nella tassonomia
  chains: { chain: ProgressionChain; regression: ProgressionStep | null; progression: ProgressionStep | null }[];
}
export function movementCard(movementId: string, opts: { includeProposed?: boolean } = { includeProposed: true }): MovementCard | null {
  const m = movementById(movementId);
  if (!m) return null;
  return {
    movement: m,
    disciplineLabel: DOMAIN_LABEL[m.domain],
    patternLabel: PATTERN_LABEL[m.pattern],
    roleLabel: ROLE_LABEL[m.role],
    equipment: equipmentFor(m.id),
    variants: variantsFor(m.id),
    substitutes: m.substitutes.map((id) => movementById(id)).filter((x): x is Movement => !!x),
    chains: chainsFor(m.id, opts).map((chain) => {
      const i = chain.steps.findIndex((s) => s.movementId === m.id);
      return { chain, regression: i > 0 ? chain.steps[i - 1] : null, progression: i < chain.steps.length - 1 ? chain.steps[i + 1] : null };
    }),
  };
}

// Movimenti che non appartengono ad alcuna catena (per far vedere cosa manca al catalogo).
export const movementsWithoutChain = (): Movement[] => MOVEMENTS.filter((m) => !PROGRESSION_CHAINS.some((c) => c.steps.some((s) => s.movementId === m.id)));
