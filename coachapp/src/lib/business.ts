// Gestione commerciale: pacchetti/lezioni, pagamenti, scadenze, rinnovi, report.
// Modulo PURO (nessun accesso a database): riceve righe gia' lette, restituisce numeri verificabili.
//
// Principi:
//  - Un pagamento "manual" e' una REGISTRAZIONE del trainer (dichiarato, non verificato da un processore).
//    Un pagamento "stripe" con stato "received" e' un INCASSO confermato dal processore.
//    I due totali restano SEPARATI in tutti i report: non vengono mai sommati in silenzio.
//  - I dati mancanti (importo nullo, data assente, servizio non indicato) non vengono inventati:
//    finiscono in `missing` / "non assegnato" e sono visibili.
//  - Le date sono stringhe YYYY-MM-DD; l'aritmetica e' in UTC puro (nessun errore da fuso orario).

export type PaymentSource = "manual" | "stripe";
export type PaymentStatus = "pending" | "received" | "overdue" | "refunded" | "cancelled";
export type PaymentMethod = "cash" | "bank_transfer" | "card_pos" | "stripe" | "other";

export interface ServicePackage {
  id: string;
  client_id: string;
  name: string;
  service_type?: string | null; // es. "Personal Training", "Gruppo", "Online"
  lessons_total: number | null;
  price?: number | null;
  purchased_at: string | null; // YYYY-MM-DD
  expires_at: string | null; // YYYY-MM-DD
  status?: "active" | "cancelled" | null;
  renewed_from_id?: string | null;
}

export interface LessonEntry {
  id: string;
  package_id: string;
  // consumed: lezione erogata; adjustment: correzione manuale (delta, puo' essere negativo = restituita)
  kind: "consumed" | "adjustment";
  delta?: number | null; // solo per adjustment: +n lezioni disponibili, -n lezioni in meno
  used_at?: string | null;
  appointment_id?: string | null;
}

export interface Payment {
  id: string;
  client_id: string;
  package_id?: string | null;
  amount: number | null;
  currency?: string | null;
  paid_at?: string | null; // data incasso/registrazione
  due_date?: string | null; // scadenza se atteso
  method?: PaymentMethod | null;
  status: PaymentStatus;
  source: PaymentSource;
}

export type PackageState = "active" | "exhausted" | "expired" | "cancelled" | "incomplete";

export interface PackageBalance {
  packageId: string;
  total: number | null;
  consumed: number;
  adjustments: number;
  remaining: number | null; // null se il totale non e' noto
  state: PackageState;
  daysToExpiry: number | null; // negativo = scaduto da n giorni
  issues: string[];
}

const DAY = 86400000;

export function parseDay(s: string | null | undefined): number | null {
  if (!s || !/^\d{4}-\d{2}-\d{2}/.test(s)) return null;
  const [y, m, d] = s.slice(0, 10).split("-").map(Number);
  const t = Date.UTC(y, m - 1, d);
  return Number.isNaN(t) ? null : t;
}

export function daysBetween(fromDay: string, toDay: string): number | null {
  const a = parseDay(fromDay);
  const b = parseDay(toDay);
  if (a == null || b == null) return null;
  return Math.round((b - a) / DAY);
}

export function addDays(day: string, n: number): string | null {
  const t = parseDay(day);
  if (t == null) return null;
  return new Date(t + n * DAY).toISOString().slice(0, 10);
}

export function packageBalance(pkg: ServicePackage, entries: LessonEntry[], today: string): PackageBalance {
  const mine = entries.filter((e) => e.package_id === pkg.id);
  // Un appuntamento conta UNA sola volta anche se registrato due volte.
  const seenAppt = new Set<string>();
  let consumed = 0;
  let adjustments = 0;
  for (const e of mine) {
    if (e.kind === "consumed") {
      if (e.appointment_id) {
        if (seenAppt.has(e.appointment_id)) continue;
        seenAppt.add(e.appointment_id);
      }
      consumed += 1;
    } else if (e.kind === "adjustment" && Number.isFinite(e.delta as number)) {
      adjustments += e.delta as number;
    }
  }
  const issues: string[] = [];
  const total = Number.isFinite(pkg.lessons_total as number) && (pkg.lessons_total as number) >= 0 ? (pkg.lessons_total as number) : null;
  if (total == null) issues.push("lezioni totali non indicate");
  const remaining = total == null ? null : total + adjustments - consumed;
  if (remaining != null && remaining < 0) issues.push("lezioni consumate oltre il totale");

  const expTs = parseDay(pkg.expires_at);
  const daysToExpiry = expTs == null ? null : daysBetween(today, pkg.expires_at as string);
  if (expTs == null) issues.push("scadenza non indicata");

  let state: PackageState;
  if (pkg.status === "cancelled") state = "cancelled";
  else if (total == null) state = "incomplete";
  else if (daysToExpiry != null && daysToExpiry < 0) state = "expired";
  else if (remaining != null && remaining <= 0) state = "exhausted";
  else state = "active";

  return { packageId: pkg.id, total, consumed, adjustments, remaining, state, daysToExpiry, issues };
}

export interface ExpiryAlert {
  packageId: string;
  clientId: string;
  kind: "expiring_soon" | "low_lessons" | "expired_with_lessons";
  daysToExpiry: number | null;
  remaining: number | null;
}

export function packageAlerts(
  pkgs: ServicePackage[],
  entries: LessonEntry[],
  today: string,
  opts: { withinDays?: number; lowLessons?: number } = {}
): ExpiryAlert[] {
  const within = opts.withinDays ?? 14;
  const low = opts.lowLessons ?? 2;
  const out: ExpiryAlert[] = [];
  for (const p of pkgs) {
    const b = packageBalance(p, entries, today);
    if (b.state === "cancelled" || b.state === "incomplete") continue;
    if (b.state === "expired") {
      if ((b.remaining ?? 0) > 0) out.push({ packageId: p.id, clientId: p.client_id, kind: "expired_with_lessons", daysToExpiry: b.daysToExpiry, remaining: b.remaining });
      continue;
    }
    if (b.state === "active") {
      if (b.daysToExpiry != null && b.daysToExpiry <= within) out.push({ packageId: p.id, clientId: p.client_id, kind: "expiring_soon", daysToExpiry: b.daysToExpiry, remaining: b.remaining });
      else if (b.remaining != null && b.remaining <= low) out.push({ packageId: p.id, clientId: p.client_id, kind: "low_lessons", daysToExpiry: b.daysToExpiry, remaining: b.remaining });
    }
  }
  return out;
}

export interface RenewalCandidate {
  clientId: string;
  reason: "no_package" | "exhausted" | "expired";
  lastPackageId: string | null;
}

// Clienti che oggi non hanno alcun pacchetto utilizzabile: da contattare per il rinnovo.
export function renewalCandidates(
  clientIds: string[],
  pkgs: ServicePackage[],
  entries: LessonEntry[],
  today: string
): RenewalCandidate[] {
  const out: RenewalCandidate[] = [];
  for (const cid of clientIds) {
    const mine = pkgs.filter((p) => p.client_id === cid && p.status !== "cancelled");
    if (mine.length === 0) {
      out.push({ clientId: cid, reason: "no_package", lastPackageId: null });
      continue;
    }
    const bal = mine.map((p) => ({ p, b: packageBalance(p, entries, today) }));
    if (bal.some((x) => x.b.state === "active" || x.b.state === "incomplete")) continue;
    // l'ultimo acquistato (data piu' recente; senza data: ultimo dell'elenco)
    const last = [...bal].sort((a, b) => (parseDay(a.p.purchased_at) ?? 0) - (parseDay(b.p.purchased_at) ?? 0)).pop()!;
    out.push({ clientId: cid, reason: last.b.state === "expired" ? "expired" : "exhausted", lastPackageId: last.p.id });
  }
  return out;
}

// ---------- Pagamenti e report ----------

export interface Totals {
  count: number;
  amount: number;
}
const zero = (): Totals => ({ count: 0, amount: 0 });

export interface RevenueReport {
  period: { from: string | null; to: string | null };
  // Incassi confermati dal processore (Stripe, stato received)
  collectedOnline: Totals;
  // Pagamenti registrati a mano dal trainer (stato received): dichiarati, non verificati
  registeredManual: Totals;
  // Rimborsi (entrambe le fonti) sottratti SOLO nel netto per fonte
  refunded: Totals;
  pending: Totals;
  overdue: Totals;
  byClient: { clientId: string; collectedOnline: number; registeredManual: number; refunded: number }[];
  byService: { service: string; collectedOnline: number; registeredManual: number }[];
  missing: { paymentId: string; problem: string }[];
}

function inPeriod(day: string | null | undefined, from: string | null, to: string | null): boolean {
  const t = parseDay(day);
  if (t == null) return false;
  const f = parseDay(from);
  const e = parseDay(to);
  if (f != null && t < f) return false;
  if (e != null && t > e) return false;
  return true;
}

export function revenueReport(
  payments: Payment[],
  pkgs: ServicePackage[],
  period: { from?: string | null; to?: string | null } = {}
): RevenueReport {
  const from = period.from ?? null;
  const to = period.to ?? null;
  const svcOf = new Map(pkgs.map((p) => [p.id, (p.service_type || "").trim() || p.name || "Non assegnato"]));
  const rep: RevenueReport = {
    period: { from, to },
    collectedOnline: zero(),
    registeredManual: zero(),
    refunded: zero(),
    pending: zero(),
    overdue: zero(),
    byClient: [],
    byService: [],
    missing: [],
  };
  const byClient = new Map<string, { clientId: string; collectedOnline: number; registeredManual: number; refunded: number }>();
  const bySvc = new Map<string, { service: string; collectedOnline: number; registeredManual: number }>();

  for (const p of payments) {
    if (p.status === "cancelled") continue;
    if (p.amount == null || !Number.isFinite(p.amount) || p.amount < 0) {
      rep.missing.push({ paymentId: p.id, problem: "importo mancante o non valido" });
      continue;
    }
    if (p.status === "received" || p.status === "refunded") {
      if (!p.paid_at) {
        rep.missing.push({ paymentId: p.id, problem: "data di pagamento mancante" });
        continue;
      }
      if (!inPeriod(p.paid_at, from, to)) continue;
    } else if (p.status === "pending" || p.status === "overdue") {
      const ref = p.due_date || p.paid_at || null;
      if ((from || to) && !inPeriod(ref, from, to)) continue;
    }
    const c = byClient.get(p.client_id) || { clientId: p.client_id, collectedOnline: 0, registeredManual: 0, refunded: 0 };
    const svc = (p.package_id && svcOf.get(p.package_id)) || "Non assegnato";
    const s = bySvc.get(svc) || { service: svc, collectedOnline: 0, registeredManual: 0 };

    if (p.status === "received") {
      if (p.source === "stripe") {
        rep.collectedOnline.count++;
        rep.collectedOnline.amount += p.amount;
        c.collectedOnline += p.amount;
        s.collectedOnline += p.amount;
      } else {
        rep.registeredManual.count++;
        rep.registeredManual.amount += p.amount;
        c.registeredManual += p.amount;
        s.registeredManual += p.amount;
      }
    } else if (p.status === "refunded") {
      rep.refunded.count++;
      rep.refunded.amount += p.amount;
      c.refunded += p.amount;
    } else if (p.status === "pending") {
      rep.pending.count++;
      rep.pending.amount += p.amount;
    } else if (p.status === "overdue") {
      rep.overdue.count++;
      rep.overdue.amount += p.amount;
    }
    byClient.set(p.client_id, c);
    bySvc.set(svc, s);
  }
  const r2 = (n: number) => Math.round(n * 100) / 100;
  for (const t of [rep.collectedOnline, rep.registeredManual, rep.refunded, rep.pending, rep.overdue]) t.amount = r2(t.amount);
  rep.byClient = [...byClient.values()]
    .map((x) => ({ ...x, collectedOnline: r2(x.collectedOnline), registeredManual: r2(x.registeredManual), refunded: r2(x.refunded) }))
    .sort((a, b) => b.collectedOnline + b.registeredManual - (a.collectedOnline + a.registeredManual));
  rep.byService = [...bySvc.values()]
    .map((x) => ({ ...x, collectedOnline: r2(x.collectedOnline), registeredManual: r2(x.registeredManual) }))
    .sort((a, b) => b.collectedOnline + b.registeredManual - (a.collectedOnline + a.registeredManual));
  return rep;
}

// Un pagamento "pending" con scadenza passata e' un insoluto (non modifica il DB: e' una lettura).
export function overduePayments(payments: Payment[], today: string): Payment[] {
  return payments.filter((p) => {
    if (p.status === "overdue") return true;
    if (p.status !== "pending") return false;
    const d = daysBetween(p.due_date || "", today);
    return d != null && d > 0;
  });
}

export interface LessonsReport {
  delivered: number; // lezioni erogate nel periodo
  remaining: number; // lezioni residue su pacchetti attivi
  remainingUnknown: number; // pacchetti attivi senza totale noto
  perPackage: PackageBalance[];
}

export function lessonsReport(
  pkgs: ServicePackage[],
  entries: LessonEntry[],
  today: string,
  period: { from?: string | null; to?: string | null } = {}
): LessonsReport {
  const seen = new Set<string>();
  let delivered = 0;
  for (const e of entries) {
    if (e.kind !== "consumed") continue;
    if (e.appointment_id) {
      if (seen.has(e.appointment_id)) continue;
      seen.add(e.appointment_id);
    }
    if (period.from || period.to) {
      if (!inPeriod(e.used_at ?? null, period.from ?? null, period.to ?? null)) continue;
    }
    delivered++;
  }
  const perPackage = pkgs.map((p) => packageBalance(p, entries, today));
  let remaining = 0;
  let remainingUnknown = 0;
  for (const b of perPackage) {
    if (b.state === "active") remaining += b.remaining ?? 0;
    else if (b.state === "incomplete") remainingUnknown++;
  }
  return { delivered, remaining, remainingUnknown, perPackage };
}

export interface ClientCommercialSummary {
  clientId: string;
  activePackages: number;
  lessonsRemaining: number;
  nextExpiry: string | null;
  collectedOnline: number;
  registeredManual: number;
  outstanding: number; // pending + overdue
  needsRenewal: boolean;
}

export function clientCommercialSummary(
  clientId: string,
  pkgs: ServicePackage[],
  entries: LessonEntry[],
  payments: Payment[],
  today: string
): ClientCommercialSummary {
  const mine = pkgs.filter((p) => p.client_id === clientId);
  const bal = mine.map((p) => ({ p, b: packageBalance(p, entries, today) }));
  const active = bal.filter((x) => x.b.state === "active");
  const expiries = active.map((x) => x.p.expires_at).filter(Boolean).sort() as string[];
  const rep = revenueReport(payments.filter((p) => p.client_id === clientId), mine);
  return {
    clientId,
    activePackages: active.length,
    lessonsRemaining: active.reduce((n, x) => n + (x.b.remaining ?? 0), 0),
    nextExpiry: expiries[0] ?? null,
    collectedOnline: rep.collectedOnline.amount,
    registeredManual: rep.registeredManual.amount,
    outstanding: Math.round((rep.pending.amount + rep.overdue.amount) * 100) / 100,
    needsRenewal: renewalCandidates([clientId], pkgs, entries, today).length > 0,
  };
}

// ---------- Stato del cliente ----------

export type ClientLifecycle = "attivo" | "sospeso" | "inattivo";

// "sospeso": scelta esplicita del trainer (campo status). "inattivo": derivato da dati reali
// (nessuna seduta recente e nessun pacchetto utilizzabile). Non scrive nulla.
export function clientLifecycle(input: {
  status?: string | null;
  lastActivityDay?: string | null;
  today: string;
  inactiveAfterDays?: number;
  hasUsablePackage?: boolean;
}): { state: ClientLifecycle; reason: string } {
  const s = (input.status || "").toLowerCase();
  if (s === "sospeso" || s === "suspended") return { state: "sospeso", reason: "sospeso dal trainer" };
  const lim = input.inactiveAfterDays ?? 30;
  const since = input.lastActivityDay ? daysBetween(input.lastActivityDay, input.today) : null;
  if (since == null) {
    return input.hasUsablePackage
      ? { state: "attivo", reason: "pacchetto attivo, nessuna attivita' registrata" }
      : { state: "inattivo", reason: "nessuna attivita' registrata e nessun pacchetto attivo" };
  }
  if (since > lim && !input.hasUsablePackage) return { state: "inattivo", reason: `nessuna attivita' da ${since} giorni e nessun pacchetto attivo` };
  return { state: "attivo", reason: since > lim ? "pacchetto attivo" : "attivita' recente" };
}
