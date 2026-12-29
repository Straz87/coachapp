// Analisi di gruppo: completamento delle sedute condivise, tabellone per seduta, confronto tra partecipanti,
// andamento per ciclo. Funzioni pure sui dati gia' caricati (nessun accesso al DB), testabili.
//
// Regole (le stesse della Dashboard e della Fase 1):
// - "attesi" = i partecipanti per cui buildRecords ha creato un record di gruppo (cliente attivo, iscritto entro la data,
//   senza scheda individuale lo stesso giorno);
// - una seduta e' completata SOLO se tutti gli attesi hanno completato (e ce n'e' almeno uno);
// - le classifiche si fanno solo tra risultati omogenei: stesso blocco, stesso punteggio, stessa unita', stesso protocollo (Rx).

import {
  getBlockScores,
  numericScoreValue,
  displayScoreValue,
  readClientScoreEntry,
  scoreLabel,
} from "@/lib/workoutTypes";
import { recordedWeights, repsPerSet, firstNumber, mondayOf, type SessionRecord } from "@/lib/analytics";
import { addDaysIso } from "@/lib/dashboardKpi";

// ---------- Completamento delle sedute ----------------------------------------------------------
export type SessionStatus = "completata" | "parziale" | "non_iniziata" | "in_programma";

export type GroupSessionCompletion = {
  workoutId: string;
  groupId: string | null;
  date: string;
  title: string;
  expected: { id: string; name: string }[];
  completed: { id: string; name: string; completedOn: string | null }[];
  missing: { id: string; name: string }[];
  pct: number | null; // % di attesi che hanno completato
  status: SessionStatus;
  // Iscritti attivi non attesi perche' quel giorno hanno una scheda individuale (precedenza).
  withIndividual: { id: string; name: string }[];
};

export function sessionCompletion(args: {
  records: SessionRecord[]; // record di gruppo (source "gruppo") e individuali: servono per la precedenza
  members: { id: string; name: string; active: boolean }[]; // iscritti del gruppo
  todayIso: string;
}): GroupSessionCompletion[] {
  const byWorkout = new Map<string, SessionRecord[]>();
  for (const r of args.records) {
    if (r.source !== "gruppo" || !r.workoutId) continue;
    (byWorkout.get(r.workoutId) || byWorkout.set(r.workoutId, []).get(r.workoutId)!).push(r);
  }
  const out: GroupSessionCompletion[] = [];
  for (const [workoutId, recs] of byWorkout) {
    // un atleta una sola volta (duplicati ignorati)
    const seen = new Set<string>();
    const uniq = recs.filter((r) => (seen.has(r.athleteId) ? false : (seen.add(r.athleteId), true)));
    const first = uniq[0];
    const expected = uniq.map((r) => ({ id: r.athleteId, name: r.athleteName }));
    const completed = uniq.filter((r) => r.completed).map((r) => ({ id: r.athleteId, name: r.athleteName, completedOn: r.completedOn ?? null }));
    const doneIds = new Set(completed.map((c) => c.id));
    const missing = expected.filter((e) => !doneIds.has(e.id));
    const future = first.date > args.todayIso;
    const status: SessionStatus = future ? "in_programma" : completed.length === expected.length ? "completata" : completed.length === 0 ? "non_iniziata" : "parziale";
    const withIndividual = args.members
      .filter((m) => m.active && !seen.has(m.id) && args.records.some((r) => r.source === "individuale" && r.athleteId === m.id && r.date === first.date))
      .map((m) => ({ id: m.id, name: m.name }));
    out.push({
      workoutId, groupId: first.groupId, date: first.date, title: first.title, expected, completed, missing,
      pct: expected.length ? Math.round((completed.length / expected.length) * 100) : null,
      status, withIndividual,
    });
  }
  return out.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

export function completionSummary(list: GroupSessionCompletion[]) {
  const due = list.filter((s) => s.status !== "in_programma");
  return {
    scheduled: list.length,
    due: due.length,
    completed: due.filter((s) => s.status === "completata").length,
    partial: due.filter((s) => s.status === "parziale").length,
    notStarted: due.filter((s) => s.status === "non_iniziata").length,
    upcoming: list.length - due.length,
    pct: due.length ? Math.round((due.filter((s) => s.status === "completata").length / due.length) * 100) : null,
    expectedTotal: due.reduce((s, x) => s + x.expected.length, 0),
    doneTotal: due.reduce((s, x) => s + x.completed.length, 0),
  };
}

// ---------- Tabellone per seduta ----------------------------------------------------------------
export type BoardRow = { athleteId: string; athleteName: string; value: number; display: string; rx: boolean; rank: number | null };
export type BoardEntry = {
  blockIndex: number;
  blockType: string;
  exercise: string; // nome del movimento del blocco, se noto
  scoreType: string;
  label: string;
  unit: string;
  direction: "asc" | "desc"; // asc = vince il valore piu' basso (tempo)
  target: string;
  ranked: BoardRow[]; // classifica (solo se almeno 2 risultati omogenei)
  scaled: BoardRow[]; // risultati non Rx: mostrati a parte, mai mescolati alla classifica Rx
  notComparable: { athleteName: string; reason: string }[];
  missing: string[]; // attesi senza risultato
  comparable: boolean; // c'e' una classifica valida
  note: string | null;
};

const RANKABLE: Record<string, { unit: string; direction: "asc" | "desc" }> = {
  peso: { unit: "kg", direction: "desc" },
  for_time: { unit: "mm:ss", direction: "asc" },
  amrap: { unit: "giri+rip.", direction: "desc" },
  amrap_rep: { unit: "rip.", direction: "desc" },
  reps: { unit: "rip.", direction: "desc" },
  calorie: { unit: "cal", direction: "desc" },
  distanza: { unit: "m", direction: "desc" },
  watt: { unit: "W", direction: "desc" },
};

const mmss = (s: string) => {
  const m = String(s).match(/^\s*(\d+):(\d{1,2})(?::(\d{1,2}))?\s*$/);
  if (!m) return null;
  return m[3] != null ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : Number(m[1]) * 60 + Number(m[2]);
};

// Valore numerico confrontabile di un risultato, o il motivo per cui non lo e'.
// Regole: nessun valore inventato (testo non numerico non diventa 0), nessuna scelta arbitraria tra piu' valori
// non aggregati (salvo il carico migliore per il peso), virgola decimale letta correttamente ("52,5" = 52.5).
function comparableValue(scoreType: string, aggregation: string, values: string[]): { value: number } | { reason: string } {
  const vals = values.map((v) => String(v).trim()).filter((v) => v !== "");
  if (vals.length === 0) return { reason: "nessun valore" };
  if (scoreType === "for_time") {
    if (vals.length > 1 && aggregation === "elenco") return { reason: "più tempi senza aggregazione" };
    const secs = vals.map(mmss);
    if (secs.some((x) => x == null)) return { reason: "tempo non in formato mm:ss" };
    const n = secs as number[];
    if (n.some((x) => x <= 0)) return { reason: "tempo non valido" };
    return { value: aggregation === "totale" ? n.reduce((a, b) => a + b, 0) : aggregation === "media" ? n.reduce((a, b) => a + b, 0) / n.length : n[0] };
  }
  const dec = vals.map((v) => v.replace(/(\d),(\d)/g, "$1.$2"));
  if (scoreType === "peso" && aggregation === "elenco") {
    // più serie di peso senza aggregazione: si confronta il carico migliore
    const nums = dec.map((v) => Number(v)).filter((n) => Number.isFinite(n) && n > 0);
    if (nums.length === 0) return { reason: "carico non numerico" };
    return { value: Math.max(...nums) };
  }
  if (vals.length > 1 && aggregation === "elenco") return { reason: "più valori senza aggregazione" };
  // Ogni valore deve contenere almeno un numero: "abc" non diventa 0 giri / 0 rip.
  if (dec.some((v) => !/\d/.test(v))) return { reason: "valore non numerico" };
  const n = numericScoreValue({ values: dec, rx: true }, aggregation, scoreType);
  return n == null ? { reason: "valore non numerico" } : { value: n };
}

export function sessionBoard(records: SessionRecord[], expected: { id: string; name: string }[]): BoardEntry[] {
  if (records.length === 0) return [];
  const blocks = records[0].blocks;
  const out: BoardEntry[] = [];
  blocks.forEach((b, bi) => {
    getBlockScores(b).forEach((sc, si) => {
      const spec = RANKABLE[sc.type];
      if (!spec) return; // feedback e tipi non misurabili: nessuna classifica
      const rows: BoardRow[] = [];
      const bad: { athleteName: string; reason: string }[] = [];
      const withResult = new Set<string>(); // ha un risultato (confrontabile o no): non e' "senza risultato"
      for (const r of records) {
        const entry = readClientScoreEntry(r.scores, bi, si);
        if (!entry) continue;
        const cv = comparableValue(sc.type, sc.aggregation, entry.values);
        if ("reason" in cv) {
          if (entry.values.some((v) => v.trim() !== "")) {
            bad.push({ athleteName: r.athleteName, reason: cv.reason });
            withResult.add(r.athleteId);
          }
          continue;
        }
        withResult.add(r.athleteId);
        rows.push({ athleteId: r.athleteId, athleteName: r.athleteName, value: cv.value, display: displayScoreValue(entry, sc.aggregation, sc.type), rx: entry.rx, rank: null });
      }
      if (rows.length === 0 && bad.length === 0) {
        // nessun risultato per questo punteggio: non produce una riga di tabellone
        return;
      }
      const sorter = (x: BoardRow, y: BoardRow) => (spec.direction === "asc" ? x.value - y.value : y.value - x.value);
      const rx = rows.filter((x) => x.rx).sort(sorter);
      const scaled = rows.filter((x) => !x.rx).sort(sorter);
      const comparable = rx.length >= 2;
      if (comparable) {
        // pari merito: stesso rango
        let rank = 0;
        rx.forEach((row, i) => {
          if (i === 0 || row.value !== rx[i - 1].value) rank = i + 1;
          row.rank = rank;
        });
      }
      out.push({
        blockIndex: bi,
        blockType: b.type,
        exercise: (b.exerciseName || "").trim(),
        scoreType: sc.type,
        label: scoreLabel(sc.type),
        unit: spec.unit,
        direction: spec.direction,
        target: sc.target || "",
        ranked: comparable ? rx : rx.map((x) => ({ ...x, rank: null })),
        scaled,
        notComparable: bad,
        missing: expected.filter((e) => !withResult.has(e.id)).map((e) => e.name),
        comparable,
        note: comparable ? (scaled.length ? "I risultati scalati non entrano nella classifica Rx." : null) : rx.length === 1 ? "Un solo risultato Rx: classifica non disponibile." : rx.length === 0 && scaled.length > 0 ? "Solo risultati scalati: classifica non disponibile." : "Risultati non confrontabili.",
      });
    });
  });
  return out;
}

// Carichi e confronto programmato/eseguito di UN atleta in UNA seduta (solo dati realmente registrati).
export type AthleteSessionLoad = { exercise: string; bestKg: number; sets: number; plannedSets: number | null; plannedKg: number | null };
export function athleteLoads(rec: SessionRecord): AthleteSessionLoad[] {
  const out: AthleteSessionLoad[] = [];
  rec.blocks.forEach((b, bi) => {
    const w = recordedWeights(rec, bi, b);
    if (w.length === 0) return;
    const rows = (b.meta?.exercises || []).filter((r) => r.name.trim());
    const name = (b.exerciseName || "").trim() || (rows.length === 1 ? rows[0].name.trim() : "");
    if (!name) return; // con più esercizi nel blocco il carico è ambiguo: non lo si attribuisce
    const row = rows.length === 1 ? rows[0] : null;
    out.push({
      exercise: name,
      bestKg: Math.max(...w),
      sets: w.length,
      plannedSets: row ? firstNumber(row.sets) : null,
      plannedKg: row ? firstNumber(row.load) : null,
    });
  });
  return out;
}

// ---------- Analisi per ciclo (collegamento SOLO per date) --------------------------------------
export type CycleLike = { id: string; name: string; start_date: string; week_count: number };
export type CycleWeek = { n: number; from: string; to: string; planned: number; done: number; pct: number | null; future: boolean };
export type CycleAnalysis = {
  cycleId: string;
  name: string;
  from: string;
  to: string;
  weeks: CycleWeek[];
  athletes: { id: string; name: string; weeks: { planned: number; done: number; pct: number | null; future: boolean }[]; planned: number; done: number; pct: number | null }[];
  groupCompletedSessions: { total: number; completed: number } | null;
  hasData: boolean;
};

export function cycleRange(c: CycleLike): { from: string; to: string } {
  return { from: c.start_date, to: addDaysIso(c.start_date, c.week_count * 7 - 1) };
}

export function cycleAnalysis(args: { cycle: CycleLike; records: SessionRecord[]; todayIso: string; sessions?: GroupSessionCompletion[] }): CycleAnalysis {
  const { from, to } = cycleRange(args.cycle);
  const recs = args.records.filter((r) => r.date >= from && r.date <= to);
  const weeks: CycleWeek[] = Array.from({ length: args.cycle.week_count }, (_, i) => {
    const wf = addDaysIso(from, i * 7);
    const wt = addDaysIso(wf, 6);
    const due = recs.filter((r) => r.date >= wf && r.date <= wt && r.date <= args.todayIso);
    const done = due.filter((r) => r.completed).length;
    return { n: i + 1, from: wf, to: wt, planned: due.length, done, pct: due.length ? Math.round((done / due.length) * 100) : null, future: wf > args.todayIso };
  });
  const ids = Array.from(new Set(recs.map((r) => r.athleteId)));
  const athletes = ids.map((id) => {
    const mine = recs.filter((r) => r.athleteId === id);
    const w = weeks.map((wk) => {
      const due = mine.filter((r) => r.date >= wk.from && r.date <= wk.to && r.date <= args.todayIso);
      const done = due.filter((r) => r.completed).length;
      return { planned: due.length, done, pct: due.length ? Math.round((done / due.length) * 100) : null, future: wk.future };
    });
    const planned = w.reduce((s, x) => s + x.planned, 0);
    const done = w.reduce((s, x) => s + x.done, 0);
    return { id, name: mine[0].athleteName, weeks: w, planned, done, pct: planned ? Math.round((done / planned) * 100) : null };
  }).sort((a, b) => (b.pct ?? -1) - (a.pct ?? -1) || a.name.localeCompare(b.name));
  const sess = args.sessions?.filter((s) => s.date >= from && s.date <= to && s.status !== "in_programma");
  return {
    cycleId: args.cycle.id, name: args.cycle.name, from, to, weeks, athletes,
    groupCompletedSessions: sess ? { total: sess.length, completed: sess.filter((s) => s.status === "completata").length } : null,
    hasData: recs.length > 0,
  };
}

export { mondayOf, repsPerSet };
