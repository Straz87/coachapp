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

  return (
    <div className="space-y-4" data-testid="athlete-panel">
      {reminders.length > 0 && (
        <section aria-label="Promemoria" data-testid="athlete-reminders" className="space-y-2">
          {reminders.map((r) => (
            <Link key={r.id} href={r.href} className={`block rounded-2xl border p-3 text-sm min-h-[44px] ${r.tone === "warn" ? "border-amber-200 bg-amber-50" : "border-gray-200 bg-white"}`}>{r.text}</Link>
          ))}
        </section>
      )}

      <section aria-label="Settimana" className="card !p-3" data-testid="athlete-week">
        <div className="flex items-center justify-between mb-2">
          <h2 className="font-semibold text-sm">La tua settimana</h2>
          <Link href="/cliente/calendario" className="text-xs text-gray-500 underline">Calendario</Link>
        </div>
        <div className="grid grid-cols-7 gap-1 text-center">
          {week.map((d, i) => {
            const s = d.sessions[0];
            const state = !s ? "" : s.completed ? "bg-green-100 border-green-300" : s.past ? "bg-amber-50 border-amber-200" : "bg-blue-50 border-blue-200";
            return (
              <Link key={d.day} href={`/cliente/allenamento/${d.day}`} className={`rounded-lg border py-2 text-xs min-h-[52px] ${d.isToday ? "ring-2 ring-brand" : ""} ${state || "border-gray-100"}`} title={s?.title}>
                <div className="text-gray-500">{DAY[i]}</div>
                <div className="font-bold">{Number(d.day.slice(8))}</div>
                <div aria-hidden="true">{s ? (s.completed ? "✓" : "•") : ""}</div>
                {s && <span className="sr-only">{s.title} {s.completed ? "completata" : "da fare"}</span>}
              </Link>
            );
          })}
        </div>
      </section>

      <section aria-label="Numeri" className="grid grid-cols-3 gap-2" data-testid="athlete-stats">
        <div className="card !p-3 text-center"><div className="text-xl font-black">{stats.planned ? `${stats.done}/${stats.planned}` : "—"}</div><div className="text-[11px] text-gray-500">ultime 4 settimane</div></div>
        <div className="card !p-3 text-center"><div className="text-xl font-black">{stats.totalCompleted}</div><div className="text-[11px] text-gray-500">sedute completate</div></div>
        <Link href="/cliente/storico" className="card !p-3 text-center"><div className="text-xl font-black">{stats.lastCompletedOn ? dateIt(stats.lastCompletedOn) : "—"}</div><div className="text-[11px] text-gray-500">ultima seduta</div></Link>
      </section>

      {visibility.appointments && data.appointmentsAvailable && upcoming.length > 0 && (
        <section className="card !p-3" data-testid="athlete-appointments">
          <h2 className="font-semibold text-sm mb-1">Prossimi appuntamenti</h2>
          <ul className="text-sm divide-y divide-gray-100">
            {upcoming.map((a) => <li key={a.id} className="py-1.5">{dateIt(localDay(a.starts_at) ?? "")} · {timeIt(a.starts_at)} · {KIND[a.kind]}{a.title ? ` · ${a.title}` : ""}</li>)}
          </ul>
        </section>
      )}

      {visibility.packages && pkg && (
        <section className="card !p-3" data-testid="athlete-package">
          <h2 className="font-semibold text-sm mb-1">Le tue lezioni</h2>
          <p className="text-sm">{pkg.name}: {pkg.remaining == null ? "totale non definito" : `${pkg.remaining} lezioni residue su ${pkg.total}`}{pkg.expiresAt ? ` · scadenza ${pkg.expiresAt.split("-").reverse().join("/")}` : ""}</p>
        </section>
      )}

      <nav aria-label="Scorciatoie" className="grid grid-cols-2 gap-2 text-sm">
        <Link href="/cliente/storico" className="card !p-3 text-center min-h-[44px]">Storico e grafici</Link>
        <Link href="/cliente/massimali" className="card !p-3 text-center min-h-[44px]">Massimali</Link>
        {visibility.assessments && <Link href="/cliente/valutazioni" className="card !p-3 text-center min-h-[44px]">Test e valutazioni</Link>}
        <Link href="/cliente/chat" className="card !p-3 text-center min-h-[44px]">Scrivi al trainer</Link>
      </nav>
    </div>
  );
}
