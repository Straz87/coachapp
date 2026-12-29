// Costruzione deterministica di UNA seduta: scelta dei movimenti dal catalogo (attrezzatura, preferenze, rotazione) e
// prescrizione dai parametri del metodo (livello, dimensione, microciclo, massimali registrati). Produce blocchi compatibili
// con l'editor e con le analisi (meta.exercises, scores, timer, exerciseName). Ogni scelta e' accompagnata da un motivo.

import { emptyBlock, type Block, type ScoreConfig, type TimerConfig } from "@/lib/workoutTypes";
import { exercisesToHtml, newExercise, type ExerciseRow, type ExKind } from "@/lib/exerciseModel";
import { MOVEMENTS, isAvailable, movementById, type Dimension, type EngineDomain, type EquipmentTag, type Movement } from "@/lib/engine/taxonomy";
import type { Level, MethodConfig, Range } from "@/lib/engine/method";
import type { Microcycle } from "@/lib/engine/periodization";

export type BuildContext = {
  method: MethodConfig;
  level: Level;
  equipment: EquipmentTag[];
  minutes: number; // durata seduta
  maxByMovement: Map<string, { kg: number }>; // 1RM REGISTRATI per id movimento
  preferred: string[];
  disliked: string[];
  micro: Microcycle;
  fatigueHigh: boolean; // risposta registrata agli allenamenti: fatica media alta -> volume ridotto
  sessionIndex: number; // indice nella settimana (per la rotazione dei pattern)
  recentMovements: Set<string>; // movimenti gia' usati di recente (storico): si preferisce variare
  forced?: string[]; // scelte esplicite (es. proposte dall'AI) tra i movimenti del catalogo: hanno la precedenza se disponibili
};

export type BuiltSession = {
  title: string;
  activityType: string;
  focus: string; // es. "Neurale · Powerlifting"
  dimension: Dimension;
  domain: EngineDomain;
  blocks: Block[];
  movementIds: string[];
  why: string[]; // motivazioni in italiano
  needsMax: string[]; // movimenti con %1RM richiesto ma senza massimale registrato (resta RPE)
};

const mid = (r: Range) => (r[0] + r[1]) / 2;
const round1 = (n: number) => Math.round(n * 10) / 10;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const rangeText = (r: Range) => (r[0] === r[1] ? String(r[0]) : `${r[0]}-${r[1]}`);
const restText = (sec: number) => (sec < 60 ? `${sec}"` : sec % 60 === 0 ? `${sec / 60}'` : `${Math.floor(sec / 60)}'${sec % 60}"`);

function row(kind: ExKind, scheme: ExerciseRow["scheme"], name: string, p: Partial<ExerciseRow>): ExerciseRow {
  return { ...newExercise(kind), scheme, name, ...p };
}

function mkBlock(type: string, rows: ExerciseRow[], opts: { exerciseName?: string | null; rpe?: number | null; timer?: TimerConfig | null; scores?: ScoreConfig[]; duration?: number; focus?: string; intensity?: string; extraHtml?: string } = {}): Block {
  return {
    ...emptyBlock(),
    type,
    description: exercisesToHtml(rows) + (opts.extraHtml || ""),
    exerciseName: opts.exerciseName ?? null,
    rpe: opts.rpe ?? null,
    timer: opts.timer ?? null,
    scores: opts.scores ?? [],
    meta: { exercises: rows, ...(opts.duration ? { duration: String(opts.duration) } : {}), ...(opts.focus ? { focus: opts.focus } : {}), ...(opts.intensity ? { intensity: opts.intensity } : {}) },
  };
}
const pesoScore = (sets: number): ScoreConfig => ({ type: "peso", target: "", sets, aggregation: "elenco" });

function pickMovement(ctx: BuildContext, pool: Movement[], salt: number): Movement | null {
  const ok = pool.filter((m) => isAvailable(m, ctx.equipment) && !ctx.disliked.includes(m.id));
  if (!ok.length) return null;
  const forced = ok.filter((m) => ctx.forced?.includes(m.id));
  if (forced.length) return forced[salt % forced.length];
  const preferred = ok.filter((m) => ctx.preferred.includes(m.id));
  const fresh = ok.filter((m) => !ctx.recentMovements.has(m.id));
  const list = preferred.length ? preferred : fresh.length ? fresh : ok;
  return list[salt % list.length];
}
const byDomain = (d: EngineDomain, roles: Movement["role"][], patterns?: Movement["pattern"][]) => MOVEMENTS.filter((m) => m.domain === d && roles.includes(m.role) && (!patterns || patterns.includes(m.pattern)));

// Prescrizione di forza per un movimento: percentuale solo con 1RM registrato, altrimenti RPE.
function strengthPrescription(ctx: BuildContext, mov: Movement, dim: "neurale" | "muscolare"): { row: ExerciseRow; usedMax: boolean; sets: number } {
  const base = ctx.method.strength[ctx.level][dim];
  const m = ctx.micro;
  const p = ctx.method.periodization;
  const sets = Math.max(1, Math.round(mid(base.sets) * m.volumeFactor * (ctx.fatigueHigh ? 0.85 : 1)));
  const reps = Math.round(dim === "neurale" ? base.reps[0] + (base.reps[1] - base.reps[0]) * (m.phase === "realizzazione" ? 0 : 0.5) : mid(base.reps));
  const rpe = round1(clamp(mid(base.rpe) + m.rpeShift, base.rpe[0] - 1.5, p.maxRpeCeiling[ctx.level]));
  const max = mov.tracksMax ? ctx.maxByMovement.get(mov.id) : undefined;
  const heavy = mov.pattern === "olympic" || dim === "neurale";
  let pct: number | null = null;
  if (max) pct = Math.round(clamp(mid(base.pct) + m.intensityShift, Math.max(40, base.pct[0] - 12), p.maxPctCeiling[ctx.level]));
  const r = row(mov.domain === "ginnastica" ? "ginnastica" : mov.domain === "weightlifting" ? "weightlifting" : mov.domain === "powerlifting" ? "powerlifting" : "forza", "standard", mov.name, {
    sets: String(sets), reps: String(reps), rpe: String(rpe), rest: restText(Math.round(mid(base.restSec))), tempo: !heavy && base.tempo ? base.tempo : "",
    ...(pct != null ? { pct: String(pct) } : {}),
  });
  return { row: r, usedMax: pct != null, sets };
}

function warmup(domain: EngineDomain, ctx: BuildContext, mainName: string | null, approach: ExerciseRow | null = null): Block {
  const rounds = Math.round(mid(ctx.method.warmup.rounds));
  const minutes = Math.round(mid(ctx.method.warmup.minutes));
  const items: ExerciseRow[] = [
    row("metcon", "standard", "Attivazione generale (row/bike/corsa facile)", { time: "3'", rpe: "4" }),
    row("forza", "standard", `Mobilita' e attivazione specifica${mainName ? ` per ${mainName}` : ""}`, { sets: String(rounds), reps: "8-10", rpe: "4", rest: "30\"" }),
  ];
  if (approach) items.push(approach);
  return mkBlock("Warm up", items, { duration: minutes });
}

function timerFor(kind: "AMRAP" | "EMOM" | "E2MOM" | "FOR_TIME" | "TABATA" | "INTERVAL", minutes: number, extra: Partial<TimerConfig> = {}): TimerConfig {
  return { type: kind, minutes, seconds: 0, rounds: 1, restMinutes: 0, restSeconds: 0, ...extra };
}

export function buildSession(ctx: BuildContext, domain: EngineDomain, dim: Dimension): BuiltSession {
  const { method, micro } = ctx;
  const why: string[] = [];
  const needsMax: string[] = [];
  const blocks: Block[] = [];
  const movementIds: string[] = [];
  const salt = ctx.sessionIndex + micro.week;
  const long = ctx.minutes >= 60;
  let effDim: Dimension = dim; // la dimensione effettiva puo' cambiare se l'attrezzatura non consente il lavoro previsto
  const labelOf = (d: Dimension) => (d === "neurale" ? "Neurale" : d === "muscolare" ? "Muscolare" : "Metabolica");
  let activityType = "Palestra";
  let titleBase = "";

  let approach: ExerciseRow | null = null;
  let backoff: { mov: Movement; row: ExerciseRow } | null = null;
  const lift = (pool: Movement[], d: "neurale" | "muscolare", blockType: string, reasonLabel: string): Movement | null => {
    // Il lavoro neurale (alta intensita', poche ripetizioni) ha senso solo su movimenti con 1RM tracciabile.
    // Si preferiscono movimenti con 1RM tracciabile (permettono la prescrizione in %1RM e la progressione misurabile).
    const tracked = pool.filter((m) => m.tracksMax);
    let mov = pickMovement(ctx, tracked, salt) ?? (d === "neurale" ? null : pickMovement(ctx, pool, salt));
    if (!mov && d === "neurale") {
      why.push("Nessun movimento di forza massimale disponibile con l'attrezzatura dichiarata: la seduta diventa muscolare (volume moderato).");
      effDim = "muscolare";
      return lift(pool, "muscolare", blockType, reasonLabel);
    }
    if (!mov) return null;
    movementIds.push(mov.id);
    const pr = strengthPrescription(ctx, mov, d);
    const rows: ExerciseRow[] = [pr.row];
    if (d === "neurale" && pr.usedMax && ctx.level !== "beginner" && !micro.deload && mov.pattern !== "olympic") {
      const backPct = Math.max(40, Number(pr.row.pct) - 8);
      backoff = { mov, row: row(pr.row.kind, "backoff", `${mov.name} (back-off)`, { sets: "2", reps: String(Number(pr.row.reps) + 3), pct: String(backPct), rpe: "7", rest: "2'" }) };
    }
    if (d === "neurale") {
      // Serie di avvicinamento: vanno nel riscaldamento, sullo stesso movimento (nome del blocco di lavoro invariato per le analisi).
      approach = row(pr.row.kind, "approach", `${mov.name} (avvicinamento)`, { sets: "3", reps: "5-3-2", rpe: "5-7", rest: "60\"", ...(pr.usedMax ? { pct: String(Math.round(Number(pr.row.pct) * 0.65)) } : {}), notes: "serie crescenti prima del lavoro" });
    }
    if (!pr.usedMax && mov.tracksMax) needsMax.push(mov.name);
    blocks.push(mkBlock(blockType, rows, { exerciseName: mov.name, rpe: Number(pr.row.rpe), scores: [pesoScore(pr.sets)], intensity: Number(pr.row.rpe) >= 8.5 ? "Alta" : "Media" }));
    if (backoff) blocks.push(mkBlock(blockType, [backoff.row], { exerciseName: mov.name, rpe: 7, scores: [pesoScore(2)], intensity: "Media" }));
    why.push(`${reasonLabel}: ${mov.name} ${pr.row.sets}x${pr.row.reps}${pr.row.pct ? ` @${pr.row.pct}% del tuo 1RM registrato` : ` @RPE ${pr.row.rpe} (nessun massimale registrato: nessuna percentuale)`}.`);
    return mov;
  };

  const accessory = (patterns: Movement["pattern"][]) => {
    const pool = MOVEMENTS.filter((m) => m.role === "accessory" && patterns.includes(m.pattern) && (m.domain === "forza" || m.domain === "ginnastica"));
    const mov = pickMovement(ctx, pool, salt + 1);
    if (!mov) return;
    movementIds.push(mov.id);
    const base = method.strength[ctx.level].muscolare;
    const sets = Math.max(2, Math.round(mid(base.sets) * micro.volumeFactor) - 0);
    if (mov.pattern === "core") {
      blocks.push(mkBlock("Strength", [row("forza", "standard", mov.name, { sets: String(Math.min(sets, 3)), time: "30-40\"", rpe: "6", rest: restText(45) })], { exerciseName: mov.name, scores: [{ type: "reps", target: "", sets: 1, aggregation: "elenco" }] }));
      why.push(`Complementare: ${mov.name} a tenuta, per la stabilita' del tronco.`);
    } else {
      // A corpo libero non c'e' un carico da registrare: il punteggio sono le ripetizioni (cosi' le analisi non attendono kg che non esistono).
      const loaded = mov.implement !== "bodyweight";
      blocks.push(mkBlock("Strength", [row("forza", "standard", mov.name, { sets: String(sets), reps: rangeText([base.reps[0] + 2, base.reps[1] + 2]), rpe: String(round1(mid(base.rpe) - 0.5)), rest: restText(75) })], { exerciseName: mov.name, scores: [loaded ? pesoScore(sets) : { type: "reps", target: "", sets, aggregation: "elenco" }] }));
      why.push(`Complementare: ${mov.name} a ripetizioni medio-alte per volume sullo stesso pattern.`);
    }
  };

  const metcon = (minutesTarget: number, rpeTarget: number) => {
    const pool = MOVEMENTS.filter((m) => (m.role === "conditioning" || m.domain === "endurance") && isAvailable(m, ctx.equipment) && !ctx.disliked.includes(m.id) && m.pattern !== "monostructural");
    const a = pickMovement(ctx, pool.filter((m) => m.implement !== "cardio"), salt) ;
    const b = pickMovement(ctx, pool.filter((m) => m.id !== a?.id), salt + 2);
    const mono = pickMovement(ctx, MOVEMENTS.filter((m) => m.pattern === "monostructural" && m.role === "main"), salt);
    const minutes = clamp(minutesTarget, method.metabolic.amrapMinutes[0], method.metabolic.amrapMinutes[1]);
    const kinds = ["AMRAP", "EMOM", "FOR_TIME"] as const;
    const kind = micro.deload ? "AMRAP" : kinds[salt % kinds.length];
    const rows: ExerciseRow[] = [];
    const names: string[] = [];
    const add = (mv: Movement | null, reps: string) => { if (mv) { rows.push(row("metcon", "standard", mv.name, { reps, ...(mv.implement === "barbell" || mv.implement === "dumbbell" || mv.implement === "kettlebell" ? { notes: "carico che permette di mantenere il ritmo" } : {}) })); names.push(mv.name); movementIds.push(mv.id); } };
    add(a, "10"); add(b, "8"); if (mono && ctx.equipment.some((e) => ["rower", "bike", "running"].includes(e)) || mono?.id === "run") add(mono, mono?.id === "run" ? "200 m" : "10 cal");
    if (!rows.length) rows.push(row("metcon", "standard", "Squat a corpo libero", { reps: "10" }));
    const scheme = kind === "AMRAP" ? "amrap" : kind === "EMOM" ? "emom" : "fortime";
    const head = row("metcon", scheme, kind === "AMRAP" ? "AMRAP" : kind === "EMOM" ? "EMOM" : "For Time", { time: `${minutes}'`, rpe: String(rpeTarget) });
    blocks.push(mkBlock("Metcon", [head, ...rows], {
      rpe: rpeTarget, timer: timerFor(kind, minutes), duration: minutes,
      scores: [{ type: kind === "FOR_TIME" ? "for_time" : kind === "AMRAP" ? "amrap" : "reps", target: "", sets: 1, aggregation: "elenco" }],
      intensity: rpeTarget >= 8 ? "Alta" : "Media",
    }));
    why.push(`Componente metabolica: ${kind} ${minutes}' a RPE ${rpeTarget} (intervallo del metodo ${method.metabolic.amrapMinutes[0]}-${method.metabolic.amrapMinutes[1]}').`);
  };

  const cooldown = () => blocks.push(mkBlock("Mobility", [row("forza", "standard", "Mobilita' e respirazione", { time: "5'", rpe: "2" })], { duration: 5 }));

  // ---------- Disciplina primaria ----------
  switch (domain) {
    case "powerlifting": {
      activityType = "Powerlifting";
      const patterns: Movement["pattern"][] = [["squat"], ["push"], ["hinge"]][ctx.sessionIndex % 3] as Movement["pattern"][];
      const pool = byDomain("powerlifting", ["main"], patterns);
      const d = dim === "metabolica" ? "muscolare" : dim;
      const mov = lift(pool.length ? pool : byDomain("powerlifting", ["main"]), d, "Powerlifting", `Lavoro ${d === "neurale" ? "di forza massimale" : "di volume"}`);
      if (mov && long) accessory([mov.pattern === "squat" ? "hinge" : mov.pattern === "push" ? "pull" : "squat", "core"]);
      if (dim === "metabolica") metcon(8, 7);
      cooldown();
      titleBase = "Powerlifting";
      break;
    }
    case "weightlifting": {
      activityType = "Sollevamento pesi";
      if (dim === "neurale") {
        const mov = lift(byDomain("weightlifting", ["main", "secondary"], ["olympic"]).filter((m) => m.tracksMax), "neurale", "Weightlifting", "Alzata tecnica ad alta qualita'");
        const pull = pickMovement(ctx, MOVEMENTS.filter((m) => m.id === "snatch_pull" || m.id === "clean_pull"), salt);
        if (pull && long) { movementIds.push(pull.id); blocks.push(mkBlock("Weightlifting", [row("weightlifting", "standard", pull.name, { sets: "3", reps: "3", rpe: "7", rest: "2'" })], { exerciseName: pull.name, scores: [pesoScore(3)] })); why.push(`Complementare: ${pull.name} per la fase di spinta, volume contenuto.`); }
        if (!mov) why.push("Nessuna alzata disponibile con l'attrezzatura dichiarata.");
      } else {
        lift(byDomain("weightlifting", ["secondary"], ["squat", "overhead"]), dim === "muscolare" ? "muscolare" : "muscolare", "Weightlifting", "Forza di supporto");
        if (dim === "metabolica") metcon(8, 7);
      }
      cooldown();
      titleBase = "Weightlifting";
      break;
    }
    case "ginnastica": {
      activityType = "Ginnastica";
      const pool = byDomain("ginnastica", dim === "neurale" ? ["main", "skill", "secondary"] : ["main", "secondary", "accessory"]);
      const mov = pickMovement(ctx, pool, salt);
      if (mov) {
        movementIds.push(mov.id);
        const base = method.strength[ctx.level][dim === "neurale" ? "neurale" : "muscolare"];
        const sets = Math.max(2, Math.round(mid(base.sets) * micro.volumeFactor));
        if (dim === "neurale") {
          blocks.push(mkBlock("Ginnastica", [row("ginnastica", "emom", mov.name, { sets: String(sets * 2), reps: String(Math.max(1, Math.round(base.reps[0]))), time: `${sets * 2}'`, rpe: String(round1(mid(base.rpe) - 1)), notes: "qualita' prima della quantita': ferma la serie se la tecnica cala" })], { exerciseName: mov.name, rpe: round1(mid(base.rpe) - 1), timer: timerFor("EMOM", sets * 2), scores: [{ type: "reps", target: "", sets: 1, aggregation: "totale" }] }));
          why.push(`Skill/forza ginnica: ${mov.name} in EMOM a basse ripetizioni per qualita' di esecuzione, non a cedimento.`);
        } else {
          blocks.push(mkBlock("Ginnastica", [row("ginnastica", "standard", mov.name, { sets: String(sets), reps: rangeText([base.reps[0], base.reps[1]]), rpe: String(round1(mid(base.rpe))), rest: restText(90) })], { exerciseName: mov.name, scores: [{ type: "reps", target: "", sets, aggregation: "elenco" }] }));
          why.push(`Volume ginnico: ${mov.name} ${sets}x${rangeText(base.reps)} a RPE ${round1(mid(base.rpe))}.`);
        }
        if (mov.tracksMax && !ctx.maxByMovement.get(mov.id)) needsMax.push(mov.name);
      }
      if (dim === "metabolica") metcon(10, 7);
      cooldown();
      titleBase = "Ginnastica";
      break;
    }
    case "endurance": {
      activityType = "Endurance";
      const mono = pickMovement(ctx, MOVEMENTS.filter((m) => m.pattern === "monostructural" && m.role === "main" && m.id !== "ski"), salt) ?? movementById("run");
      if (mono) {
        movementIds.push(mono.id);
        const wk = micro.week;
        const intervals = !micro.deload && (salt % 2 === 0 || dim === "neurale");
        if (intervals) {
          const rounds = clamp(Math.round((ctx.level === "beginner" ? 4 : ctx.level === "intermediate" ? 6 : 8) * micro.volumeFactor), 3, 12);
          const work = ctx.level === "beginner" ? 120 : 180;
          const rest = Math.round(work * mid(method.metabolic.intervalRestRatio));
          blocks.push(mkBlock("Endurance", [row("endurance", "intervals", mono.name, { sets: String(rounds), time: `${Math.floor(work / 60)}'`, rest: restText(rest), rpe: String(micro.deload ? 6 : 8) })], {
            exerciseName: mono.name, rpe: micro.deload ? 6 : 8, timer: timerFor("INTERVAL", Math.floor(work / 60), { seconds: work % 60, rounds, restMinutes: Math.floor(rest / 60), restSeconds: rest % 60 }),
            scores: [{ type: "distanza", target: "", sets: rounds, aggregation: "totale" }], intensity: "Alta",
          }));
          why.push(`Ripetute su ${mono.name}: ${rounds}x${Math.floor(work / 60)}' con recupero ${Math.round(mid(method.metabolic.intervalRestRatio) * 100)}% del lavoro (rapporto del metodo).`);
        } else {
          const minutes = Math.round(clamp(25 * micro.volumeFactor * (1 + 0.1 * Math.min(wk - 1, 3)) * (ctx.level === "beginner" ? 0.8 : 1), 15, 60));
          blocks.push(mkBlock("Endurance", [row("endurance", "standard", mono.name, { time: `${minutes}'`, rpe: "5-6", notes: "ritmo conversazionale" })], { exerciseName: mono.name, rpe: 5.5, duration: minutes, scores: [{ type: "distanza", target: "", sets: 1, aggregation: "totale" }], intensity: "Media" }));
          why.push(`Lavoro continuo ${minutes}' su ${mono.name} a RPE 5-6, per la base aerobica; volume +10% a settimana al massimo.`);
        }
      }
      cooldown();
      titleBase = "Endurance";
      break;
    }
    case "metcon": {
      activityType = "Metcon";
      metcon(Math.round(clamp(10 * micro.volumeFactor, 6, 15)), micro.deload ? 6 : ctx.level === "beginner" ? 7 : 8);
      cooldown();
      titleBase = "Metcon";
      break;
    }
    default: {
      activityType = "Palestra";
      const d = dim === "metabolica" ? "muscolare" : dim;
      const patternSets: Movement["pattern"][][] = [["squat", "lunge"], ["push", "overhead"], ["hinge"], ["pull"]];
      const patterns = patternSets[ctx.sessionIndex % patternSets.length];
      const main = lift(MOVEMENTS.filter((m) => (m.domain === "powerlifting" || m.domain === "forza") && m.role !== "conditioning" && patterns.includes(m.pattern) && (m.role === "main" || m.role === "secondary" || m.tracksMax === false)), d, "Strength", `Forza ${d === "neurale" ? "(intensita' alta, poche ripetizioni)" : "(volume moderato)"}`);
      if (long) accessory([main?.pattern === "squat" ? "hinge" : main?.pattern === "push" ? "pull" : "squat", "core"].filter(Boolean) as Movement["pattern"][]);
      if (dim === "metabolica") metcon(8, 7);
      cooldown();
      titleBase = "Forza";
    }
  }

  // Riscaldamento in testa (con le serie di avvicinamento del lavoro principale, se previste).
  blocks.unshift(warmup(domain, ctx, null, approach));

  // Seduta breve: si toglie il complementare; l'ordine resta warm-up -> principale -> (metcon) -> mobility.
  if (ctx.minutes <= 40 && blocks.length > 4) {
    const keep = blocks.filter((b) => b.type !== "Strength" || b === blocks[1]);
    blocks.length = 0;
    blocks.push(...keep);
    why.push(`Seduta da ${ctx.minutes}': ho mantenuto solo il lavoro principale.`);
  }
  if (micro.deload) why.unshift(`Settimana ${micro.week}: scarico (serie x${method.periodization.deloadVolumeFactor}, intensita' ridotta) per consolidare l'adattamento.`);
  if (ctx.fatigueHigh) why.push("La fatica media registrata dall'atleta e' alta: volume ridotto del 15%.");
  const title = `${titleBase} · ${labelOf(effDim)}`;
  return { title, activityType, focus: `${labelOf(effDim)} · ${method.domains[domain].label}`, dimension: effDim, domain, blocks: blocks.slice(0, method.limits.maxBlocksPerSession), movementIds, why, needsMax };
}
