import Link from "next/link";
import { ATHLETE_VISIBILITY, athleteStats, buildAthleteReminders, weekPlan, type AthleteVisibility } from "@/lib/athleteHub";
import type { AthleteHubData } from "@/lib/athleteData";
import { localDay } from "@/lib/agenda";

const DAY = ["Lun", "Mar", "Mer", "Gio", "Ven", "Sab", "Dom"];
const dateIt = (d: string) => d.split("-").reverse().slice(0, 2).join("/");
const timeIt = (iso: string) => new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));
const KIND: Record<string, string> = { lesson: "Lezione", assessment: "Valutazione", call: "Chiamata", group: "Gruppo", other: "Altro" };

// Server component: promemoria, settimana, numeri essenziali, appuntamenti e (se autorizzato) lezioni residue. SOLA LETTURA.
export default function AthletePanel({ data, today, visibility = ATHLETE_VISIBILITY }: { data: AthleteHubData; today: string; visibility?: AthleteVisibility }) {
  const { records } = data.hub;
  const pkg = data.packages.items[0] ?? null;
  const reminders = buildAthleteReminders({
    today, records, appointments: data.appointments,
    package: pkg ? { remaining: pkg.remaining, daysToExpiry: pkg.daysToExpiry } : null,
    retestsDue: data.assessments.available ? data.retestsDue : 0,
    expiryDate: data.client.expiryDate, visibility,
  });
  const week = weekPlan(records, today);
  const stats = athleteStats(records, today);
  const upcoming = data.appointments.filter((a) => a.status === "scheduled").slice(0, 3);

  const adh = typeof stats.pct === "number" ? Math.max(0, Math.min(100, Math.round(stats.pct))) : null;
  const R = 34;
  const C = 2 * Math.PI * R;

  return (
    <div className="space-y-4" data-testid="athlete-panel">
      {reminders.length > 0 && (
        <section aria-label="Promemoria" data-testid="athlete-reminders" className="space-y-2">
          {reminders.map((r) => (
            <Link
              key={r.id}
              href={r.href}
              className="flex min-h-[48px] items-center rounded-2xl border p-3.5 text-sm font-semibold"
              style={r.tone === "warn" ? { background: "rgba(251,191,36,.14)", borderColor: "rgba(217,119,6,.35)" } : { background: "var(--a-s1)", borderColor: "var(--a-line)" }}
            >
              {r.text}
            </Link>
          ))}
        </section>
      )}

      {/* Progressi: aderenza + numeri essenziali */}
      <section aria-label="Numeri" className="card !p-4" data-testid="athlete-stats">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-extrabold">I tuoi progressi</h2>
          <Link href="/cliente/progressi" className="text-xs font-bold underline" style={{ color: "var(--a-accent)" }}>Dettagli</Link>
        </div>
        <div className="flex items-center gap-4">
          <div className="relative h-[5.5rem] w-[5.5rem] shrink-0">
            <svg viewBox="0 0 80 80" className="h-full w-full -rotate-90" aria-hidden="true">
              <circle cx="40" cy="40" r={R} fill="none" stroke="var(--a-s3)" strokeWidth="9" />
              {adh !== null && <circle cx="40" cy="40" r={R} fill="none" stroke="var(--a-lime)" strokeWidth="9" strokeLinecap="round" strokeDasharray={`${(adh / 100) * C} ${C}`} style={{ filter: "drop-shadow(0 0 0 rgba(0,0,0,.2))" }} />}
            </svg>
            <span className="absolute inset-0 flex items-center justify-center text-xl font-black">{adh !== null ? `${adh}%` : "—"}</span>
          </div>
          <div className="grid flex-1 grid-cols-2 gap-2 text-center">
            <div className="rounded-2xl p-2.5" style={{ background: "var(--a-s2)" }}><div className="text-xl font-black">{stats.planned ? `${stats.done}/${stats.planned}` : "—"}</div><div className="text-[11px]" style={{ color: "var(--a-muted)" }}>ultime 4 settimane</div></div>
            <div className="rounded-2xl p-2.5" style={{ background: "var(--a-s2)" }}><div className="text-xl font-black">{stats.totalCompleted}</div><div className="text-[11px]" style={{ color: "var(--a-muted)" }}>sedute completate</div></div>
            <Link href="/cliente/storico" className="col-span-2 rounded-2xl p-2.5" style={{ background: "var(--a-s2)" }}><div className="text-base font-black">{stats.lastCompletedOn ? dateIt(stats.lastCompletedOn) : "—"}</div><div className="text-[11px]" style={{ color: "var(--a-muted)" }}>ultima seduta · vedi storico</div></Link>
          </div>
        </div>
      </section>

      {/* Programma della settimana */}
      <section aria-label="Settimana" className="card !p-4" data-testid="athlete-week">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-sm font-extrabold">Programma della settimana</h2>
          <Link href="/cliente/calendario" className="text-xs font-bold underline" style={{ color: "var(--a-accent)" }}>Calendario</Link>
        </div>
        <ul className="divide-y" style={{ borderColor: "var(--a-line)" }}>
          {week.map((d, i) => {
            const s = d.sessions[0];
            return (
              <li key={d.day} style={{ borderColor: "var(--a-line)" }}>
                <Link href={`/cliente/allenamento/${d.day}`} className="flex min-h-[48px] items-center gap-3 py-2" title={s?.title}>
                  <span className="flex h-10 w-10 shrink-0 flex-col items-center justify-center rounded-xl text-[10px] font-bold leading-tight" style={d.isToday ? { background: "var(--a-lime)", color: "#0B0D10" } : { background: "var(--a-s2)", color: "var(--a-muted)" }}>
                    {DAY[i]}<span className="text-sm font-black">{Number(d.day.slice(8))}</span>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold" style={!s ? { color: "var(--a-muted)", fontWeight: 500 } : undefined}>{s ? s.title : "Riposo"}</span>
                  </span>
                  {s && (
                    <span className="a-chip shrink-0" style={s.completed ? { background: "var(--a-lime)", color: "#0B0D10" } : s.past ? { background: "rgba(239,68,68,.14)", color: "#dc2626" } : { background: "var(--a-s2)", color: "var(--a-ink)" }} aria-hidden="true">
                      {s.completed ? "Fatto" : s.past ? "Mancato" : "Previsto"}
                    </span>
                  )}
                  {s && <span className="sr-only">{s.title} {s.completed ? "completata" : "da fare"}</span>}
                </Link>
              </li>
            );
          })}
        </ul>
      </section>

      {visibility.appointments && data.appointmentsAvailable && upcoming.length > 0 && (
        <section className="card !p-4" data-testid="athlete-appointments">
          <h2 className="mb-1 text-sm font-extrabold">Prossimi appuntamenti</h2>
          <ul className="divide-y text-sm" style={{ borderColor: "var(--a-line)" }}>
            {upcoming.map((a) => <li key={a.id} className="py-2 font-semibold" style={{ borderColor: "var(--a-line)" }}>{dateIt(localDay(a.starts_at) ?? "")} · {timeIt(a.starts_at)} · {KIND[a.kind]}{a.title ? ` · ${a.title}` : ""}</li>)}
          </ul>
        </section>
      )}

      {visibility.packages && pkg && (
        <section className="card !p-4" data-testid="athlete-package">
          <h2 className="mb-1 text-sm font-extrabold">Le tue lezioni</h2>
          <p className="text-sm">{pkg.name}: {pkg.remaining == null ? "totale non definito" : `${pkg.remaining} lezioni residue su ${pkg.total}`}{pkg.expiresAt ? ` · scadenza ${pkg.expiresAt.split("-").reverse().join("/")}` : ""}</p>
        </section>
      )}

      <nav aria-label="Scorciatoie" className="grid grid-cols-2 gap-2 text-sm font-bold">
        <Link href="/cliente/storico" className="card flex min-h-[52px] items-center justify-center !p-3 text-center">Storico e grafici</Link>
        <Link href="/cliente/massimali" className="card flex min-h-[52px] items-center justify-center !p-3 text-center">Massimali</Link>
        {visibility.assessments && <Link href="/cliente/valutazioni" className="card flex min-h-[52px] items-center justify-center !p-3 text-center">Test e valutazioni</Link>}
        <Link href="/cliente/chat" className="card flex min-h-[52px] items-center justify-center !p-3 text-center">Scrivi al trainer</Link>
      </nav>
    </div>
  );
}
