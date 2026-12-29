import Link from "next/link";
import { requireTrainer } from "@/lib/auth";
import { addDaysIso, mondayIso, romeDate } from "@/lib/dashboardKpi";
import {
  TEST_CATEGORY_LABELS,
  adherence,
  adherenceBy,
  buildRecords,
  completedPerWeek,
  disciplineWork,
  formatTestValue,
  frequencyPerWeek,
  loadProgression,
  plannedVsDone,
  sessionVolume,
  testProgression,
  wodResults,
  wodTrends,
  type GroupScoreRow,
  type GroupWorkoutRow,
  type IndividualRow,
  type MaxRow,
  type SessionRecord,
} from "@/lib/analytics";
import {
  athleteLoads,
  completionSummary,
  cycleAnalysis,
  cycleRange,
  sessionBoard,
  sessionCompletion,
  type GroupSessionCompletion,
} from "@/lib/groupAnalytics";
import { DOMAINS } from "@/lib/domains";
import { suggestAdjustments, dimensionDistribution, DIMENSION_LABEL, DIMENSIONS } from "@/lib/engine";
import type { MaxEntry } from "@/lib/loadCalc";

// Analisi individuale e di gruppo. Si apre dai KPI della Dashboard, da Clienti (Gruppi) e da Programmazione.
//  ctx=generale (default) · ctx=cliente&id=... · ctx=gruppo&id=...   periodo = 4 | 8 | 12 settimane
type SP = { ctx?: string; id?: string; periodo?: string; ciclo?: string; seduta?: string };
type Ctx = "generale" | "cliente" | "gruppo";

const fmtDate = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("it-IT", { day: "2-digit", month: "short" });
const kg = (n: number | null) => (n == null ? "—" : `${Math.round(n).toLocaleString("it-IT")} kg`);
const pctText = (n: number | null) => (n == null ? "—" : `${n}%`);

function Card({ title, children, right }: { title: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <section className="card !p-4 sm:!p-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-base font-extrabold tracking-tight">{title}</h2>
        {right}
      </div>
      {children}
    </section>
  );
}

function Kpi({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="card !p-4">
      <p className="text-xs font-medium text-gray-500">{label}</p>
      <p className="mt-1 text-3xl font-black tracking-tight">{value}</p>
      {sub && <p className="mt-0.5 text-xs text-gray-500">{sub}</p>}
    </div>
  );
}

// Grafico temporale (SVG, nessuna libreria): solo punti reali, nessuna interpolazione.
// I punti sono uniti da una linea solo per leggere l'andamento; ogni cerchio e' una registrazione.
function LineChart({ points, format, lowerIsBetter }: { points: { label: string; value: number }[]; format: (v: number) => string; lowerIsBetter?: boolean }) {
  if (points.length < 2) return null;
  const W = 300, H = 70, P = 8;
  const vals = points.map((p) => p.value);
  const min = Math.min(...vals), max = Math.max(...vals);
  const span = max - min || 1;
  const x = (i: number) => P + (i * (W - 2 * P)) / (points.length - 1);
  const y = (v: number) => H - P - ((v - min) / span) * (H - 2 * P);
  return (
    <div className="mt-1">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-16 w-full" role="img" aria-label="andamento nel tempo">
        <polyline fill="none" stroke="#84cc16" strokeWidth="2" points={points.map((p, i) => `${x(i)},${y(p.value)}`).join(" ")} />
        {points.map((p, i) => <circle key={i} cx={x(i)} cy={y(p.value)} r="3" fill="#65a30d"><title>{`${p.label}: ${format(p.value)}`}</title></circle>)}
      </svg>
      <div className="flex justify-between text-[10px] text-gray-400">
        <span>{points[0].label} · {format(points[0].value)}</span>
        <span>{lowerIsBetter ? "più basso = meglio" : ""}</span>
        <span>{points[points.length - 1].label} · {format(points[points.length - 1].value)}</span>
      </div>
    </div>
  );
}

function Bars({ items }: { items: { label: string; pct: number | null; note: string }[] }) {
  if (items.length === 0) return <p className="text-sm text-gray-500">Nessuna seduta prevista nel periodo.</p>;
  return (
    <ul className="space-y-1.5">
      {items.map((it) => (
        <li key={it.label} className="flex items-center gap-3 text-sm">
          <span className="w-16 shrink-0 text-xs text-gray-500">{it.label}</span>
          <span className="h-2.5 flex-1 overflow-hidden rounded-full bg-gray-100">
            <span className="block h-full rounded-full bg-lime-500" style={{ width: `${it.pct ?? 0}%` }} />
          </span>
          <span className="w-24 shrink-0 text-right text-xs font-semibold">{pctText(it.pct)} <span className="font-normal text-gray-400">{it.note}</span></span>
        </li>
      ))}
    </ul>
  );
}

export default async function AnalisiPage({ searchParams }: { searchParams: SP }) {
  const { supabase, profile } = await requireTrainer();
  const ctx: Ctx = (["cliente", "gruppo"] as const).includes(searchParams.ctx as "cliente" | "gruppo") ? (searchParams.ctx as Ctx) : "generale";
  const id = searchParams.id || null;
  const weeks = ["4", "8", "12"].includes(searchParams.periodo || "") ? Number(searchParams.periodo) : 8;

  // Giorni, settimane (lun-dom) e mesi nel fuso Europe/Rome, come nella Dashboard (src/lib/dashboardKpi.ts).
  const todayIso = romeDate(new Date()) as string;
  const weekStartIso = mondayIso(todayIso);
  let fromIso = addDaysIso(weekStartIso, -7 * (weeks - 1));
  let toIso = addDaysIso(weekStartIso, 13);

  // Una query fallita NON deve diventare "nessun dato": si registra e si mostra un avviso al posto dei grafici.
  const dataErrors: string[] = [];
  const chk = (label: string, error: { message: string } | null | undefined) => {
    if (error) {
      dataErrors.push(label);
      console.error(`[analisi] query "${label}" fallita: ${error.message}`);
    }
  };

  // Ciclo selezionato (?ciclo=<id>): il periodo diventa l'intervallo di date del ciclo. Il legame tra sedute e ciclo e' SOLO per data.
  type CycleRow = { id: string; name: string; start_date: string; week_count: number };
  let cycleSel: CycleRow | null = null;
  // Un id non valido (non UUID) equivale a "ciclo non trovato": niente query, niente falso errore di caricamento.
  if (searchParams.ciclo && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(searchParams.ciclo)) {
    const cr = await supabase.from("training_cycles").select("id, name, start_date, week_count").eq("trainer_id", profile.id).eq("id", searchParams.ciclo).maybeSingle();
    chk("ciclo selezionato", cr.error);
    cycleSel = (cr.data as CycleRow | null) ?? null;
    if (cycleSel) {
      const r = cycleRange(cycleSel);
      fromIso = r.from;
      toIso = r.to;
    }
  }

  // --- Tutte le query indipendenti in UN solo giro parallelo (meno round-trip verso Supabase) ---
  // Filtro per trainer sempre in query; cliente/gruppo selezionati si applicano subito dopo, in memoria.
  // I risultati di gruppo arrivano annidati nelle sedute (stessa RLS: il trainer legge solo i propri).
  const maxesQuery = supabase.from("client_maxes").select("client_id, exercise_name, value_kg, time_seconds, reps, category, recorded_at");
  const [clientsRes, groupsRes, indRes, gwRes, maxRes, cyclesRes] = await Promise.all([
    supabase.from("clients").select("id, status, profiles:profile_id(full_name)").eq("trainer_id", profile.id),
    supabase.from("workout_groups").select("id, name, group_members(client_id, joined_at)").eq("trainer_id", profile.id).order("created_at", { ascending: false }),
    supabase.from("workout_assignments").select("id, client_id, date, title, blocks, completed, completed_at, client_scores, fatigue").eq("trainer_id", profile.id).gte("date", fromIso).lte("date", toIso),
    supabase.from("group_workouts").select("id, group_id, date, title, blocks, group_workout_scores(group_workout_id, client_id, client_scores, completed, completed_at)").eq("trainer_id", profile.id).gte("date", fromIso).lte("date", toIso),
    ctx === "cliente" && id ? maxesQuery.eq("client_id", id) : maxesQuery,
    supabase.from("training_cycles").select("id, name, start_date, week_count").eq("trainer_id", profile.id).order("start_date", { ascending: false }),
  ]);
  chk("clienti", clientsRes.error);
  chk("gruppi", groupsRes.error);
  chk("schede individuali", indRes.error);
  chk("sedute di gruppo e risultati", gwRes.error);
  chk("massimali e test", maxRes.error);
  chk("cicli", cyclesRes.error);
  const cycles = (cyclesRes.data || []) as CycleRow[];
  const clients = (clientsRes.data || []).map((c: any) => ({ id: c.id as string, name: (c.profiles?.full_name as string) || "Cliente", status: c.status as string }));
  const groups = (groupsRes.data || []).map((g: any) => {
    const ms = (g.group_members || []) as { client_id: string; joined_at: string | null }[];
    return { id: g.id as string, name: g.name as string, memberIds: ms.map((m) => m.client_id), joined: Object.fromEntries(ms.map((m) => [m.client_id, m.joined_at])) as Record<string, string | null> };
  });
  const isActiveStatus = (s: string | undefined) => s === "attivo" || s === "in_scadenza";
  // Attributi usati da buildRecords: stato cliente (attesi nei gruppi) e data di iscrizione per gruppo.
  const decorate = (id: string, name: string, groupIds: string[], active: boolean) => ({
    id, name, groupIds, active,
    joined: Object.fromEntries(groupIds.map((gid) => [gid, groups.find((g) => g.id === gid)?.joined[id] ?? null])) as Record<string, string | null>,
  });

  let subject: { title: string; sub: string } = { title: "Panoramica", sub: "Tutti i clienti e i gruppi" };
  let athletes: ReturnType<typeof decorate>[] = [];
  let relevantGroups: typeof groups = groups;

  if (ctx === "cliente") {
    const c = clients.find((x) => x.id === id);
    if (!c) return <NotFound what="cliente" />;
    // Storico di UN cliente: lo si mostra sempre, qualunque sia il suo stato attuale.
    athletes = [decorate(c.id, c.name, groups.filter((g) => g.memberIds.includes(c.id)).map((g) => g.id), true)];
    relevantGroups = groups.filter((g) => g.memberIds.includes(c.id));
    subject = { title: c.name, sub: "Analisi individuale" };
  } else if (ctx === "gruppo") {
    const g = groups.find((x) => x.id === id);
    if (!g) return <NotFound what="gruppo" />;
    athletes = g.memberIds.map((mid) => decorate(mid, clients.find((c) => c.id === mid)?.name || "Atleta", [g.id], isActiveStatus(clients.find((c) => c.id === mid)?.status)));
    relevantGroups = [g];
    subject = { title: g.name, sub: `Analisi di gruppo · ${g.memberIds.length} partecipanti` };
  } else {
    athletes = clients
      .filter((c) => isActiveStatus(c.status))
      .map((c) => decorate(c.id, c.name, groups.filter((g) => g.memberIds.includes(c.id)).map((g) => g.id), true));
  }

  const athleteIds = athletes.map((a) => a.id);
  const groupIds = relevantGroups.map((g) => g.id);

  // --- Sedute, risultati e massimali nel periodo: filtro su atleti e gruppi selezionati ---
  const athleteSet = new Set(athleteIds);
  const groupSet = new Set(groupIds);
  const individual = ((indRes.data || []) as IndividualRow[]).filter((r) => athleteSet.has(r.client_id));
  const gwAll = (gwRes.data || []) as (GroupWorkoutRow & { group_workout_scores?: GroupScoreRow[] | null })[];
  const gwSel = gwAll.filter((w) => groupSet.has(w.group_id));
  const groupWorkouts = gwSel as GroupWorkoutRow[];
  const groupScores = gwSel.flatMap((w) => w.group_workout_scores || []).filter((s) => athleteSet.has(s.client_id)) as GroupScoreRow[];

  const maxRows = ((maxRes.data || []) as (MaxRow & { client_id: string })[]).filter((m) => athleteSet.has(m.client_id));
  const maxesByAthlete: Record<string, MaxEntry[]> = {};
  maxRows.forEach((m) => (maxesByAthlete[m.client_id] ||= []).push({ exercise_name: m.exercise_name, value_kg: m.value_kg, recorded_at: m.recorded_at }));

  const allRecords: SessionRecord[] = buildRecords({ athletes, individual, groupWorkouts, groupScores });
  let records: SessionRecord[] = allRecords;
  // Nell'analisi di gruppo contano solo le sedute di gruppo (quelle individuali servono solo per la precedenza).
  if (ctx === "gruppo") records = records.filter((r) => r.source === "gruppo");

  const adh = adherence(records, todayIso);
  const weekly = adherenceBy(records, todayIso, "week");
  const monthly = adherenceBy(records, todayIso, "month");
  const freq = frequencyPerWeek(records, todayIso);
  const volumes = records.filter((r) => r.date <= todayIso).map((r) => ({ r, v: sessionVolume(r, maxesByAthlete[r.athleteId] || []) }));
  const plannedTon = volumes.reduce((s, x) => s + (x.v.plannedTonnage || 0), 0);
  const doneTon = volumes.reduce((s, x) => s + (x.v.doneTonnage || 0), 0);
  const intensities = volumes.map((x) => x.v.intensityPct).filter((n): n is number => n != null);
  const avgIntensity = intensities.length ? Math.round(intensities.reduce((a, b) => a + b, 0) / intensities.length) : null;
  // Intensita' EFFETTIVA: carichi registrati / massimale registrato, mediata sulle serie (non sulle sedute).
  const effSets = volumes.reduce((s, x) => s + x.v.doneIntensitySets, 0);
  const effSum = volumes.reduce((s, x) => s + (x.v.doneIntensityPct != null ? x.v.doneIntensityPct * x.v.doneIntensitySets : 0), 0);
  const effIntensity = effSets ? Math.round(effSum / effSets) : null;
  const upcoming = records.filter((r) => r.date > todayIso).length;
  const pvd = plannedVsDone(records, maxesByAthlete, todayIso);
  const progression = ctx === "cliente" ? loadProgression(records) : [];
  const tests = ctx === "cliente" ? testProgression(maxRows) : [];
  const allWods = wodResults(records.filter((r) => r.completed || r.scores));
  const wods = allWods.slice(0, 25);
  const wodTrendList = ctx === "cliente" ? wodTrends(allWods) : [];
  const perWeekDone = completedPerWeek(records, fromIso, todayIso);
  const discipline = disciplineWork(records, todayIso);

  // --- Fase 2: analisi di gruppo ---
  const memberInfo = (g: { memberIds: string[] }) => g.memberIds.map((mid) => ({ id: mid, name: clients.find((c) => c.id === mid)?.name || "Atleta", active: isActiveStatus(clients.find((c) => c.id === mid)?.status) }));
  const groupCompletions: GroupSessionCompletion[] =
    ctx === "gruppo" && relevantGroups[0]
      ? sessionCompletion({ records: allRecords, members: memberInfo(relevantGroups[0]), todayIso })
      : [];
  const completionSum = completionSummary(groupCompletions);
  const selectedSession =
    ctx === "gruppo"
      ? groupCompletions.find((s) => s.workoutId === searchParams.seduta) || groupCompletions.find((s) => s.status !== "in_programma") || null
      : null;
  const boardRecords = selectedSession ? records.filter((r) => r.workoutId === selectedSession.workoutId) : [];
  const board = selectedSession ? sessionBoard(boardRecords, selectedSession.expected) : [];
  const sessionLoads = selectedSession ? boardRecords.map((r) => ({ r, loads: athleteLoads(r) })).filter((x) => x.loads.length > 0) : [];
  const perGroupCompletion = ctx === "generale"
    ? new Map(groups.map((g) => [g.id, completionSummary(sessionCompletion({ records: allRecords, members: memberInfo(g), todayIso }))]))
    : new Map<string, ReturnType<typeof completionSummary>>();
  const athleteProgress = ctx === "gruppo"
    ? athletes.map((a) => ({ a, prog: loadProgression(records.filter((r) => r.athleteId === a.id)), tests: testProgression(maxRows.filter((m) => m.client_id === a.id && m.recorded_at.slice(0, 10) >= fromIso && m.recorded_at.slice(0, 10) <= toIso)) }))
    : [];
  const cycleView = cycleSel ? cycleAnalysis({ cycle: cycleSel, records, todayIso, sessions: ctx === "gruppo" ? groupCompletions : undefined }) : null;
  // Monitoraggio e adattamento (solo analisi individuale): suggerimenti motivati dai dati registrati, mai applicati in automatico.
  const fatigueSamples = ctx === "cliente" ? individual.filter((r) => r.completed && typeof (r as { fatigue?: number | null }).fatigue === "number").map((r) => (r as { fatigue: number }).fatigue) : [];
  const suggestions = ctx === "cliente" ? suggestAdjustments({ records, maxRows, todayIso, fatigue: fatigueSamples }) : [];
  const dimDist = ctx === "cliente" ? dimensionDistribution(records, todayIso) : null;
  const legacyCount = records.filter((r) => r.legacyDate).length;
  const completedOnByKey = new Map(records.map((r) => [r.key, r.completedOn ?? null]));

  const tabs: { v: number }[] = [{ v: 4 }, { v: 8 }, { v: 12 }];
  const qs = (p: number) => `/trainer/analisi?${new URLSearchParams({ ...(ctx !== "generale" ? { ctx } : {}), ...(id ? { id } : {}), periodo: String(p), ...(cycleSel ? { ciclo: cycleSel.id } : {}) }).toString()}`;
  const qsCycle = (cid: string | null) => `/trainer/analisi?${new URLSearchParams({ ...(ctx !== "generale" ? { ctx } : {}), ...(id ? { id } : {}), periodo: String(weeks), ...(cid ? { ciclo: cid } : {}) }).toString()}`;
  const qsSession = (wid: string) => `/trainer/analisi?${new URLSearchParams({ ctx: "gruppo", ...(id ? { id } : {}), periodo: String(weeks), ...(cycleSel ? { ciclo: cycleSel.id } : {}), seduta: wid }).toString()}`;

  // Per atleta (gruppo e panoramica)
  const perAthlete = athletes
    .map((a) => {
      const recs = records.filter((r) => r.athleteId === a.id);
      const ad = adherence(recs, todayIso);
      const ton = volumes.filter((x) => x.r.athleteId === a.id).reduce((s, x) => s + (x.v.doneTonnage || 0), 0);
      const last = recs.filter((r) => r.completed).map((r) => r.completedOn ?? r.date).sort().pop() || null;
      return { a, ad, ton, last };
    })
    .sort((x, y) => (y.ad.pct ?? -1) - (x.ad.pct ?? -1));

  const perGroup = ctx === "generale"
    ? groups.map((g) => {
        const recs = records.filter((r) => r.groupId === g.id);
        return { g, ad: adherence(recs, todayIso) };
      })
    : [];

  return (
    <div className="mx-auto max-w-[1680px] space-y-5 pb-10">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-lime-700">Analisi · {subject.sub}</p>
          <h1 className="text-3xl font-black tracking-tight sm:text-4xl">{subject.title}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-gray-200 bg-white p-0.5 text-sm font-semibold" role="tablist" aria-label="Periodo">
            {tabs.map((t) => (
              <Link key={t.v} href={qs(t.v)} role="tab" aria-selected={weeks === t.v} className={`rounded-lg px-3 py-1.5 ${weeks === t.v ? "bg-brand text-brand-dark" : "text-gray-600 hover:bg-gray-50"}`}>{t.v} sett.</Link>
            ))}
          </div>
          {ctx !== "generale" && <Link href="/trainer/analisi" className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm font-semibold text-gray-700 hover:bg-gray-50">← Panoramica</Link>}
          {(ctx === "gruppo" || ctx === "cliente") && id && (
            <Link href={`/trainer/programmazione?ctx=${ctx}&id=${id}`} className="rounded-lg bg-brand px-3 py-1.5 text-sm font-extrabold text-brand-dark">Programmazione</Link>
          )}
        </div>
      </div>

      {dataErrors.length > 0 ? (
        <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <p className="font-semibold">Dati non caricati correttamente: l&apos;analisi non viene mostrata per non presentare numeri incompleti.</p>
          <p className="mt-1 text-xs">Query non riuscite: {dataErrors.join(", ")}. Dettagli nel log del server.</p>
        </div>
      ) : (
      <>
      {cycles.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="analisi-cicli">
          <span className="text-xs font-semibold uppercase tracking-wide text-gray-500">Ciclo</span>
          <div className="inline-flex flex-wrap rounded-xl border border-gray-200 bg-white p-0.5 font-semibold">
            <Link href={qsCycle(null)} className={`rounded-lg px-3 py-1.5 ${!cycleSel ? "bg-brand text-brand-dark" : "text-gray-600 hover:bg-gray-50"}`}>Ultime {weeks} sett.</Link>
            {cycles.map((c) => (
              <Link key={c.id} href={qsCycle(c.id)} className={`rounded-lg px-3 py-1.5 ${cycleSel?.id === c.id ? "bg-brand text-brand-dark" : "text-gray-600 hover:bg-gray-50"}`}>{c.name}</Link>
            ))}
          </div>
          {searchParams.ciclo && !cycleSel && <span className="text-xs text-amber-700">Ciclo non trovato: mostrato il periodo libero.</span>}
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-5" data-testid="analisi-kpi">
        <Kpi label="Sedute completate" value={`${adh.done}/${adh.planned}`} sub={upcoming ? `${upcoming} ancora in programma` : "Nessuna seduta futura assegnata"} />
        <Kpi label="Aderenza" value={pctText(adh.pct)} sub={cycleSel ? `ciclo ${cycleSel.name}` : `ultime ${weeks} settimane`} />
        <Kpi label="Frequenza" value={freq == null ? "—" : `${freq}/sett.`} sub="sedute completate per settimana attiva (data di completamento)" />
        <Kpi label="Volume svolto" value={kg(doneTon || null)} sub={plannedTon ? `programmato ${kg(plannedTon)} (esercizi di forza con carico noto)` : "Nessun carico programmato calcolabile"} />
        <Kpi
          label="Intensità media"
          value={avgIntensity == null ? "—" : `${avgIntensity}% 1RM`}
          sub={`programmata · registrata: ${effIntensity == null ? "nessun carico registrato con 1RM noto" : `${effIntensity}% su ${effSets} serie`}`}
        />
      </div>

      {legacyCount > 0 && (
        <p className="text-xs text-gray-500">{legacyCount} {legacyCount === 1 ? "seduta completata non ha" : "sedute completate non hanno"} la data di completamento registrata: per queste si usa la data programmata.</p>
      )}

      <div className="grid gap-5 xl:grid-cols-2">
        <Card title="Aderenza settimanale">
          <Bars items={weekly.map((w) => ({ label: fmtDate(w.period), pct: w.pct, note: `${w.done}/${w.planned}` }))} />
          <LineChart
            points={weekly.filter((w) => w.pct != null).map((w) => ({ label: fmtDate(w.period), value: w.pct as number }))}
            format={(v) => `${v}%`}
          />
          {perWeekDone.length >= 2 && (
            <div className="mt-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Costanza: sedute completate per settimana (data effettiva)</p>
              <LineChart points={perWeekDone.map((w) => ({ label: fmtDate(w.period), value: w.done }))} format={(v) => `${v}`} />
            </div>
          )}
        </Card>
        <Card title="Aderenza mensile">
          <Bars items={monthly.map((m) => ({ label: new Date(`${m.period}-01T00:00:00`).toLocaleDateString("it-IT", { month: "short", year: "2-digit" }), pct: m.pct, note: `${m.done}/${m.planned}` }))} />
        </Card>
      </div>

      {ctx === "generale" && (
        <div className="grid gap-5 xl:grid-cols-2">
          <Card title="Per cliente">
            <AthleteTable rows={perAthlete} />
          </Card>
          <Card title="Per gruppo">
            {perGroup.length === 0 ? (
              <p className="text-sm text-gray-500">Nessun gruppo creato.</p>
            ) : (
              <ul className="divide-y divide-gray-100">
                {perGroup.map(({ g, ad }) => (
                  <li key={g.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                    <Link href={`/trainer/analisi?ctx=gruppo&id=${g.id}`} className="font-semibold hover:underline">{g.name}</Link>
                    <span className="text-xs text-gray-500">{g.memberIds.length} partecipanti · {perGroupCompletion.get(g.id)?.completed ?? 0}/{perGroupCompletion.get(g.id)?.due ?? 0} sedute complete (tutti gli attesi) · aderenza partecipanti {ad.done}/{ad.planned} <strong>{pctText(ad.pct)}</strong></span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}

      {ctx === "gruppo" && (
        <Card title="Partecipanti" right={<span className="text-xs text-gray-500">Risultati e carichi restano individuali</span>}>
          <AthleteTable rows={perAthlete} />
        </Card>
      )}


      {ctx === "gruppo" && (
        <>
          <Card title="Sedute del gruppo" right={<span className="text-xs text-gray-500">completata = tutti gli attesi hanno completato</span>}>
            {groupCompletions.length === 0 ? (
              <p className="text-sm text-gray-500">Nessuna seduta di gruppo con partecipanti attesi nel periodo.</p>
            ) : (
              <>
                <p className="mb-3 text-sm text-gray-600" data-testid="gruppo-riepilogo">
                  {completionSum.scheduled} {completionSum.scheduled === 1 ? "seduta programmata" : "sedute programmate"}: <strong>{completionSum.completed} complete</strong> · {completionSum.partial} parziali · {completionSum.notStarted} non iniziate · {completionSum.upcoming} in programma.
                  {completionSum.due > 0 && <> Partecipanti: {completionSum.doneTotal}/{completionSum.expectedTotal} hanno completato.</>}
                </p>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] text-sm">
                    <thead>
                      <tr className="text-left text-xs text-gray-500">
                        <th className="py-1 pr-3 font-medium">Data</th>
                        <th className="py-1 pr-3 font-medium">Seduta</th>
                        <th className="py-1 pr-3 text-right font-medium">Attesi</th>
                        <th className="py-1 pr-3 text-right font-medium">Completato</th>
                        <th className="py-1 pr-3 text-right font-medium">%</th>
                        <th className="py-1 pr-3 font-medium">Stato</th>
                        <th className="py-1 font-medium">Mancanti</th>
                      </tr>
                    </thead>
                    <tbody>
                      {groupCompletions.map((s) => (
                        <tr key={s.workoutId} className={`border-t border-gray-100 ${selectedSession?.workoutId === s.workoutId ? "bg-lime-50" : ""}`}>
                          <td className="py-1.5 pr-3 whitespace-nowrap">{fmtDate(s.date)}</td>
                          <td className="py-1.5 pr-3"><Link href={qsSession(s.workoutId)} className="font-semibold hover:underline">{s.title}</Link></td>
                          <td className="py-1.5 pr-3 text-right">{s.expected.length}</td>
                          <td className="py-1.5 pr-3 text-right">{s.status === "in_programma" ? "—" : `${s.completed.length}/${s.expected.length}`}</td>
                          <td className="py-1.5 pr-3 text-right font-semibold">{s.status === "in_programma" ? "—" : pctText(s.pct)}</td>
                          <td className="py-1.5 pr-3">
                            <span className={`rounded-full px-2 py-0.5 text-xs ${s.status === "completata" ? "bg-green-100 text-green-700" : s.status === "parziale" ? "bg-amber-100 text-amber-700" : s.status === "non_iniziata" ? "bg-red-100 text-red-700" : "bg-gray-100 text-gray-600"}`}>
                              {s.status === "completata" ? "Completata" : s.status === "parziale" ? "Parziale" : s.status === "non_iniziata" ? "Non iniziata" : "In programma"}
                            </span>
                          </td>
                          <td className="py-1.5 text-xs text-gray-600">
                            {s.status === "in_programma" ? "—" : s.missing.length === 0 ? "—" : s.missing.map((m) => m.name).join(", ")}
                            {s.withIndividual.length > 0 && <span className="block text-gray-400">Scheda individuale (non attesi): {s.withIndividual.map((m) => m.name).join(", ")}</span>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </Card>

          <Card title={selectedSession ? `Tabellone · ${selectedSession.title} (${fmtDate(selectedSession.date)})` : "Tabellone per seduta"} right={selectedSession && <span className="text-xs text-gray-500">{selectedSession.completed.length}/{selectedSession.expected.length} hanno completato · classifica solo tra risultati omogenei</span>}>
            {!selectedSession ? (
              <p className="text-sm text-gray-500">Nessuna seduta già svolta nel periodo: il tabellone compare quando c&apos;è almeno una seduta passata.</p>
            ) : board.length === 0 && sessionLoads.length === 0 ? (
              <p className="text-sm text-gray-500">Nessun risultato registrato dai partecipanti per questa seduta.</p>
            ) : (
              <div className="space-y-5">
                {board.map((b) => (
                  <div key={`${b.blockIndex}-${b.scoreType}-${b.label}`}>
                    <p className="text-sm font-semibold">
                      {b.blockType}{b.exercise ? ` · ${b.exercise}` : ""} <span className="text-xs font-normal text-gray-500">({b.label}, {b.unit}{b.direction === "asc" ? ", vince il valore più basso" : ""}{b.target ? `, obiettivo ${b.target}` : ""})</span>
                    </p>
                    <ul className="mt-1 divide-y divide-gray-100 text-sm">
                      {b.ranked.map((r) => (
                        <li key={r.athleteId} className="flex items-center justify-between gap-2 py-1">
                          <span><span className="inline-block w-6 text-xs font-bold text-gray-400">{r.rank ?? "·"}</span><Link href={`/trainer/analisi?ctx=cliente&id=${r.athleteId}`} className="hover:underline">{r.athleteName}</Link></span>
                          <strong>{r.display}</strong>
                        </li>
                      ))}
                      {b.scaled.map((r) => (
                        <li key={`s-${r.athleteId}`} className="flex items-center justify-between gap-2 py-1 text-gray-500">
                          <span><span className="inline-block w-6 text-xs">·</span>{r.athleteName} <span className="text-xs">(scalato, fuori classifica)</span></span>
                          <span>{r.display}</span>
                        </li>
                      ))}
                    </ul>
                    {b.note && <p className="mt-1 text-xs text-gray-500">{b.note}</p>}
                    {b.notComparable.length > 0 && <p className="mt-1 text-xs text-amber-700">Non confrontabili: {b.notComparable.map((n) => `${n.athleteName} (${n.reason})`).join(", ")}.</p>}
                    {b.missing.length > 0 && <p className="mt-1 text-xs text-gray-400">Senza risultato: {b.missing.join(", ")}.</p>}
                  </div>
                ))}
                {sessionLoads.length > 0 && (
                  <div>
                    <p className="text-sm font-semibold">Carichi registrati <span className="text-xs font-normal text-gray-500">(solo esercizi univoci nel blocco · carico migliore, serie, programmato)</span></p>
                    <ul className="mt-1 divide-y divide-gray-100 text-sm">
                      {sessionLoads.flatMap(({ r, loads }) => loads.map((l, i) => (
                        <li key={`${r.athleteId}-${i}`} className="flex flex-wrap items-center justify-between gap-2 py-1">
                          <span>{r.athleteName} · {l.exercise}</span>
                          <span className="text-xs text-gray-600"><strong>{l.bestKg} kg</strong> · {l.sets}{l.plannedSets ? `/${l.plannedSets}` : ""} serie{l.plannedKg ? ` · programmato ${l.plannedKg} kg` : ""}</span>
                        </li>
                      )))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </Card>

          <Card title="Progressione per atleta" right={<span className="text-xs text-gray-500">carichi registrati e massimali nel periodo</span>}>
            {athleteProgress.every((x) => x.prog.length === 0 && x.tests.length === 0) ? (
              <p className="text-sm text-gray-500">Nessun carico o massimale registrato dai partecipanti nel periodo.</p>
            ) : (
              <ul className="divide-y divide-gray-100 text-sm">
                {athleteProgress.filter((x) => x.prog.length > 0 || x.tests.length > 0).map(({ a, prog, tests: t }) => (
                  <li key={a.id} className="py-2">
                    <Link href={`/trainer/analisi?ctx=cliente&id=${a.id}`} className="font-semibold hover:underline">{a.name}</Link>
                    <ul className="mt-1 space-y-0.5 text-xs text-gray-600">
                      {prog.slice(0, 5).map((p) => <li key={p.name}>{p.name}: {p.first} → <strong>{p.last} kg</strong> ({p.delta > 0 ? "+" : ""}{p.delta} kg, {p.points.length} sedute)</li>)}
                      {t.slice(0, 5).map((m) => <li key={`${m.category}|${m.name}|${m.metric}`}>{TEST_CATEGORY_LABELS[m.category] || m.category} · {m.name}: <strong>{formatTestValue(m.metric, m.last)}</strong> (migliore {formatTestValue(m.metric, m.best)}, {m.count} reg.)</li>)}
                    </ul>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}

      {cycleView && cycleSel && (
        <Card title={`Andamento nel ciclo · ${cycleSel.name}`} right={<span className="text-xs text-gray-500">{fmtDate(cycleView.from)} – {fmtDate(cycleView.to)} · {cycleSel.week_count} settimane</span>}>
          {!cycleView.hasData ? (
            <p className="text-sm text-gray-500">Nessuna seduta di questo {ctx === "cliente" ? "atleta" : ctx === "gruppo" ? "gruppo" : "insieme di clienti"} nelle date del ciclo.</p>
          ) : (
            <div className="space-y-4">
              <Bars items={cycleView.weeks.map((w) => ({ label: `Sett. ${w.n}`, pct: w.future ? null : w.pct, note: w.future ? "futura" : `${w.done}/${w.planned}` }))} />
              {cycleView.groupCompletedSessions && (
                <p className="text-xs text-gray-600">Sedute di gruppo completate da tutti gli attesi nel ciclo: <strong>{cycleView.groupCompletedSessions.completed}/{cycleView.groupCompletedSessions.total}</strong>.</p>
              )}
              {ctx !== "cliente" && (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[480px] text-sm">
                    <thead>
                      <tr className="text-left text-xs text-gray-500">
                        <th className="py-1 pr-3 font-medium">Atleta</th>
                        {cycleView.weeks.map((w) => <th key={w.n} className="py-1 pr-2 text-right font-medium">S{w.n}</th>)}
                        <th className="py-1 text-right font-medium">Ciclo</th>
                      </tr>
                    </thead>
                    <tbody>
                      {cycleView.athletes.map((a) => (
                        <tr key={a.id} className="border-t border-gray-100">
                          <td className="py-1.5 pr-3"><Link href={`/trainer/analisi?ctx=cliente&id=${a.id}${cycleSel ? `&ciclo=${cycleSel.id}` : ""}`} className="font-semibold hover:underline">{a.name}</Link></td>
                          {a.weeks.map((w, i) => <td key={i} className="py-1.5 pr-2 text-right text-xs">{w.future || w.planned === 0 ? "—" : `${w.pct}%`}</td>)}
                          <td className="py-1.5 text-right font-semibold">{pctText(a.pct)} <span className="text-xs font-normal text-gray-400">{a.done}/{a.planned}</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <p className="text-xs text-gray-500">Le sedute sono attribuite al ciclo solo per data (dal {fmtDate(cycleView.from)} al {fmtDate(cycleView.to)}). Progressione dei carichi e WOD qui sotto si riferiscono allo stesso intervallo{ctx === "cliente" ? " (i massimali mostrano l'intero storico dei test)" : ""}.</p>
            </div>
          )}
        </Card>
      )}

      {ctx === "cliente" && (
        <Card title="Suggerimenti di adattamento" right={<span className="text-xs text-gray-500">proposte motivate dai dati registrati · nessuna modifica automatica</span>}>
          {suggestions.length === 0 ? (
            <p className="text-sm text-gray-500">Nessun suggerimento: i dati registrati non indicano scostamenti.</p>
          ) : (
            <ul className="divide-y divide-gray-100 text-sm" data-testid="suggerimenti">
              {suggestions.map((sg) => (
                <li key={sg.id} className="py-2">
                  <p className="font-semibold"><span className={`mr-2 rounded-full px-2 py-0.5 text-xs ${sg.severity === "azione" ? "bg-red-100 text-red-700" : sg.severity === "attenzione" ? "bg-amber-100 text-amber-700" : "bg-gray-100 text-gray-600"}`}>{sg.severity === "azione" ? "Azione" : sg.severity === "attenzione" ? "Attenzione" : "Info"}</span>{sg.title}</p>
                  <p className="mt-0.5 text-xs text-gray-500">Perché: {sg.because.join(" · ")}</p>
                  <p className="mt-0.5 text-xs text-gray-700">{sg.proposal}</p>
                </li>
              ))}
            </ul>
          )}
          {dimDist && (
            <p className="mt-3 text-xs text-gray-500" data-testid="dimensioni">
              {dimDist.total - dimDist.unclassified > 0
                ? <>Dimensioni del lavoro programmato (da prescrizioni strutturate): {DIMENSIONS.map((d) => `${DIMENSION_LABEL[d]} ${dimDist.counts[d]}`).join(" · ")}{dimDist.unclassified > 0 ? ` · non classificabili ${dimDist.unclassified}` : ""}.</>
                : <>Dimensioni neurale/muscolare/metabolica: nessuna prescrizione strutturata classificabile nel periodo (le sedute scritte a mano non vengono classificate).</>}
            </p>
          )}
        </Card>
      )}

      <Card title="Programmato e svolto" right={<span className="text-xs text-gray-500">serie previste vs registrate · carico previsto vs svolto</span>}>
        {pvd.length === 0 ? (
          <p className="text-sm text-gray-500">Nessuna seduta già prevista nel periodo.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="text-left text-xs text-gray-500">
                  <th className="py-1 pr-3 font-medium">Data</th>
                  {ctx !== "cliente" && <th className="py-1 pr-3 font-medium">Atleta</th>}
                  <th className="py-1 pr-3 font-medium">Seduta</th>
                  <th className="py-1 pr-3 font-medium">Stato</th>
                  <th className="py-1 pr-3 font-medium">Completata il</th>
                  <th className="py-1 pr-3 text-right font-medium">Serie</th>
                  <th className="py-1 pr-3 text-right font-medium">Carico prev.</th>
                  <th className="py-1 text-right font-medium">Carico svolto</th>
                </tr>
              </thead>
              <tbody>
                {pvd.slice(0, 60).map((p, i) => (
                  <tr key={i} className="border-t border-gray-100">
                    <td className="py-1.5 pr-3 whitespace-nowrap">{fmtDate(p.date)}</td>
                    {ctx !== "cliente" && <td className="py-1.5 pr-3">{p.athleteName}</td>}
                    <td className="py-1.5 pr-3">{p.title}</td>
                    <td className="py-1.5 pr-3"><span className={`rounded-full px-2 py-0.5 text-xs ${p.completed ? "bg-green-100 text-green-700" : "bg-amber-100 text-amber-700"}`}>{p.completed ? "Completata" : "Non completata"}</span></td>
                    <td className="py-1.5 pr-3 whitespace-nowrap text-xs text-gray-600">{p.completedOn ? fmtDate(p.completedOn) : "—"}</td>
                    <td className="py-1.5 pr-3 text-right">{p.plannedSets ? `${p.doneSets}/${p.plannedSets}` : "—"}</td>
                    <td className="py-1.5 pr-3 text-right">{kg(p.plannedTonnage)}</td>
                    <td className="py-1.5 text-right">{kg(p.doneTonnage)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="grid gap-5 xl:grid-cols-2">
        <Card title="Risultati WOD e lavori metabolici">
          {wods.length === 0 ? (
            <p className="text-sm text-gray-500">Nessun risultato registrato nel periodo.</p>
          ) : (
            <ul className="divide-y divide-gray-100 text-sm">
              {wods.map((w, i) => (
                <li key={i} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                  <span><span className="text-xs text-gray-400">{fmtDate(w.date)}</span> {ctx !== "cliente" && <strong>{w.athleteName} · </strong>}{w.title}</span>
                  <span className="text-xs"><span className="text-gray-500">{w.label}{w.target ? ` (obiettivo ${w.target})` : ""}</span> <strong>{w.value}</strong>{w.rx ? "" : " · scalato"}</span>
                </li>
              ))}
            </ul>
          )}
          {wodTrendList.length > 0 && (
            <div className="mt-4">
              <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500">WOD ripetuti: evoluzione del risultato</p>
              <ul className="space-y-3 text-sm">
                {wodTrendList.map((t) => (
                  <li key={`${t.title}|${t.scoreType}`}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">{t.title} <span className="text-xs font-normal text-gray-500">({t.label})</span></span>
                      <span className="text-xs text-gray-600">{t.points[0].display} → <strong>{t.points[t.points.length - 1].display}</strong>{t.improved === null ? " · invariato" : t.improved ? " · migliorato" : " · peggiorato"}</span>
                    </div>
                    <LineChart points={t.points.map((p) => ({ label: fmtDate(p.date), value: p.value }))} format={(v) => (t.scoreType === "for_time" ? `${Math.floor(v / 60)}:${String(Math.round(v % 60)).padStart(2, "0")}` : String(v))} lowerIsBetter={t.lowerIsBetter} />
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>

        {ctx === "cliente" ? (
          <Card title="Progressione dei carichi e dei massimali">
            {progression.length === 0 && tests.length === 0 ? (
              <p className="text-sm text-gray-500">Nessun carico o massimale registrato nel periodo.</p>
            ) : (
              <div className="space-y-4">
                {progression.length > 0 && (
                  <ul className="divide-y divide-gray-100 text-sm">
                    {progression.map((p) => (
                      <li key={p.name} className="py-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium">{p.name}</span>
                          <span className="text-xs text-gray-600">{p.first} → <strong>{p.last} kg</strong> · migliore {p.best} · {p.delta > 0 ? "+" : ""}{p.delta} kg in {p.points.length} sedute</span>
                        </div>
                        <LineChart points={p.points.map((x) => ({ label: fmtDate(x.date), value: x.kg }))} format={(v) => `${v} kg`} />
                      </li>
                    ))}
                  </ul>
                )}
                {Object.entries(
                  tests.reduce<Record<string, typeof tests>>((acc, t) => ((acc[t.category] ||= []).push(t), acc), {})
                ).map(([cat, list]) => (
                  <div key={cat}>
                    <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500">{TEST_CATEGORY_LABELS[cat] || cat}</p>
                    <ul className="divide-y divide-gray-100 text-sm">
                      {list.map((m) => (
                        <li key={`${m.name}|${m.metric}`} className="py-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium">{m.name}</span>
                            <span className="text-xs text-gray-600">
                              {formatTestValue(m.metric, m.first)} → <strong>{formatTestValue(m.metric, m.last)}</strong> · migliore {formatTestValue(m.metric, m.best)} ({m.count} {m.count === 1 ? "registrazione" : "registrazioni"})
                            </span>
                          </div>
                          <LineChart points={m.points.map((x) => ({ label: fmtDate(x.date), value: x.value }))} format={(v) => formatTestValue(m.metric, v)} lowerIsBetter={m.lowerIsBetter} />
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            )}
          </Card>
        ) : (
          <Card title="Progressione">
            <p className="text-sm text-gray-500">La progressione dei carichi e dei massimali è per atleta: apri l&apos;analisi individuale dalla tabella dei partecipanti.</p>
          </Card>
        )}
      </div>

      <Card title="Lavoro per disciplina" right={<span className="text-xs text-gray-500">blocchi programmati e svolti, dal tipo di blocco salvato</span>}>
        {discipline.rows.length === 0 ? (
          <p className="text-sm text-gray-500">Nessun blocco classificabile per disciplina nel periodo.</p>
        ) : (
          <ul className="space-y-1.5">
            {discipline.rows.map((d) => (
              <li key={d.key} className="flex items-center gap-3 text-sm">
                <span className="w-32 shrink-0 text-xs font-medium">{DOMAINS[d.key].label}</span>
                <span className="h-2.5 flex-1 overflow-hidden rounded-full bg-gray-100">
                  <span className="block h-full rounded-full" style={{ width: `${d.blocksPlanned ? Math.round((d.blocksDone / d.blocksPlanned) * 100) : 0}%`, background: DOMAINS[d.key].hex }} />
                </span>
                <span className="w-44 shrink-0 text-right text-xs text-gray-600">{d.blocksDone}/{d.blocksPlanned} blocchi · {d.sessions} sedute</span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-xs text-gray-500">
          {discipline.multiSessions > 0 ? `${discipline.multiSessions} sedute multidominio (più discipline nella stessa seduta). ` : ""}
          {discipline.unclassifiedBlocks > 0 ? `${discipline.unclassifiedBlocks} blocchi (Bodybuilding, Skills o non classificati) non assegnati a una disciplina. ` : ""}
          Le dimensioni neurale, muscolare e metabolica non sono ancora calcolabili: nelle schede non è salvata alcuna informazione che le distingua.
        </p>
      </Card>
      </>
      )}
    </div>
  );
}

function AthleteTable({ rows }: { rows: { a: { id: string; name: string }; ad: { planned: number; done: number; pct: number | null }; ton: number; last: string | null }[] }) {
  if (rows.length === 0) return <p className="text-sm text-gray-500">Nessun partecipante.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[420px] text-sm">
        <thead>
          <tr className="text-left text-xs text-gray-500">
            <th className="py-1 pr-3 font-medium">Atleta</th>
            <th className="py-1 pr-3 text-right font-medium">Sedute</th>
            <th className="py-1 pr-3 text-right font-medium">Aderenza</th>
            <th className="py-1 pr-3 text-right font-medium">Volume svolto</th>
            <th className="py-1 text-right font-medium">Ultima</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ a, ad, ton, last }) => (
            <tr key={a.id} className="border-t border-gray-100">
              <td className="py-1.5 pr-3"><Link href={`/trainer/analisi?ctx=cliente&id=${a.id}`} className="font-semibold hover:underline">{a.name}</Link></td>
              <td className="py-1.5 pr-3 text-right">{ad.done}/{ad.planned}</td>
              <td className="py-1.5 pr-3 text-right font-semibold">{pctText(ad.pct)}</td>
              <td className="py-1.5 pr-3 text-right">{ton ? kg(ton) : "—"}</td>
              <td className="py-1.5 text-right text-xs text-gray-500">{last ? fmtDate(last) : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function NotFound({ what }: { what: string }) {
  return (
    <div className="card">
      <p className="font-semibold">Nessun {what} trovato.</p>
      <Link href="/trainer/analisi" className="text-sm text-lime-700 underline">Torna alla panoramica</Link>
    </div>
  );
}
