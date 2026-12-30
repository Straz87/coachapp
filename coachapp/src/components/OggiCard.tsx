"use client";

import { ReactNode, useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { getWeekDays, startOfWeek, toISODate } from "@/lib/dates";
import { Block } from "@/lib/workoutTypes";
import { NavIcon } from "@/components/NavIcons";

type Row = {
  id: string;
  date: string;
  title: string;
  blocks: Block[];
  completed: boolean;
  isGroup?: boolean;
};

export default function OggiCard({ clientId, programs }: { clientId: string; programs?: ReactNode }) {
  const supabase = createClient();
  const [rows, setRows] = useState<Record<string, Row>>({});
  const [loading, setLoading] = useState(true);

  const days = getWeekDays(startOfWeek(new Date()));
  const todayIso = toISODate(new Date());

  useEffect(() => {
    (async () => {
      const { data } = await supabase
        .from("workout_assignments")
        .select("id, date, title, blocks, completed")
        .eq("client_id", clientId)
        .gte("date", days[0].iso)
        .lte("date", days[6].iso);

      const map: Record<string, Row> = {};
      (data || []).forEach((a: Row) => (map[a.date] = a));

      // Giorni senza scheda individuale: controlla gli allenamenti di gruppo.
      const missing = days.map((d) => d.iso).filter((iso) => !map[iso]);
      if (missing.length > 0) {
        const { data: memberships } = await supabase
          .from("group_members")
          .select("group_id")
          .eq("client_id", clientId);
        const groupIds = (memberships || []).map((m: { group_id: string }) => m.group_id);
        if (groupIds.length > 0) {
          const { data: gw } = await supabase
            .from("group_workouts")
            .select("id, date, title, blocks")
            .in("group_id", groupIds)
            .in("date", missing);
          (gw || []).forEach((w: { id: string; date: string; title: string; blocks: Block[] }) => {
            if (!map[w.date]) {
              map[w.date] = { id: w.id, date: w.date, title: w.title, blocks: w.blocks, completed: false, isGroup: true };
            }
          });
        }
      }
      setRows(map);
      setLoading(false);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId]);

  if (loading) {
    return (
      <div className="mb-4 space-y-3" aria-busy="true" aria-label="Caricamento allenamento">
        <div className="a-skel h-56" />
        <div className="a-skel h-24" />
      </div>
    );
  }

  const today = rows[todayIso];
  const next = days.find((d) => d.iso > todayIso && rows[d.iso]);
  const planned = days.filter((d) => rows[d.iso]).length;
  const done = days.filter((d) => rows[d.iso]?.completed).length;
  const todayDay = days.find((d) => d.iso === todayIso);
  const dateLabel = todayDay ? `${todayDay.label} ${todayDay.dayNumber}/${todayDay.month}` : "";
  const blockTypes = (today?.blocks || []).map((b) => b.type).filter(Boolean);

  return (
    <div className="mb-4 space-y-4">
      {/* Allenamento di oggi: il blocco piu' importante della home */}
      {today && !today.completed ? (
        <section className="a-hero a-rise" aria-label="Allenamento di oggi">
          <div className="relative z-10">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-extrabold uppercase tracking-[.16em] opacity-70">Oggi · {dateLabel}</p>
              <span className="a-chip" style={{ background: "rgba(11,13,16,.12)" }}>{today.isGroup ? "Gruppo" : "Da fare"}</span>
            </div>
            <h2 className="mt-3 text-[1.7rem] font-black leading-[1.08] tracking-tight" style={{ color: "#0B0D10" }}>{today.title}</h2>
            {blockTypes.length > 0 && (
              <p className="mt-2 text-sm font-semibold opacity-75">
                {blockTypes.length} {blockTypes.length === 1 ? "blocco" : "blocchi"} · {blockTypes.slice(0, 3).join(" · ")}{blockTypes.length > 3 ? "…" : ""}
              </p>
            )}
            <Link href={`/cliente/allenamento/${todayIso}`} className="a-hero-btn mt-5" data-testid="start-workout">
              <NavIcon name="play" className="h-5 w-5" /> Inizia l&apos;allenamento
            </Link>
          </div>
        </section>
      ) : today ? (
        <section className="card a-rise" aria-label="Allenamento di oggi">
          <div className="flex items-center gap-3">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full" style={{ background: "var(--a-lime)", color: "#0B0D10" }}>
              <NavIcon name="check" className="h-6 w-6" />
            </span>
            <div className="min-w-0">
              <p className="a-eyebrow">Oggi · {dateLabel}</p>
              <p className="truncate text-lg font-extrabold">{today.title}</p>
              <p className="text-sm" style={{ color: "var(--a-muted)" }}>Completato. Ottimo lavoro.</p>
            </div>
          </div>
          <Link href={`/cliente/allenamento/${todayIso}`} className="btn-secondary mt-4 w-full">Rivedi l&apos;allenamento</Link>
        </section>
      ) : (
        <section className="card a-rise" aria-label="Oggi riposo">
          <p className="a-eyebrow">Oggi · {dateLabel}</p>
          <p className="mt-1 text-xl font-extrabold">Giorno di recupero</p>
          <p className="mt-1 text-sm" style={{ color: "var(--a-muted)" }}>
            {next ? `Prossimo allenamento: ${next.label} ${next.dayNumber}/${next.month} · ${rows[next.iso].title}` : "Nessun allenamento previsto oggi."}
          </p>
          {next && <Link href={`/cliente/allenamento/${next.iso}`} className="btn-secondary mt-4 w-full">Anteprima del prossimo</Link>}
        </section>
      )}

      {/* Settimana */}
      <section className="card a-rise-2 !p-4" aria-label="Questa settimana">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-extrabold">Questa settimana</h2>
          <span className="text-xs font-semibold" style={{ color: "var(--a-muted)" }}>{done}/{planned} completati</span>
        </div>
        <div className="grid grid-cols-7 gap-1.5">
          {days.map((d) => {
            const r = rows[d.iso];
            const isToday = d.iso === todayIso;
            const style = r?.completed
              ? { background: "var(--a-lime)", color: "#0B0D10", borderColor: "transparent" }
              : r
              ? { background: "transparent", color: "var(--a-ink)", borderColor: "var(--a-ink)" }
              : { background: "var(--a-s2)", color: "var(--a-faint)", borderColor: "transparent" };
            return (
              <Link key={d.iso} href={`/cliente/allenamento/${d.iso}`} className="a-day flex min-h-[3.6rem] flex-col items-center justify-center gap-1 rounded-2xl border-2 text-center" style={{ ...style, outline: isToday ? "2px solid var(--a-accent)" : "none", outlineOffset: 2 }} aria-label={`${d.label} ${d.dayNumber}${r ? `: ${r.title}${r.completed ? " (completato)" : ""}` : ": riposo"}`}>
                <span className="text-[10px] font-bold uppercase opacity-70">{d.label.slice(0, 1)}</span>
                <span className="text-sm font-extrabold leading-none">{r?.completed ? <NavIcon name="check" className="mx-auto h-4 w-4" /> : d.dayNumber}</span>
              </Link>
            );
          })}
        </div>
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px]" style={{ color: "var(--a-muted)" }}>
          <span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full" style={{ background: "var(--a-lime)" }} />Fatto</span>
          <span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full border-2" style={{ borderColor: "var(--a-ink)" }} />Previsto</span>
          <span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full" style={{ background: "var(--a-s3)" }} />Riposo</span>
        </div>
      </section>

      <Link href="/cliente/dieta" className="card a-rise-3 flex min-h-[3.5rem] items-center gap-3 !p-3.5">
        <span className="flex h-10 w-10 items-center justify-center rounded-full" style={{ background: "var(--a-s2)" }}><NavIcon name="dieta" className="h-5 w-5" /></span>
        <span className="flex-1 text-sm font-bold">Piano alimentare di oggi</span>
        <NavIcon name="freccia" className="h-4 w-4" />
      </Link>

      {programs}
    </div>
  );
}
