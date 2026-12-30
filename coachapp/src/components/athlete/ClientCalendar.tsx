"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { addDays, startOfWeek, toISODate, WEEKDAY_LABELS } from "@/lib/dates";
import { Block } from "@/lib/workoutTypes";
import { NavIcon } from "@/components/NavIcons";

type Row = { id: string; date: string; title: string; blocks: Block[]; completed: boolean; isGroup?: boolean };

const MONTHS = ["Gennaio", "Febbraio", "Marzo", "Aprile", "Maggio", "Giugno", "Luglio", "Agosto", "Settembre", "Ottobre", "Novembre", "Dicembre"];
const LONG_DAYS = ["Lunedì", "Martedì", "Mercoledì", "Giovedì", "Venerdì", "Sabato", "Domenica"];

// Calendario atleta: griglia mensile (predefinita) o settimana, indicatori fatto/previsto/mancato/riposo,
// dettaglio del giorno selezionato con accesso diretto alla seduta. Dati: schede individuali + sedute di gruppo.
export default function ClientCalendar({ clientId }: { clientId: string }) {
  const supabase = useMemo(() => createClient(), []);
  const todayIso = toISODate(new Date());
  const [mode, setMode] = useState<"mese" | "settimana">("mese");
  const [cursor, setCursor] = useState(() => new Date());
  const [selected, setSelected] = useState(todayIso);
  const [rows, setRows] = useState<Record<string, Row>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  // Intervallo di giorni visualizzati
  const days = useMemo(() => {
    if (mode === "settimana") {
      const ws = startOfWeek(cursor);
      return Array.from({ length: 7 }, (_, i) => addDays(ws, i));
    }
    const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
    const last = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0);
    const start = startOfWeek(first);
    const end = addDays(startOfWeek(last), 6);
    const n = Math.round((end.getTime() - start.getTime()) / 86400000) + 1;
    return Array.from({ length: n }, (_, i) => addDays(start, i));
  }, [mode, cursor]);
  const fromIso = toISODate(days[0]);
  const toIso = toISODate(days[days.length - 1]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(false);
    const { data, error: e1 } = await supabase
      .from("workout_assignments")
      .select("id, date, title, blocks, completed")
      .eq("client_id", clientId)
      .gte("date", fromIso)
      .lte("date", toIso);
    if (e1) setError(true);
    const map: Record<string, Row> = {};
    (data || []).forEach((a: Row) => (map[a.date] = a));

    // Giorni senza scheda individuale: eventuale seduta del gruppo di cui l'atleta fa parte.
    const { data: memberships } = await supabase.from("group_members").select("group_id").eq("client_id", clientId);
    const groupIds = (memberships || []).map((m: { group_id: string }) => m.group_id);
    if (groupIds.length > 0) {
      const { data: gw } = await supabase
        .from("group_workouts")
        .select("id, date, title, blocks")
        .in("group_id", groupIds)
        .gte("date", fromIso)
        .lte("date", toIso);
      const list = (gw || []) as { id: string; date: string; title: string; blocks: Block[] }[];
      const ids = list.map((w) => w.id);
      let doneIds = new Set<string>();
      if (ids.length > 0) {
        const { data: sc } = await supabase
          .from("group_workout_scores")
          .select("group_workout_id, completed")
          .eq("client_id", clientId)
          .eq("completed", true)
          .in("group_workout_id", ids);
        doneIds = new Set((sc || []).map((s: { group_workout_id: string }) => s.group_workout_id));
      }
      list.forEach((w) => {
        if (!map[w.date]) map[w.date] = { id: w.id, date: w.date, title: w.title, blocks: w.blocks, completed: doneIds.has(w.id), isGroup: true };
      });
    }
    setRows(map);
    setLoading(false);
  }, [supabase, clientId, fromIso, toIso]);

  useEffect(() => {
    load();
  }, [load]);

  function shift(dir: 1 | -1) {
    const d = new Date(cursor);
    if (mode === "settimana") d.setDate(d.getDate() + 7 * dir);
    else d.setMonth(d.getMonth() + dir, 1);
    setCursor(d);
    // La selezione segue la navigazione: primo giorno visibile del nuovo periodo (o oggi se compreso).
    const nd = new Date(d);
    setSelected(mode === "settimana" ? toISODate(startOfWeek(nd)) : toISODate(new Date(nd.getFullYear(), nd.getMonth(), 1)));
  }
  function goToday() {
    setCursor(new Date());
    setSelected(todayIso);
  }

  const title = mode === "mese"
    ? `${MONTHS[cursor.getMonth()]} ${cursor.getFullYear()}`
    : `${days[0].getDate()} ${MONTHS[days[0].getMonth()].slice(0, 3)} – ${days[6].getDate()} ${MONTHS[days[6].getMonth()].slice(0, 3)}`;

  const sel = rows[selected];
  const selDate = new Date(`${selected}T00:00:00`);
  const selLabel = `${LONG_DAYS[(selDate.getDay() + 6) % 7]} ${selDate.getDate()} ${MONTHS[selDate.getMonth()].toLowerCase()}`;
  const selPast = selected < todayIso;

  function state(r: Row | undefined, iso: string): "done" | "planned" | "missed" | "rest" {
    if (!r) return "rest";
    if (r.completed) return "done";
    return iso < todayIso ? "missed" : "planned";
  }

  const monthTotals = useMemo(() => {
    if (mode !== "mese") return null;
    const inMonth = Object.values(rows).filter((r) => r.date.slice(0, 7) === `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, "0")}`);
    return { planned: inMonth.length, done: inMonth.filter((r) => r.completed).length };
  }, [rows, mode, cursor]);

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] lg:items-start">
      <section className="card !p-4" aria-label="Calendario">
        <div className="mb-3 flex items-center gap-2">
          <h2 className="flex-1 text-[1.45rem] font-black leading-none tracking-tight">{title}</h2>
          <button type="button" onClick={() => shift(-1)} aria-label="Periodo precedente" className="flex h-11 w-11 items-center justify-center rounded-full border" style={{ borderColor: "var(--a-line)", background: "var(--a-s2)" }}>
            <NavIcon name="freccia" className="h-4 w-4 rotate-180" />
          </button>
          <button type="button" onClick={() => shift(1)} aria-label="Periodo successivo" className="flex h-11 w-11 items-center justify-center rounded-full border" style={{ borderColor: "var(--a-line)", background: "var(--a-s2)" }}>
            <NavIcon name="freccia" className="h-4 w-4" />
          </button>
        </div>

        <div className="mb-4 flex items-center gap-2">
          <div role="tablist" aria-label="Vista" className="flex flex-1 rounded-2xl p-1" style={{ background: "var(--a-s2)" }}>
            {(["settimana", "mese"] as const).map((m) => (
              <button key={m} role="tab" aria-selected={mode === m} type="button" onClick={() => setMode(m)} className="min-h-[40px] flex-1 rounded-xl text-sm font-bold capitalize transition" style={mode === m ? { background: "var(--a-lime)", color: "#0B0D10" } : { color: "var(--a-muted)" }}>
                {m}
              </button>
            ))}
          </div>
          <button type="button" onClick={goToday} className="min-h-[40px] rounded-2xl border px-4 text-sm font-bold" style={{ borderColor: "var(--a-line)" }}>Oggi</button>
        </div>

        <div className="grid grid-cols-7 gap-y-1 text-center text-[11px] font-bold uppercase" style={{ color: "var(--a-muted)" }}>
          {WEEKDAY_LABELS.map((l) => <span key={l} className="pb-1">{l.slice(0, 1)}</span>)}
        </div>

        {loading && Object.keys(rows).length === 0 ? (
          <div className="a-skel h-64" aria-busy="true" />
        ) : (
          <div className="grid grid-cols-7 gap-1" role="grid">
            {days.map((d) => {
              const iso = toISODate(d);
              const r = rows[iso];
              const st = state(r, iso);
              const outside = mode === "mese" && d.getMonth() !== cursor.getMonth();
              const isSel = iso === selected;
              const isToday = iso === todayIso;
              return (
                <button
                  key={iso}
                  type="button"
                  role="gridcell"
                  onClick={() => setSelected(iso)}
                  aria-label={`${d.getDate()} ${MONTHS[d.getMonth()]}: ${st === "done" ? "completato" : st === "planned" ? "previsto" : st === "missed" ? "non completato" : "riposo"}`}
                  aria-pressed={isSel}
                  className="a-day flex aspect-[1/1.12] min-h-[3rem] flex-col items-center justify-center gap-1 rounded-2xl"
                  style={{
                    background: isSel ? "var(--a-lime)" : "transparent",
                    color: isSel ? "#0B0D10" : outside ? "var(--a-faint)" : "var(--a-ink)",
                    outline: isToday && !isSel ? "2px solid var(--a-accent)" : "none",
                    outlineOffset: -2,
                  }}
                >
                  <span className="text-[15px] font-extrabold leading-none">{d.getDate()}</span>
                  <span className="flex h-2.5 items-center" aria-hidden="true">
                    {st === "done" && <i className="h-2 w-2 rounded-full" style={{ background: isSel ? "#0B0D10" : "var(--a-lime)", boxShadow: isSel ? "none" : "0 0 0 1px rgba(74,102,0,.35)" }} />}
                    {st === "planned" && <i className="h-2 w-2 rounded-full border-2" style={{ borderColor: isSel ? "#0B0D10" : "var(--a-ink)" }} />}
                    {st === "missed" && <i className="h-2 w-2 rounded-full" style={{ background: "#ef4444" }} />}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px]" style={{ color: "var(--a-muted)" }}>
          <span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full" style={{ background: "var(--a-lime)", boxShadow: "0 0 0 1px rgba(74,102,0,.35)" }} />Fatto</span>
          <span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full border-2" style={{ borderColor: "var(--a-ink)" }} />Previsto</span>
          <span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full" style={{ background: "#ef4444" }} />Non completato</span>
          <span>Senza punto: riposo</span>
        </div>
        {monthTotals && (
          <p className="mt-3 border-t pt-3 text-sm font-semibold" style={{ borderColor: "var(--a-line)" }}>
            {monthTotals.done} di {monthTotals.planned} allenamenti completati nel mese
          </p>
        )}
        {error && <p role="alert" className="mt-3 text-sm text-red-600">Impossibile caricare tutti i dati del calendario. Riprova tra poco.</p>}
      </section>

      {/* Dettaglio del giorno selezionato */}
      <section className="card !p-4 lg:sticky lg:top-6" aria-live="polite" aria-label="Dettaglio giorno" data-testid="day-detail">
        <p className="a-eyebrow">{selected === todayIso ? "Oggi" : selPast ? "Passato" : "In programma"}</p>
        <h3 className="mt-0.5 text-lg font-extrabold">{selLabel}</h3>
        {sel ? (
          <div className="mt-3">
            <div className="flex items-start justify-between gap-2">
              <p className="text-xl font-black leading-tight">{sel.title}</p>
              <span className="a-chip shrink-0" style={sel.completed ? { background: "var(--a-lime)", color: "#0B0D10" } : selPast ? { background: "rgba(239,68,68,.14)", color: "#dc2626" } : { background: "var(--a-s2)", color: "var(--a-ink)" }}>
                {sel.completed ? "Completato" : selPast ? "Non completato" : "Previsto"}
              </span>
            </div>
            {sel.isGroup && <p className="mt-1 text-xs font-semibold" style={{ color: "var(--a-muted)" }}>Allenamento di gruppo</p>}
            {(sel.blocks || []).length > 0 && (
              <ul className="mt-3 space-y-1.5">
                {sel.blocks.slice(0, 6).map((b, i) => (
                  <li key={i} className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-semibold" style={{ background: "var(--a-s2)" }}>
                    <span className="flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-extrabold" style={{ background: "var(--a-lime)", color: "#0B0D10" }}>{i + 1}</span>
                    <span className="truncate">{b.type}</span>
                  </li>
                ))}
              </ul>
            )}
            <Link href={`/cliente/allenamento/${selected}`} className={`mt-4 w-full ${sel.completed || selPast ? "btn-secondary" : "a-hero-btn"}`} data-testid="open-workout">
              {!sel.completed && !selPast && <NavIcon name="play" className="h-5 w-5" />}
              {sel.completed ? "Rivedi l'allenamento" : selPast ? "Apri l'allenamento" : selected === todayIso ? "Inizia l'allenamento" : "Vedi anteprima"}
            </Link>
          </div>
        ) : (
          <div className="mt-3 rounded-2xl p-4 text-sm" style={{ background: "var(--a-s2)", color: "var(--a-muted)" }}>
            Giorno di riposo: nessun allenamento assegnato.
          </div>
        )}
      </section>
    </div>
  );
}
