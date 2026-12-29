import Link from "next/link";
import { localDay } from "@/lib/agenda";
import type { AgendaData } from "@/lib/agendaData";
import { AppointmentActions, AppointmentForm, Unavailable } from "@/components/BusinessForms";

const KIND: Record<string, string> = { lesson: "Lezione", assessment: "Valutazione", call: "Chiamata", group: "Gruppo", other: "Altro" };
const STATUS: Record<string, string> = { scheduled: "in programma", completed: "svolto", cancelled: "annullato", no_show: "assente" };
const weekday = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("it-IT", { weekday: "long", day: "2-digit", month: "long", timeZone: "UTC" });
const time = (iso: string) => new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));

export default function AgendaView({ data }: { data: AgendaData }) {
  const name = (id?: string | null) => data.clients.find((c) => c.id === id)?.label || data.groups.find((g) => g.id === id)?.label || "";
  const days = new Map<string, { sortKey: string; node: React.ReactNode }[]>();
  const push = (day: string, sortKey: string, node: React.ReactNode) => (days.get(day) || days.set(day, []).get(day)!).push({ sortKey, node });
  const conflictIds = new Set(data.conflicts.flatMap((c) => [c.a, c.b]));

  for (const it of data.items) {
    if (it.type === "workout") {
      const w = it.workout;
      push(w.date, "99:99", (
        <li key={`w${w.id}`} className="py-2 flex gap-2 items-center text-sm">
          <span className="w-12 text-gray-400">—</span><span className="w-2 h-2 rounded-full bg-blue-500" />
          <span className="flex-1">{name(w.client_id)} · {w.title || "Allenamento"}</span>
          <span className="text-xs text-gray-500">{data.completed[w.id] ? "completato" : w.date < data.today ? "non completato" : "in programma"}</span>
          <Link className="text-xs underline" href={`/trainer/calendario?cliente=${w.client_id}&data=${w.date}`}>Apri</Link>
        </li>
      ));
    } else {
      const a = it.appointment;
      const day = localDay(a.starts_at);
      if (!day) continue;
      push(day, time(a.starts_at), (
        <li key={`a${a.id}`} className={`py-2 flex flex-wrap gap-2 items-center text-sm ${a.status === "cancelled" ? "opacity-50" : ""}`}>
          <span className="w-12 font-medium">{time(a.starts_at)}</span><span className="w-2 h-2 rounded-full bg-purple-500" />
          <span className="flex-1">{KIND[a.kind]} · {name(a.client_id ?? a.group_id)}{a.title ? ` · ${a.title}` : ""}{it.workout ? " · con seduta collegata" : ""}</span>
          {conflictIds.has(a.id) && <span className="text-xs text-amber-700" title="Si sovrappone a un altro appuntamento">sovrapposto</span>}
          <span className="text-xs text-gray-500">{STATUS[a.status]}</span>
          <AppointmentActions id={a.id} status={a.status} />
        </li>
      ));
    }
  }
  const dayList = [...days.keys()].sort();

  return (
    <div className="space-y-6" data-testid="agenda-view">
      {data.error && <p className="text-sm text-red-600">{data.error}</p>}

      {!data.available && (
        <div className="card text-sm" data-testid="agenda-unavailable">
          <b>Appuntamenti non ancora attivi.</b>
          <p className="text-gray-500 mt-1">Serve la migrazione 033 (preparata, in attesa di autorizzazione). Intanto l&apos;agenda mostra le sedute programmate dal calendario; non si possono creare appuntamenti.</p>
        </div>
      )}

      <section>
        <h2 className="font-semibold mb-2">Dal {data.from.split("-").reverse().join("/")} al {data.to.split("-").reverse().join("/")}</h2>
        {dayList.length === 0 ? <p className="text-sm text-gray-500">Niente in agenda in questo periodo.</p> : (
          <div className="space-y-3">
            {dayList.map((d) => (
              <div key={d} className={`card !p-3 ${d === data.today ? "border-brand" : ""}`}>
                <h3 className="text-sm font-semibold capitalize">{weekday(d)}{d === data.today ? " · oggi" : ""}</h3>
                <ul className="divide-y divide-gray-100">{days.get(d)!.sort((x, y) => x.sortKey.localeCompare(y.sortKey)).map((x) => x.node)}</ul>
              </div>
            ))}
          </div>
        )}
      </section>

      {data.available && data.reminders.length > 0 && (
        <section data-testid="agenda-reminders">
          <h2 className="font-semibold mb-1">Promemoria proposti</h2>
          <p className="text-xs text-gray-500 mb-2">Nessun invio automatico: sono indicazioni per te.</p>
          <ul className="text-sm space-y-1">{data.reminders.map((r) => <li key={`${r.kind}${r.refId}`}>· {name(r.clientId)} — {r.message}</li>)}</ul>
        </section>
      )}

      <section>
        {data.available ? <AppointmentForm clients={data.clients} groups={data.groups} packages={data.packages} /> : <Unavailable what="Il form degli appuntamenti" />}
      </section>
    </div>
  );
}
