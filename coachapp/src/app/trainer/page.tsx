import Link from "next/link";
import { requireTrainer } from "@/lib/auth";
import { DOMAINS, DOMAIN_ORDER, domainFromActivity, domainOfSession, domainLabelOfSession, type DomainKey } from "@/lib/domains";
import {
  addDaysIso, adherenceRange, buildUnits, clientKpi, completedBetween, delta, mondayIso, pct, romeDate, romeHour, sessionItems, weekSessions,
  type AssignmentRow, type GroupMemberRow, type GroupScoreRow, type GroupWorkoutRow,
} from "@/lib/dashboardKpi";

// Dashboard Coach (tema scuro). Ogni numero deriva da dati reali del trainer:
// clienti, schede individuali (workout_assignments), sedute e completamenti di gruppo
// (group_workouts / group_workout_scores), cicli, programmi e sessioni di programmazione.
// Formule e fuso Europe/Rome: vedi src/lib/dashboardKpi.ts.

const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86400000);
const DOW = ["Lun", "Mar", "Mer", "Gio", "Ven", "Sab", "Dom"];

type Assignment = {
  id: string;
  client_id: string;
  date: string;
  title: string | null;
  activity_type: string | null;
  completed: boolean | null;
};

function Panel({ title, action, children, className = "" }: { title: string; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl border border-white/10 bg-[#0d1420] p-5 ${className}`}>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="text-sm font-bold text-white">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

// href (facoltativo): l'indicatore diventa il punto di accesso all'analisi di dettaglio, senza cambiare l'aspetto.
function Stat({ label, value, sub, subTone = "up", children, href }: { label: string; value: string; sub?: string | null; subTone?: "up" | "muted"; children?: React.ReactNode; href?: string }) {
  const body = (
    <>
      <p className="text-xs font-medium text-slate-400">{label}</p>
      <p className="mt-2 text-3xl font-black tracking-tight text-white">{value}</p>
      {sub && <p className={`mt-1 text-xs font-semibold ${subTone === "up" ? "text-brand" : "text-slate-500"}`}>{sub}</p>}
      {children}
    </>
  );
  const cls = "rounded-2xl border border-white/10 bg-[#0d1420] p-4";
  return href ? <Link href={href} className={`block ${cls} transition hover:border-white/25`}>{body}</Link> : <div className={cls}>{body}</div>;
}

function Donut({ parts, centerTop, centerBottom }: { parts: { color: string; value: number }[]; centerTop: string; centerBottom: string }) {
  const total = parts.reduce((s, p) => s + p.value, 0);
  const r = 52;
  const c = 2 * Math.PI * r;
  let offset = 0;
  return (
    <svg viewBox="0 0 140 140" className="h-36 w-36 shrink-0">
      <circle cx="70" cy="70" r={r} fill="none" stroke="rgba(255,255,255,.06)" strokeWidth="16" />
      {total > 0 &&
        parts.map((p, i) => {
          const len = (p.value / total) * c;
          const el = (
            <circle key={i} cx="70" cy="70" r={r} fill="none" stroke={p.color} strokeWidth="16" strokeDasharray={`${Math.max(len - 2, 0)} ${c - Math.max(len - 2, 0)}`} strokeDashoffset={-offset} transform="rotate(-90 70 70)" />
          );
          offset += len;
          return el;
        })}
      <text x="70" y="68" textAnchor="middle" className="fill-white" fontSize="22" fontWeight="800">{centerTop}</text>
      <text x="70" y="86" textAnchor="middle" className="fill-slate-400" fontSize="9">{centerBottom}</text>
    </svg>
  );
}

export default async function TrainerDashboard({ searchParams }: { searchParams?: { vista?: string } }) {
  const { supabase, profile } = await requireTrainer();
  const vista = searchParams?.vista === "mese" ? "mese" : "settimana";

  // Tutte le date sono calcolate nel fuso Europe/Rome (giorno, settimana lun-dom, mese).
  const today = new Date();
  const todayIso = romeDate(today) as string;
  const weekFrom = mondayIso(todayIso);
  const weekIso = Array.from({ length: 7 }, (_, i) => addDaysIso(weekFrom, i));
  const rangeStart = addDaysIso(weekFrom, -21); // 4 settimane di calendario compresa la corrente (grafici)
  const rangeEnd = weekIso[6];
  const win28From = addDaysIso(todayIso, -27); // ultimi 28 giorni (oggi incluso)
  const prev28From = addDaysIso(todayIso, -55);
  const fetchFrom = prev28From < addDaysIso(weekFrom, -49) ? prev28From : addDaysIso(weekFrom, -49);
  const cutoffIso = new Date(today.getTime() - 16 * 86400000).toISOString(); // completamenti recenti anche di sedute programmate prima

  // Tutte le query indipendenti partono insieme (un solo giro verso Supabase invece di 6 giri in sequenza).
  // Ogni query e' filtrata per trainer (o limitata dalla RLS per le tabelle senza trainer_id) e ristretta in memoria
  // ai gruppi/programmi del trainer: il risultato e' identico a prima, ma con meno attese.
  const gwCols = "id, group_id, date, title";
  const [clientsRes, assignRes, assignDoneRes, cyclesRes, groupsRes, programsRes, gwRangeRes, membersRes, scoresRecentRes, pmRes, sessionsRes, unreadRes] = await Promise.all([
    supabase
      .from("clients")
      .select("id, status, created_at, profiles:profile_id(full_name)")
      .eq("trainer_id", profile.id),
    supabase
      .from("workout_assignments")
      .select("id, client_id, date, title, activity_type, completed, completed_at")
      .eq("trainer_id", profile.id)
      .gte("date", fetchFrom)
      .lte("date", rangeEnd),
    // completate di recente ma programmate fuori finestra: servono per la data effettiva di completamento
    supabase
      .from("workout_assignments")
      .select("id, client_id, date, title, activity_type, completed, completed_at")
      .eq("trainer_id", profile.id)
      .eq("completed", true)
      .gte("completed_at", cutoffIso),
    supabase
      .from("training_cycles")
      .select("id, name, subtitle, start_date, week_count, goals")
      .eq("trainer_id", profile.id)
      .order("created_at", { ascending: false }),
    supabase.from("workout_groups").select("id, name").eq("trainer_id", profile.id),
    supabase.from("programs").select("id, name").eq("trainer_id", profile.id),
    // sedute condivise in finestra, con i risultati di tutti i partecipanti annidati
    supabase
      .from("group_workouts")
      .select(`${gwCols}, group_workout_scores(group_workout_id, client_id, completed, completed_at)`)
      .eq("trainer_id", profile.id)
      .gte("date", fetchFrom)
      .lte("date", rangeEnd),
    supabase.from("group_members").select("group_id, client_id, joined_at"),
    supabase.from("group_workout_scores").select("group_workout_id, client_id, completed, completed_at").eq("completed", true).gte("completed_at", cutoffIso),
    supabase.from("program_members").select("program_id, client_id, completed"),
    supabase
      .from("training_sessions")
      .select("id, cycle_id, session_date, domain, title, duration")
      .eq("trainer_id", profile.id)
      .gte("session_date", rangeStart)
      .lte("session_date", rangeEnd),
    supabase.from("messages").select("id", { count: "exact", head: true }).eq("receiver_id", profile.id).is("read_at", null),
  ]);

  // Una query fallita NON deve passare per "zero dati": ogni errore viene registrato e segnalato nella pagina.
  const dataErrors: string[] = [];
  const chk = (label: string, error: { message: string } | null | undefined) => {
    if (error) {
      dataErrors.push(label);
      console.error(`[dashboard] query "${label}" fallita: ${error.message}`);
    }
  };
  chk("clienti", clientsRes.error);
  chk("schede individuali", assignRes.error);
  chk("completamenti individuali recenti", assignDoneRes.error);
  chk("cicli", cyclesRes.error);
  chk("gruppi", groupsRes.error);
  chk("programmi", programsRes.error);
  chk("sedute di gruppo", gwRangeRes.error);
  chk("iscritti ai gruppi", membersRes.error);
  chk("completamenti di gruppo recenti", scoresRecentRes.error);
  chk("iscritti ai programmi", pmRes.error);
  chk("sessioni di programmazione", sessionsRes.error);
  const unreadErr = unreadRes.error;
  const unread = unreadRes.count;

  const clients = (clientsRes.data || []) as unknown as { id: string; status: string; created_at: string; profiles: { full_name: string } | null }[];
  const assignments = [...((assignRes.data || []) as Assignment[]), ...((assignDoneRes.data || []) as Assignment[])];
  const cycles = (cyclesRes.data || []) as { id: string; name: string; subtitle: string | null; start_date: string; week_count: number; goals: unknown }[];
  const groups = (groupsRes.data || []) as { id: string; name: string }[];
  const programIds = ((programsRes.data || []) as { id: string }[]).map((p) => p.id);
  const groupName = new Map(groups.map((g) => [g.id, g.name]));
  const groupIds = groups.map((g) => g.id);
  const sessions = (sessionsRes.data || []) as { id: string; cycle_id: string; session_date: string; domain: string; title: string; duration: string | null }[];

  // Sedute condivise: in finestra per data + quelle completate di recente (programmate prima).
  type GwWithScores = GroupWorkoutRow & { group_workout_scores?: GroupScoreRow[] | null };
  const gwMap = new Map<string, GroupWorkoutRow>();
  const scoreMap = new Map<string, GroupScoreRow>();
  const addScores = (list: GroupScoreRow[] | null | undefined) => {
    for (const s of list || []) scoreMap.set(`${s.group_workout_id}|${s.client_id}`, s);
  };
  for (const g of (gwRangeRes.data || []) as unknown as GwWithScores[]) {
    if (!groupIds.includes(g.group_id)) continue;
    gwMap.set(g.id, { id: g.id, group_id: g.group_id, date: g.date, title: g.title });
    addScores(g.group_workout_scores);
  }
  const scoresRecent = (scoresRecentRes.data || []) as GroupScoreRow[];
  const missingGw = Array.from(new Set(scoresRecent.map((s) => s.group_workout_id))).filter((id) => !gwMap.has(id));
  if (missingGw.length && groupIds.length) {
    // Caso raro (seduta programmata prima della finestra ma completata di recente): unico giro aggiuntivo.
    const { data: extra, error: extraErr } = await supabase
      .from("group_workouts")
      .select(`${gwCols}, group_workout_scores(group_workout_id, client_id, completed, completed_at)`)
      .eq("trainer_id", profile.id)
      .in("id", missingGw)
      .in("group_id", groupIds);
    chk("sedute di gruppo (completate di recente)", extraErr);
    for (const g of (extra || []) as unknown as GwWithScores[]) {
      gwMap.set(g.id, { id: g.id, group_id: g.group_id, date: g.date, title: g.title });
      addScores(g.group_workout_scores);
    }
  }
  const members = ((membersRes.data || []) as GroupMemberRow[]).filter((m) => groupIds.includes(m.group_id));
  const scores = Array.from(scoreMap.values());

  const units = buildUnits({
    assignments: assignments as AssignmentRow[],
    groupWorkouts: Array.from(gwMap.values()),
    members,
    scores,
    clients,
  });
  const unitsGw = new Map<string, { groupId: string; title: string | null; date: string; total: number; done: number }>();
  for (const u of units) {
    if (u.kind !== "group") continue;
    const g = gwMap.get(u.groupWorkoutId!);
    const cur = unitsGw.get(u.groupWorkoutId!) || { groupId: g?.group_id || "", title: g?.title || null, date: u.date, total: 0, done: 0 };
    cur.total += 1;
    if (u.completed) cur.done += 1;
    unitsGw.set(u.groupWorkoutId!, cur);
  }
  // Programmi assegnati (percorsi a durata fissa): "in corso" = almeno un iscritto attivo non ancora arrivato in fondo.
  const activeClientIds = new Set(clients.filter((c) => c.status === "attivo" || c.status === "in_scadenza").map((c) => c.id));
  const programsRunning = new Set(
    ((pmRes.data || []) as { program_id: string; client_id: string; completed: boolean }[])
      .filter((m) => programIds.includes(m.program_id) && !m.completed && activeClientIds.has(m.client_id))
      .map((m) => m.program_id)
  ).size;

  const clientName = new Map(clients.map((c) => [c.id, c.profiles?.full_name || "Cliente"]));

  // --- Statistiche ---
  // Clienti: attivi = stato attivo|in_scadenza; "+N" = attivi creati nel mese corrente (Europe/Rome).
  const { active: activeClients, newThisMonth } = clientKpi(clients, today);

  // Cicli generali (training_cycles) in corso per data. I programmi assegnati (programs) sono contati a parte.
  const activeCycles = cycles.filter((c) => {
    const end = iso(addDays(new Date(`${c.start_date}T00:00:00Z`), c.week_count * 7 - 1));
    return c.start_date <= todayIso && todayIso <= end;
  });

  // Sessioni settimana: 1 per scheda individuale + 1 per seduta condivisa (non per partecipante).
  const wk = weekSessions(units, weekIso[0], weekIso[6]);
  const weekAssign = { length: wk.total };
  const weekDone = wk.done;

  // Aderenza: completamenti effettivi / unita' atleta attese con data <= oggi (individuali + partecipanti ai gruppi),
  // ultimi 28 giorni contro i 28 precedenti.
  const adh = adherenceRange(units, win28From, todayIso);
  const adhPrevR = adherenceRange(units, prev28From, addDaysIso(win28From, -1));
  const adhCur = adh.pct;
  const adhPrev = adhPrevR.pct;

  // Allenamenti completati: per data effettiva di completamento (completed_at, Roma), 7 gg contro 7 precedenti.
  const done7 = completedBetween(units, addDaysIso(todayIso, -6), todayIso);
  const donePrev7 = completedBetween(units, addDaysIso(todayIso, -13), addDaysIso(todayIso, -7));

  // --- Panoramica (barre = sedute assegnate, linea = completate; gruppo = 1 per seduta) ---
  const bars =
    vista === "settimana"
      ? weekIso.map((d, i) => {
          const s = weekSessions(units, d, d);
          return { label: DOW[i], total: s.total, done: s.done };
        })
      : [3, 2, 1, 0].map((back) => {
          const s = weekSessions(units, addDaysIso(weekFrom, -7 * back), addDaysIso(weekFrom, -7 * back + 6));
          return { label: back === 0 ? "Questa" : `-${back} sett.`, total: s.total, done: s.done };
        });
  const ov = vista === "settimana" ? weekSessions(units, weekIso[0], weekIso[6]) : weekSessions(units, addDaysIso(weekFrom, -21), weekIso[6]);
  const maxBar = Math.max(1, ...bars.map((b) => b.total));
  const chartW = 520;
  const chartH = 170;
  const step = chartW / bars.length;

  // --- Distribuzione del lavoro (ultime 4 settimane: schede + sessioni di programmazione) ---
  const dist = new Map<DomainKey, number>();
  for (const a of sessionItems(units, rangeStart, rangeEnd)) {
    const k = domainFromActivity(a.activityType);
    dist.set(k, (dist.get(k) || 0) + 1);
  }
  for (const s of sessions) {
    const k = domainOfSession(s.domain);
    dist.set(k, (dist.get(k) || 0) + 1);
  }
  const distKeys = [...DOMAIN_ORDER, "altro" as DomainKey].filter((k) => (dist.get(k) || 0) > 0);
  const distTotal = distKeys.reduce((s, k) => s + (dist.get(k) || 0), 0);

  // --- Trend aderenza (4 settimane) ---
  const trend = [3, 2, 1, 0].map((back) => {
    const from = addDaysIso(weekFrom, -7 * back);
    const to = addDaysIso(weekFrom, -7 * back + 6);
    const r = adherenceRange(units, from, to < todayIso ? to : todayIso);
    return { label: back === 0 ? "Corrente" : `S-${back}`, value: r.pct };
  });
  const trendPts = trend
    .map((t, i) => (t.value === null ? null : `${20 + i * 90},${70 - (t.value / 100) * 60}`))
    .filter(Boolean)
    .join(" ");

  // --- Programmazione settimanale ---
  const sessionsOfDay = (d: string) => sessions.filter((s) => s.session_date === d);
  const todayAssign = units.filter((u) => u.kind === "individual" && u.date === todayIso);
  const groupSessionsOfDay = (d: string) => Array.from(unitsGw.entries()).filter(([, g]) => g.date === d);
  const todayGroups = groupSessionsOfDay(todayIso);

  const firstName = (profile.full_name || "").split(" ")[0] || "Coach";
  const hour = romeHour(today);
  const greet = hour < 12 ? "Buongiorno" : hour < 18 ? "Buon pomeriggio" : "Buonasera";
  const todayLabel = today.toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Rome" });
  const cycleNow = activeCycles[0];
  const cycleWeek = cycleNow ? Math.min(cycleNow.week_count, Math.floor((new Date(`${todayIso}T00:00:00Z`).getTime() - new Date(`${cycleNow.start_date}T00:00:00Z`).getTime()) / (7 * 86400000)) + 1) : null;

  return (
    <div className="mx-auto max-w-[1680px] space-y-5 pb-8 text-slate-200">
      {(dataErrors.length > 0 || unreadErr) && (
        <div role="alert" className="rounded-xl border border-amber-400/40 bg-amber-500/10 px-4 py-2 text-xs font-semibold text-amber-200">
          Dati non caricati correttamente ({[...dataErrors, ...(unreadErr ? ["messaggi"] : [])].join(", ")}): i valori mostrati possono essere incompleti. Dettagli nel log del server.
        </div>
      )}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black tracking-tight !text-white">
            {greet}, {firstName}
          </h1>
          <p className="mt-1 text-sm text-slate-400 first-letter:uppercase">{todayLabel}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/trainer/programmazione" className="rounded-xl bg-brand px-4 py-2.5 text-sm font-extrabold text-brand-dark shadow-[0_0_20px_rgba(183,246,0,.25)] hover:brightness-95">
            + Nuova sessione
          </Link>
          <Link href="/trainer/nuovo-cliente" className="rounded-xl border border-white/15 px-4 py-2.5 text-sm font-bold text-white hover:bg-white/5">
            + Aggiungi cliente
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-5">
        <Stat href="/trainer/clienti" label="Clienti attivi" value={String(activeClients)} sub={newThisMonth > 0 ? `+${newThisMonth} questo mese` : `${clients.length} totali`} subTone={newThisMonth > 0 ? "up" : "muted"} />
        <Stat href="/trainer/programmazione" label="Programmi in corso" value={String(activeCycles.length + programsRunning)} sub={programsRunning > 0 || activeCycles.length > 1 ? `${activeCycles.length} ${activeCycles.length === 1 ? "ciclo" : "cicli"} · ${programsRunning} ${programsRunning === 1 ? "programma" : "programmi"}` : cycleNow ? `${cycleNow.name} · sett. ${cycleWeek}/${cycleNow.week_count}` : "Nessun ciclo attivo"} subTone="muted" />
        <Stat href="/trainer/analisi?periodo=4" label="Sessioni settimana" value={`${weekDone}/${weekAssign.length}`} sub={weekAssign.length ? `${pct(weekDone, weekAssign.length)}% completate${wk.groupTotal > 0 ? ` · ${wk.groupTotal} di gruppo (${wk.groupParticipantsDone}/${wk.groupParticipantsExpected} partecipanti)` : ""}` : "Nessuna scheda assegnata"} subTone="muted">
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
            <div className="h-full rounded-full bg-brand" style={{ width: `${pct(weekDone, weekAssign.length) ?? 0}%` }} />
          </div>
        </Stat>
        <Stat href="/trainer/analisi?periodo=4" label="Aderenza media (4 sett.)" value={adhCur === null ? "—" : `${adhCur}%`} sub={delta(adhCur, adhPrev, "% vs 4 sett. prec.") || "Dati insufficienti"} subTone={adhCur !== null && adhPrev !== null && adhCur < adhPrev ? "muted" : "up"} />
        <Stat href="/trainer/analisi?periodo=4" label="Allenamenti completati (7 gg)" value={String(done7)} sub={`${delta(done7, donePrev7)} vs 7 gg prec.`} subTone={done7 < donePrev7 ? "muted" : "up"} />
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.6fr_1fr_1fr]">
        <Panel
          title="Panoramica allenamento"
          action={
            <div className="flex rounded-lg border border-white/10 p-0.5 text-xs font-semibold">
              <Link href="/trainer" className={`rounded-md px-3 py-1 ${vista === "settimana" ? "bg-brand text-brand-dark" : "text-slate-400 hover:text-white"}`}>Settimana</Link>
              <Link href="/trainer?vista=mese" className={`rounded-md px-3 py-1 ${vista === "mese" ? "bg-brand text-brand-dark" : "text-slate-400 hover:text-white"}`}>Mese</Link>
            </div>
          }
        >
          <div className="mb-2 flex gap-4 text-[11px] text-slate-400">
            <span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-sm bg-sky-400/70" /> Schede assegnate</span>
            <span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-brand" /> Completate</span>
          </div>
          <svg viewBox={`0 0 ${chartW} ${chartH + 24}`} className="w-full">
            {[0, 0.5, 1].map((g) => (
              <line key={g} x1="0" x2={chartW} y1={chartH - g * (chartH - 14)} y2={chartH - g * (chartH - 14)} stroke="rgba(255,255,255,.06)" />
            ))}
            {bars.map((b, i) => {
              const h = (b.total / maxBar) * (chartH - 14);
              return <rect key={i} x={i * step + step * 0.25} y={chartH - h} width={step * 0.5} height={h} rx="4" fill="rgba(56,189,248,.55)" />;
            })}
            <polyline
              fill="none"
              stroke="#B7F600"
              strokeWidth="2.5"
              points={bars.map((b, i) => `${i * step + step / 2},${chartH - (b.done / maxBar) * (chartH - 14)}`).join(" ")}
            />
            {bars.map((b, i) => (
              <g key={i}>
                <circle cx={i * step + step / 2} cy={chartH - (b.done / maxBar) * (chartH - 14)} r="3.5" fill="#B7F600" />
                <text x={i * step + step / 2} y={chartH + 16} textAnchor="middle" fontSize="11" className="fill-slate-400">{b.label}</text>
              </g>
            ))}
          </svg>
          <div className="mt-2 grid grid-cols-3 gap-2 border-t border-white/10 pt-3 text-center">
            <div><p className="text-lg font-black text-white">{bars.reduce((s, b) => s + b.total, 0)}</p><p className="text-[11px] text-slate-400">Assegnate</p></div>
            <div><p className="text-lg font-black text-brand">{bars.reduce((s, b) => s + b.done, 0)}</p><p className="text-[11px] text-slate-400">Completate</p></div>
            <div><p className="text-lg font-black text-white">{pct(bars.reduce((s, b) => s + b.done, 0), bars.reduce((s, b) => s + b.total, 0)) ?? "—"}{bars.some((b) => b.total) ? "%" : ""}</p><p className="text-[11px] text-slate-400">Completamento</p></div>
          </div>
          {ov.groupTotal > 0 && (
            <p className="mt-2 text-center text-[11px] text-slate-400">
              Gruppo: {ov.groupDone}/{ov.groupTotal} sedute completate · {ov.groupParticipantsDone}/{ov.groupParticipantsExpected} partecipanti hanno completato
            </p>
          )}
        </Panel>

        <Panel title="Distribuzione del lavoro" action={<span className="text-[11px] text-slate-500">ultime 4 settimane</span>}>
          {distTotal === 0 ? (
            <p className="py-10 text-center text-sm text-slate-500">Nessuna scheda o sessione nelle ultime 4 settimane.</p>
          ) : (
            <div className="flex flex-wrap items-center gap-4">
              <Donut parts={distKeys.map((k) => ({ color: DOMAINS[k].hex, value: dist.get(k) || 0 }))} centerTop={String(distTotal)} centerBottom="attività" />
              <ul className="min-w-[8rem] flex-1 space-y-1.5 text-xs">
                {distKeys.map((k) => (
                  <li key={k} className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-slate-300"><i className="h-2 w-2 rounded-full" style={{ background: DOMAINS[k].hex }} />{DOMAINS[k].label}</span>
                    <span className="font-bold text-white">{Math.round(((dist.get(k) || 0) / distTotal) * 100)}%</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Panel>

        <Panel title="Trend aderenza" action={<span className="text-[11px] text-slate-500">ultime 4 settimane</span>}>
          <svg viewBox="0 0 300 100" className="w-full">
            {[0, 50, 100].map((g) => (
              <line key={g} x1="10" x2="290" y1={70 - (g / 100) * 60} y2={70 - (g / 100) * 60} stroke="rgba(255,255,255,.06)" />
            ))}
            {trendPts && <polyline fill="none" stroke="#B7F600" strokeWidth="2.5" points={trendPts} />}
            {trend.map((t, i) => (
              <g key={i}>
                {t.value !== null && <circle cx={20 + i * 90} cy={70 - (t.value / 100) * 60} r="4" fill="#B7F600" />}
                {t.value !== null && <text x={20 + i * 90} y={70 - (t.value / 100) * 60 - 9} textAnchor="middle" fontSize="11" fontWeight="700" className="fill-white">{t.value}%</text>}
                <text x={20 + i * 90} y="92" textAnchor="middle" fontSize="10" className="fill-slate-400">{t.label}</text>
              </g>
            ))}
          </svg>
          {trend.every((t) => t.value === null) && <p className="text-center text-xs text-slate-500">Nessun dato di completamento ancora disponibile.</p>}
        </Panel>
      </div>

      <Panel
        title="Programmazione settimanale"
        action={
          <div className="flex gap-2 text-xs font-semibold">
            <Link href="/trainer/programmazione" className="rounded-lg border border-white/10 px-3 py-1.5 text-slate-300 hover:bg-white/5">+ Aggiungi</Link>
            <Link href="/trainer/calendario" className="rounded-lg border border-white/10 px-3 py-1.5 text-slate-300 hover:bg-white/5">Vista atleti</Link>
          </div>
        }
      >
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7">
          {weekIso.map((d, i) => {
            const isToday = d === todayIso;
            const ss = sessionsOfDay(d);
            const aa = units.filter((u) => u.kind === "individual" && u.date === d);
            const gg = groupSessionsOfDay(d);
            return (
              <div key={d} className={`min-h-[7.5rem] rounded-xl border p-2 ${isToday ? "border-brand shadow-[0_0_16px_rgba(183,246,0,.2)]" : "border-white/10"}`}>
                <p className={`mb-2 text-[11px] font-bold ${isToday ? "text-brand" : "text-slate-400"}`}>{DOW[i]} {d.slice(8)}</p>
                <div className="space-y-1.5">
                  {ss.map((s) => (
                    <Link key={s.id} href="/trainer/programmazione" className={`block rounded-lg border px-2 py-1.5 text-[11px] leading-tight ${DOMAINS[domainOfSession(s.domain)].dark}`}>
                      <span className="block font-bold">{domainLabelOfSession(s.domain)}</span>
                      <span className="block truncate opacity-80">{s.title}</span>
                    </Link>
                  ))}
                  {aa.length > 0 && (
                    <Link href="/trainer/calendario" className="block rounded-lg bg-white/5 px-2 py-1 text-[11px] text-slate-300">
                      {aa.filter((a) => a.completed).length}/{aa.length} schede cliente
                    </Link>
                  )}
                  {gg.map(([gid, g]) => (
                    <Link key={gid} href={`/trainer/programmazione?ctx=gruppo&id=${g.groupId}`} className="block rounded-lg bg-white/5 px-2 py-1 text-[11px] text-slate-300">
                      Gruppo {groupName.get(g.groupId) || ""}: {g.done}/{g.total}
                    </Link>
                  ))}
                  {ss.length === 0 && aa.length === 0 && gg.length === 0 && <p className="text-[11px] text-slate-600">Riposo</p>}
                </div>
              </div>
            );
          })}
        </div>
      </Panel>

      <div className="grid gap-5 xl:grid-cols-[1.4fr_1fr]">
        <Panel title="Attività di oggi" action={<Link href="/trainer/giornata" className="text-xs font-semibold text-brand hover:underline">Vedi giornata →</Link>}>
          {todayAssign.length === 0 && todayGroups.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">Nessuna scheda cliente prevista per oggi.</p>
          ) : (
            <ul className="divide-y divide-white/5">
              {todayGroups.map(([gid, g]) => {
                const name = `Gruppo ${groupName.get(g.groupId) || ""}`.trim();
                const dk = DOMAINS[domainFromActivity(g.title)];
                return (
                  <li key={gid} className="flex items-center gap-3 py-2.5">
                    <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-xs font-bold text-white">{name.split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase()}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-white">{name}</span>
                      <span className="block truncate text-xs text-slate-400">{g.title || "Allenamento"} · {g.done}/{g.total} completati</span>
                    </span>
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${dk.chipDark}`}>{dk.label}</span>
                    <span className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-black ${g.total > 0 && g.done === g.total ? "bg-brand text-brand-dark" : "border border-white/20 text-transparent"}`}>✓</span>
                  </li>
                );
              })}
              {todayAssign.slice(0, Math.max(0, 8 - todayGroups.length)).map((a) => {
                const name = clientName.get(a.clientId) || "Cliente";
                const dk = DOMAINS[domainFromActivity(a.activityType)];
                return (
                  <li key={a.key} className="flex items-center gap-3 py-2.5">
                    <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-xs font-bold text-white">{name.split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase()}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-white">{name}</span>
                      <span className="block truncate text-xs text-slate-400">{a.title || "Allenamento"}</span>
                    </span>
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${dk.chipDark}`}>{dk.label}</span>
                    <span className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-black ${a.completed ? "bg-brand text-brand-dark" : "border border-white/20 text-transparent"}`}>✓</span>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>

        <Panel title="Ciclo attivo" action={<Link href="/trainer/programmazione" className="text-xs font-semibold text-brand hover:underline">Apri →</Link>}>
          {cycleNow ? (
            <div className="space-y-3">
              <div>
                <p className="text-base font-extrabold text-white">{cycleNow.name}</p>
                {cycleNow.subtitle && <p className="text-xs text-slate-400">{cycleNow.subtitle}</p>}
              </div>
              <div>
                <div className="mb-1 flex justify-between text-xs text-slate-400"><span>Settimana {cycleWeek} di {cycleNow.week_count}</span><span>{Math.round((((cycleWeek || 1) - 1) / cycleNow.week_count) * 100)}% trascorso</span></div>
                <div className="h-1.5 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-brand" style={{ width: `${(((cycleWeek || 1) - 1) / cycleNow.week_count) * 100}%` }} /></div>
              </div>
              {Array.isArray(cycleNow.goals) && cycleNow.goals.length > 0 && (
                <ul className="space-y-1 text-xs text-slate-300">
                  {(cycleNow.goals as unknown[]).slice(0, 4).map((g, i) => (
                    <li key={i} className="flex gap-2"><span className="text-brand">▸</span>{typeof g === "string" ? g : String((g as { text?: string; label?: string })?.text || (g as { label?: string })?.label || "")}</li>
                  ))}
                </ul>
              )}
            </div>
          ) : (
            <p className="py-6 text-center text-sm text-slate-500">Nessun ciclo in corso. Creane uno dalla Programmazione.</p>
          )}
          <div className="mt-4 grid grid-cols-2 gap-2 border-t border-white/10 pt-3 text-xs">
            <Link href="/trainer/chat" className="rounded-lg bg-white/5 px-3 py-2 text-center font-semibold text-slate-200 hover:bg-white/10">Messaggi{unread ? ` (${unread})` : ""}</Link>
            <Link href="/trainer/clienti" className="rounded-lg bg-white/5 px-3 py-2 text-center font-semibold text-slate-200 hover:bg-white/10">Tutti i clienti</Link>
          </div>
        </Panel>
      </div>
    </div>
  );
}
