import Link from "next/link";
import { requireTrainer } from "@/lib/auth";
import ProgrammazioneWorkspace from "@/components/ProgrammazioneWorkspace";
import { crossfitOpenMonth1, type ProgramSession } from "@/lib/crossfitOpenMonth1";
import ProgContextBar, { type Ctx } from "@/components/ProgContextBar";
import MonthGrid, { type MonthItem } from "@/components/MonthGrid";
import WeekCalendar from "@/components/WeekCalendar";
import GroupWeekCalendar from "@/components/GroupWeekCalendar";
import ClientProgrammingProfile from "@/components/ClientProgrammingProfile";
import ExerciseProgress from "@/components/ExerciseProgress";
import SessionOverview from "@/components/SessionOverview";
import ProgrammaDetailPage from "../programmi/[id]/page";
import ProgrammiPage from "../programmi/page";
import { DOMAINS, domainFromActivity } from "@/lib/domains";
import { sessionStats } from "@/lib/blockCategories";
import type { Block } from "@/lib/workoutTypes";

// Programmazione: unico centro operativo del trainer. Raccoglie calendario (settimana/mese), cicli,
// progressioni, template, archivio e note per cliente, gruppo, programma o programmazione generale.

type SP = { ctx?: string; id?: string; tab?: string; vista?: string; data?: string; ciclo?: string; modifica?: string };
const TABS = [
  { key: "calendario", label: "Calendario" },
  { key: "cicli", label: "Cicli" },
  { key: "progressioni", label: "Progressioni" },
  { key: "template", label: "Template" },
  { key: "archivio", label: "Archivio" },
  { key: "note", label: "Note" },
];
const pad = (n: number) => String(n).padStart(2, "0");

function Empty({ children }: { children: React.ReactNode }) {
  return <div className="rounded-2xl border border-dashed border-gray-300 bg-white p-10 text-center text-sm text-gray-500">{children}</div>;
}

export default async function ProgrammazioneHub({ searchParams }: { searchParams: SP }) {
  const { supabase, profile } = await requireTrainer();
  const ctx: Ctx = (["cliente", "gruppo", "programma", "generale"] as const).includes(searchParams.ctx as Ctx) ? (searchParams.ctx as Ctx) : "generale";
  const tab = TABS.some((t) => t.key === searchParams.tab) ? (searchParams.tab as string) : "calendario";
  const vista = searchParams.vista === "mese" ? "mese" : "settimana";
  const id = searchParams.id || null;
  const dataParam = /^\d{4}-\d{2}-\d{2}$/.test(searchParams.data || "") ? (searchParams.data as string) : null;
  const trainerName = (profile as any).full_name || "Coach";
  const todayIso = new Date().toISOString().slice(0, 10);

  const [{ data: clients }, { data: groups }, { data: programs }] = await Promise.all([
    supabase.from("clients").select("id, profiles:profile_id(full_name)").eq("trainer_id", profile.id).order("created_at", { ascending: false }),
    supabase.from("workout_groups").select("id, name").eq("trainer_id", profile.id).order("created_at", { ascending: false }),
    supabase.from("programs").select("id, name").eq("trainer_id", profile.id).order("created_at", { ascending: false }),
  ]);
  const clientOpts = (clients || []).map((c: any) => ({ id: c.id, name: c.profiles?.full_name || "Cliente" }));
  const groupOpts = (groups || []).map((g: any) => ({ id: g.id, name: g.name }));
  const programOpts = (programs || []).map((p: any) => ({ id: p.id, name: p.name }));
  const subjectName = ctx === "cliente" ? clientOpts.find((c) => c.id === id)?.name : ctx === "gruppo" ? groupOpts.find((g) => g.id === id)?.name : ctx === "programma" ? programOpts.find((p) => p.id === id)?.name : "Cicli generali";

  const link = (over: Partial<Record<string, string>>) => {
    const q = new URLSearchParams({ ctx, tab });
    if (id) q.set("id", id);
    if (vista === "mese") q.set("vista", "mese");
    for (const [k, v] of Object.entries(over)) { if (v === undefined || v === "") q.delete(k); else q.set(k, v); }
    return `/trainer/programmazione?${q.toString()}`;
  };

  // ---------------- contenuti per tab ----------------
  let content: React.ReactNode = null;

  if (tab === "calendario") {
    if (ctx === "generale") {
      content = await CicloView({ supabase, trainerId: profile.id, cicloId: searchParams.ciclo });
    } else if (ctx === "programma") {
      content = id ? <ProgrammaDetailPage params={{ id }} /> : <ProgrammiPage />;
    } else if (!id) {
      content = <Empty>Seleziona {ctx === "cliente" ? "un cliente" : "un gruppo"} per aprire il suo calendario di programmazione.</Empty>;
    } else {
      const viewToggle = (
        <div className="inline-flex rounded-xl border border-gray-200 bg-white p-0.5 text-sm font-semibold shadow-sm">
          <Link href={link({ vista: "", data: dataParam || "" })} className={`rounded-lg px-3.5 py-1.5 ${vista === "settimana" ? "bg-brand text-brand-dark" : "text-gray-600"}`}>Settimana</Link>
          <Link href={link({ vista: "mese", data: dataParam || "" })} className={`rounded-lg px-3.5 py-1.5 ${vista === "mese" ? "bg-brand text-brand-dark" : "text-gray-600"}`}>Mese</Link>
        </div>
      );
      let body: React.ReactNode;
      if (vista === "mese") {
        const ref = new Date(`${dataParam || todayIso}T12:00:00Z`);
        const y = ref.getUTCFullYear();
        const m = ref.getUTCMonth();
        const from = `${y}-${pad(m + 1)}-01`;
        const to = `${y}-${pad(m + 1)}-${pad(new Date(Date.UTC(y, m + 1, 0)).getUTCDate())}`;
        const { data: rows } = ctx === "cliente"
          ? await supabase.from("workout_assignments").select("date, title, activity_type, blocks, completed").eq("client_id", id).eq("trainer_id", profile.id).gte("date", from).lte("date", to)
          : await supabase.from("group_workouts").select("date, title, activity_type, blocks").eq("group_id", id).gte("date", from).lte("date", to);
        const items: MonthItem[] = (rows || []).map((r: any) => ({ date: r.date, title: r.title, activity_type: r.activity_type, blocks: (r.blocks || []).length, done: !!r.completed }));
        const shift = (d: number) => `${new Date(Date.UTC(y, m + d, 1)).toISOString().slice(0, 7)}-01`;
        body = <MonthGrid year={y} month={m} items={items} todayIso={todayIso} hrefFor={(iso) => link({ vista: "", data: iso })} prevHref={link({ data: shift(-1) })} nextHref={link({ data: shift(1) })} />;
      } else if (ctx === "cliente") {
        body = (
          <>
            <ClientProgrammingProfile clientId={id} clientName={subjectName || "Cliente"} />
            <WeekCalendar key={`${id}-${dataParam}`} clientId={id} trainerId={profile.id} clientName={subjectName} trainerName={trainerName} initialDate={dataParam} openEditor={searchParams.modifica === "1"} />
          </>
        );
      } else {
        body = <GroupWeekCalendar key={`${id}-${dataParam}`} groupId={id} trainerId={profile.id} groupName={subjectName} trainerName={trainerName} initialDate={dataParam} />;
      }
      content = <div className="space-y-3"><div className="flex justify-end">{viewToggle}</div>{body}</div>;
    }
  }

  if (tab === "cicli") {
    const { data: cycles } = await supabase.from("training_cycles").select("id, name, subtitle, start_date, week_count").eq("trainer_id", profile.id).order("start_date", { ascending: false });
    const ids = (cycles || []).map((c: any) => c.id);
    const { data: sess } = ids.length ? await supabase.from("training_sessions").select("cycle_id").eq("trainer_id", profile.id).in("cycle_id", ids) : { data: [] as { cycle_id: string }[] };
    content = (cycles || []).length === 0 ? (
      <Empty>Nessun ciclo salvato. Apri il calendario dei <Link className="font-bold text-lime-700 underline" href="/trainer/programmazione?ctx=generale&tab=calendario">Cicli generali</Link> e salva il ciclo di esempio o creane uno.</Empty>
    ) : (
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {(cycles || []).map((c: any) => {
          const end = new Date(new Date(`${c.start_date}T00:00:00Z`).getTime() + (c.week_count * 7 - 1) * 86400000).toISOString().slice(0, 10);
          const state = todayIso < c.start_date ? "Programmato" : todayIso > end ? "Concluso" : "In corso";
          const n = (sess || []).filter((s: any) => s.cycle_id === c.id).length;
          return (
            <Link key={c.id} href={`/trainer/programmazione?ctx=generale&tab=calendario&ciclo=${c.id}`} className="card hover:border-lime-300 hover:shadow-md">
              <div className="flex items-center justify-between"><span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${state === "In corso" ? "bg-brand text-brand-dark" : state === "Concluso" ? "bg-gray-100 text-gray-600" : "bg-sky-100 text-sky-800"}`}>{state}</span><span className="text-xs text-gray-500">{c.week_count} sett. · {n} sedute</span></div>
              <h3 className="mt-2 text-lg font-extrabold">{c.name}</h3>
              {c.subtitle && <p className="text-sm text-gray-500">{c.subtitle}</p>}
              <p className="mt-2 text-xs text-gray-500">{c.start_date} → {end}</p>
            </Link>
          );
        })}
      </div>
    );
  }

  if (tab === "progressioni") {
    content = ctx === "cliente" && id ? (
      <div className="space-y-3"><p className="text-sm text-gray-500">Andamento dei carichi realmente registrati da {subjectName} nelle schede assegnate.</p><ExerciseProgress clientId={id} /></div>
    ) : ctx === "generale" ? (
      <Empty>La progressione del ciclo (settimane completate, volume per dominio) è nel tab Calendario → Progressione dei <Link className="font-bold text-lime-700 underline" href="/trainer/programmazione?ctx=generale&tab=calendario">Cicli generali</Link>. Per i carichi di un atleta seleziona un cliente.</Empty>
    ) : (
      <Empty>Seleziona un cliente per vedere la progressione dei suoi carichi.</Empty>
    );
  }

  if (tab === "template") {
    const [{ data: wt }, { data: wk }] = await Promise.all([
      supabase.from("workout_templates").select("*").eq("trainer_id", profile.id).order("created_at", { ascending: false }),
      supabase.from("week_templates").select("id, name, days").eq("trainer_id", profile.id).order("created_at", { ascending: false }),
    ]);
    content = (
      <div className="grid gap-5 xl:grid-cols-2">
        <section className="space-y-2">
          <h2 className="text-lg font-extrabold">Template di seduta <span className="text-sm font-semibold text-gray-400">({(wt || []).length})</span></h2>
          {(wt || []).length === 0 && <Empty>Nessun template. Dall&apos;editor di una seduta usa &quot;Salva come template&quot;.</Empty>}
          {(wt || []).map((raw: any) => {
            const t = { ...raw, name: raw.name ?? raw.title ?? "Template", activity_type: raw.activity_type ?? null };
            const st = sessionStats((t.blocks || []) as Block[], t.activity_type);
            return (
              <details key={t.id} className="card !p-0">
                <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3">
                  <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${DOMAINS[domainFromActivity(t.activity_type)].light}`}>{t.activity_type || "Seduta"}</span>
                  <span className="min-w-0 flex-1 truncate font-bold">{t.name}</span>
                  <span className="text-xs text-gray-500">{st.blockCount} blocchi{st.minutes ? ` · ${st.minutes} min` : ""}</span>
                </summary>
                <div className="border-t border-gray-100 p-4"><SessionOverview title={t.name} activity={t.activity_type} blocks={(t.blocks || []) as Block[]} /></div>
              </details>
            );
          })}
        </section>
        <section className="space-y-2">
          <h2 className="text-lg font-extrabold">Modelli di settimana <span className="text-sm font-semibold text-gray-400">({(wk || []).length})</span></h2>
          {(wk || []).length === 0 && <Empty>Nessun modello di settimana. Dal calendario di un cliente salva una settimana come modello.</Empty>}
          {(wk || []).map((w: any) => (
            <div key={w.id} className="card">
              <p className="font-bold">{w.name}</p>
              <div className="mt-2 grid grid-cols-7 gap-1">
                {["L", "M", "M", "G", "V", "S", "D"].map((d, i) => {
                  const day = (w.days || []).find((x: any) => x.offset === i);
                  return <div key={i} className={`rounded-md border p-1 text-center text-[10px] font-bold ${day ? DOMAINS[domainFromActivity(day.activityType)].light : "border-gray-100 text-gray-300"}`}>{d}<span className="block truncate font-medium">{day ? day.title : "—"}</span></div>;
                })}
              </div>
            </div>
          ))}
        </section>
      </div>
    );
  }

  if (tab === "archivio") {
    if ((ctx === "cliente" || ctx === "gruppo") && id) {
      const { data: rows } = ctx === "cliente"
        ? await supabase.from("workout_assignments").select("id, date, title, activity_type, blocks, completed").eq("client_id", id).eq("trainer_id", profile.id).lt("date", todayIso).order("date", { ascending: false }).limit(40)
        : await supabase.from("group_workouts").select("id, date, title, activity_type, blocks").eq("group_id", id).lt("date", todayIso).order("date", { ascending: false }).limit(40);
      content = (rows || []).length === 0 ? <Empty>Nessuna seduta passata per {subjectName}.</Empty> : (
        <div className="space-y-2">
          {(rows || []).map((r: any) => (
            <details key={r.id} className="card !p-0">
              <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3">
                <span className="w-24 shrink-0 text-xs font-semibold text-gray-500">{r.date}</span>
                <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${DOMAINS[domainFromActivity(r.activity_type)].light}`}>{r.activity_type || "Seduta"}</span>
                <span className="min-w-0 flex-1 truncate font-bold">{r.title}</span>
                {r.completed && <span className="text-xs font-bold text-emerald-700">✓ completata</span>}
                <Link href={link({ tab: "calendario", vista: "", data: r.date })} className="text-xs font-semibold text-lime-700 hover:underline">Apri nel calendario</Link>
              </summary>
              <div className="border-t border-gray-100 p-4"><SessionOverview title={r.title} activity={r.activity_type} blocks={(r.blocks || []) as Block[]} /></div>
            </details>
          ))}
        </div>
      );
    } else {
      const { data: old } = await supabase.from("training_cycles").select("id, name, subtitle, start_date, week_count").eq("trainer_id", profile.id).order("start_date", { ascending: false });
      const done = (old || []).filter((c: any) => new Date(new Date(`${c.start_date}T00:00:00Z`).getTime() + (c.week_count * 7 - 1) * 86400000).toISOString().slice(0, 10) < todayIso);
      content = done.length === 0 ? <Empty>Nessun ciclo concluso in archivio. Seleziona un cliente o un gruppo per vedere le sedute passate.</Empty> : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{done.map((c: any) => <Link key={c.id} href={`/trainer/programmazione?ctx=generale&tab=calendario&ciclo=${c.id}`} className="card hover:border-lime-300"><h3 className="font-extrabold">{c.name}</h3><p className="text-xs text-gray-500">{c.start_date} · {c.week_count} settimane</p></Link>)}</div>
      );
    }
  }

  if (tab === "note") {
    if (ctx === "cliente" && id) {
      content = (
        <div className="space-y-3">
          <ClientProgrammingProfile clientId={id} clientName={subjectName || "Cliente"} />
          <p className="text-sm text-gray-500">La nota privata del trainer e i dati completi sono nella <Link className="font-bold text-lime-700 underline" href={`/trainer/clienti/${id}`}>scheda cliente</Link>.</p>
        </div>
      );
    } else if (ctx === "generale") {
      const { data: cy } = await supabase.from("training_cycles").select("name, notes").eq("trainer_id", profile.id).order("created_at", { ascending: false }).limit(5);
      content = (cy || []).length === 0 ? <Empty>Nessun ciclo con note.</Empty> : <div className="grid gap-3 md:grid-cols-2">{(cy || []).map((c: any, i: number) => <div key={i} className="card"><h3 className="font-extrabold">{c.name}</h3><p className="mt-2 whitespace-pre-wrap text-sm text-gray-600">{c.notes || "Nessuna nota."}</p></div>)}</div>;
    } else {
      content = <Empty>Seleziona un cliente per vedere il suo profilo di programmazione e le note.</Empty>;
    }
  }

  return (
    <div className="mx-auto max-w-[1680px] space-y-4 pb-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-lime-700">Hybridmethod · Centro operativo</p>
          <h1 className="text-3xl font-black tracking-tight">Programmazione</h1>
          <p className="text-sm text-gray-500">{ctx === "generale" ? "Cicli e sedute generali" : subjectName ? `Stai lavorando su: ${subjectName}` : "Scegli su chi o cosa lavorare"}</p>
        </div>
        <ProgContextBar ctx={ctx} id={id} tab={tab} vista={vista} clients={clientOpts} groups={groupOpts} programs={programOpts} />
      </div>
      <nav aria-label="Sezioni programmazione" className="flex gap-1 overflow-x-auto border-b border-gray-200">
        {TABS.map((t) => (
          <Link key={t.key} href={link({ tab: t.key })} aria-current={tab === t.key ? "page" : undefined} className={`whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-bold ${tab === t.key ? "border-lime-500 text-gray-900" : "border-transparent text-gray-500 hover:text-gray-800"}`}>{t.label}</Link>
        ))}
      </nav>
      {content}
    </div>
  );
}

// Cicli generali: stessa logica di prima (ciclo piu' recente o scelto con ?ciclo=), con fallback sul ciclo di esempio.
async function CicloView({ supabase, trainerId, cicloId }: { supabase: any; trainerId: string; cicloId?: string }) {
  let q = supabase.from("training_cycles").select("id, name, subtitle, start_date, week_count, goals, notes").eq("trainer_id", trainerId);
  q = cicloId ? q.eq("id", cicloId) : q.order("created_at", { ascending: false }).limit(1);
  const { data: cycles } = await q;
  const cycle = cycles?.[0];
  let savedSessions: ProgramSession[] | undefined;
  if (cycle) {
    const { data: rows } = await supabase.from("training_sessions").select("id, session_date, week_number, domain, title, duration, notes, sections").eq("cycle_id", cycle.id).eq("trainer_id", trainerId).order("session_date", { ascending: true });
    savedSessions = (rows || []).map((row: any) => ({ id: row.id, date: row.session_date, week: row.week_number, domain: row.domain, title: row.title, duration: row.duration, notes: row.notes || "", sections: Array.isArray(row.sections) ? row.sections : [] }));
  }
  const initialCycle = cycle ? { id: cycle.id, title: cycle.name, subtitle: cycle.subtitle, startDate: cycle.start_date, weekCount: cycle.week_count, goals: Array.isArray(cycle.goals) ? cycle.goals : crossfitOpenMonth1.goals, notes: cycle.notes || "" } : undefined;
  return <ProgrammazioneWorkspace key={cycle?.id || "demo"} trainerId={trainerId} initialCycle={initialCycle} initialSessions={savedSessions?.length ? savedSessions : undefined} />;
}
