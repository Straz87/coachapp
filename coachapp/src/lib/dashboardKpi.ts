// Calcolo dei KPI della Dashboard Coach. Funzioni pure (nessun accesso al DB): testabili in tests/dashboard-kpi.test.cjs.
//
// Regole:
// - Tutte le date sono nel fuso Europe/Rome (giorno, settimana lun-dom, mese).
// - Unita' di lavoro ("unit") = un allenamento di UN atleta: scheda individuale (workout_assignments)
//   oppure partecipazione a una seduta condivisa (group_workouts + group_workout_scores).
// - Precedenza dell'app: se un atleta ha una scheda individuale nello stesso giorno, la seduta di gruppo
//   di quel giorno NON e' una sua unita' (come in AllenamentoGiorno): niente doppio conteggio.
// - Una seduta condivisa conta 1 come "seduta" nelle Sessioni settimana; i partecipanti contano per
//   aderenza e completamenti.

export const TZ = "Europe/Rome";
export const ACTIVE_STATUSES = ["attivo", "in_scadenza"];

const DAY = 86400000;
const dateFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
const hourFmt = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", hour12: false });

// Istante (Date o stringa ISO) -> "YYYY-MM-DD" nel fuso di Roma. Stringhe senza orario (solo data) restano invariate.
export function romeDate(v: Date | string | null | undefined): string | null {
  if (!v) return null;
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  const d = typeof v === "string" ? new Date(v) : v;
  if (Number.isNaN(d.getTime())) return null;
  return dateFmt.format(d);
}
export function romeHour(d: Date): number {
  return Number(hourFmt.format(d)) % 24;
}
export function romeMonth(v: Date | string | null | undefined): string | null {
  const d = romeDate(v);
  return d ? d.slice(0, 7) : null;
}
export function addDaysIso(isoDate: string, n: number): string {
  const t = Date.parse(`${isoDate}T00:00:00Z`) + n * DAY;
  return new Date(t).toISOString().slice(0, 10);
}
export function mondayIso(isoDate: string): string {
  const wd = (new Date(`${isoDate}T00:00:00Z`).getUTCDay() + 6) % 7;
  return addDaysIso(isoDate, -wd);
}

// ---------- Tipi di input ----------
export type ClientRow = { id: string; status: string; created_at: string };
export type AssignmentRow = {
  id: string; client_id: string; date: string; title?: string | null; activity_type?: string | null;
  completed: boolean | null; completed_at?: string | null;
};
export type GroupWorkoutRow = { id: string; group_id: string; date: string; title?: string | null };
export type GroupMemberRow = { group_id: string; client_id: string; joined_at?: string | null };
export type GroupScoreRow = { group_workout_id: string; client_id: string; completed: boolean | null; completed_at?: string | null };

export type Unit = {
  key: string;
  kind: "individual" | "group";
  clientId: string;
  date: string; // data programmata (Roma)
  completed: boolean;
  completedOn: string | null; // data effettiva di completamento (Roma): completed_at, altrimenti data programmata
  legacyDate: boolean; // true se completato ma senza completed_at (si usa la data programmata)
  groupWorkoutId?: string;
  title?: string | null;
  activityType?: string | null;
};

const isActive = (status: string) => ACTIVE_STATUSES.includes(status);

// ---------- Clienti ----------
export function clientKpi(clients: ClientRow[], now: Date) {
  const month = romeMonth(now);
  const active = clients.filter((c) => isActive(c.status));
  const newActive = active.filter((c) => romeMonth(c.created_at) === month);
  return { active: active.length, newThisMonth: newActive.length, total: clients.length };
}

// ---------- Costruzione delle unita' ----------
export function buildUnits(input: {
  assignments: AssignmentRow[];
  groupWorkouts: GroupWorkoutRow[];
  members: GroupMemberRow[];
  scores: GroupScoreRow[];
  clients: ClientRow[];
}): Unit[] {
  const units: Unit[] = [];
  const seen = new Set<string>();
  const statusOf = new Map(input.clients.map((c) => [c.id, c.status]));
  const indivByClientDate = new Set<string>();

  for (const a of input.assignments) {
    if (seen.has(`i:${a.id}`)) continue;
    seen.add(`i:${a.id}`);
    const date = romeDate(a.date);
    if (!date) continue;
    const completed = !!a.completed;
    const at = romeDate(a.completed_at);
    indivByClientDate.add(`${a.client_id}|${date}`);
    units.push({
      key: `i:${a.id}`, kind: "individual", clientId: a.client_id, date, completed,
      completedOn: completed ? at || date : null, legacyDate: completed && !at,
      title: a.title, activityType: a.activity_type,
    });
  }

  const scoreBy = new Map<string, GroupScoreRow>();
  for (const s of input.scores) scoreBy.set(`${s.group_workout_id}|${s.client_id}`, s);
  const membersBy = new Map<string, GroupMemberRow[]>();
  for (const m of input.members) {
    const arr = membersBy.get(m.group_id) || [];
    arr.push(m);
    membersBy.set(m.group_id, arr);
  }

  for (const gw of input.groupWorkouts) {
    const date = romeDate(gw.date);
    if (!date) continue;
    const participants = new Set<string>();
    for (const m of membersBy.get(gw.group_id) || []) {
      const joined = romeDate(m.joined_at);
      const st = statusOf.get(m.client_id);
      if (st !== undefined && !isActive(st)) continue; // sospesi/scaduti non sono attesi
      if (joined && joined > date) continue; // iscritto dopo la seduta
      participants.add(m.client_id);
    }
    // chi ha completato conta sempre (anche se non piu' attivo/membro)
    for (const s of input.scores) if (s.group_workout_id === gw.id && s.completed) participants.add(s.client_id);

    for (const clientId of participants) {
      if (indivByClientDate.has(`${clientId}|${date}`)) continue; // precedenza individuale
      const key = `g:${gw.id}|${clientId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const sc = scoreBy.get(`${gw.id}|${clientId}`);
      const completed = !!sc?.completed;
      const at = romeDate(sc?.completed_at);
      units.push({
        key, kind: "group", clientId, date, completed,
        completedOn: completed ? at || date : null, legacyDate: completed && !at,
        groupWorkoutId: gw.id, title: gw.title, activityType: gw.title,
      });
    }
  }
  return units;
}

// ---------- Percentuali e variazioni ----------
export function pct(done: number, total: number): number | null {
  return total > 0 ? Math.round((done / total) * 100) : null;
}
export function delta(cur: number | null, prev: number | null, unit = ""): string | null {
  if (cur === null || prev === null) return null;
  const d = cur - prev;
  return `${d >= 0 ? "+" : ""}${d}${unit}`;
}

// ---------- Sessioni della settimana ----------
// Individuali: 1 per scheda. Gruppo: 1 per seduta condivisa (non per partecipante).
// Una seduta di gruppo e' "completata" SOLO se TUTTI i partecipanti attesi hanno completato (e ce n'e' almeno uno).
// Se completano solo alcuni, la seduta non e' completata: si espone il rapporto partecipanti (es. 3/5).
// Le unita' di gruppo sono gia' i partecipanti attesi (stato cliente, iscrizione, precedenza individuale).
export function groupSessionStats(units: Unit[], from: string, to: string) {
  const m = new Map<string, { expected: number; done: number }>();
  for (const u of units) {
    if (u.kind !== "group" || u.date < from || u.date > to) continue;
    const s = m.get(u.groupWorkoutId!) || { expected: 0, done: 0 };
    s.expected += 1;
    if (u.completed) s.done += 1;
    m.set(u.groupWorkoutId!, s);
  }
  return m;
}
export const groupSessionDone = (s: { expected: number; done: number }) => s.expected > 0 && s.done === s.expected;

export function weekSessions(units: Unit[], weekFrom: string, weekTo: string) {
  const ind = units.filter((u) => u.kind === "individual" && u.date >= weekFrom && u.date <= weekTo);
  const groups = groupSessionStats(units, weekFrom, weekTo);
  const indDone = ind.filter((u) => u.completed).length;
  const gs = [...groups.values()];
  const grpDone = gs.filter(groupSessionDone).length;
  return {
    individualTotal: ind.length, individualDone: indDone,
    groupTotal: groups.size, groupDone: grpDone, // sedute programmate / sedute completate (tutti i partecipanti)
    groupParticipantsExpected: gs.reduce((s, x) => s + x.expected, 0),
    groupParticipantsDone: gs.reduce((s, x) => s + x.done, 0),
    total: ind.length + groups.size, done: indDone + grpDone,
  };
}

// ---------- Aderenza (completati / attesi, data programmata <= oggi) ----------
export function adherenceRange(units: Unit[], from: string, to: string) {
  const rows = units.filter((u) => u.date >= from && u.date <= to);
  const done = rows.filter((u) => u.completed).length;
  return { done, total: rows.length, pct: pct(done, rows.length) };
}

// ---------- Allenamenti completati: data effettiva di completamento ----------
export function completedBetween(units: Unit[], from: string, to: string): number {
  return units.filter((u) => u.completed && u.completedOn !== null && u.completedOn >= from && u.completedOn <= to).length;
}

// ---------- Sedute (1 per scheda individuale, 1 per seduta condivisa) per grafici e distribuzione ----------
export type SessionItem = { key: string; kind: "individual" | "group"; date: string; done: boolean; title?: string | null; activityType?: string | null };
export function sessionItems(units: Unit[], from: string, to: string): SessionItem[] {
  const out = new Map<string, SessionItem>();
  const stats = groupSessionStats(units, from, to);
  for (const u of units) {
    if (u.date < from || u.date > to) continue;
    const key = u.kind === "group" ? `g:${u.groupWorkoutId}` : u.key;
    if (out.has(key)) continue;
    const done = u.kind === "group" ? groupSessionDone(stats.get(u.groupWorkoutId!)!) : u.completed;
    out.set(key, { key, kind: u.kind, date: u.date, done, title: u.title, activityType: u.activityType });
  }
  return [...out.values()];
}
