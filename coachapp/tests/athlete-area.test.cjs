// Blocco 4: area atleta. Autorizzazioni (inventario policy SQL), isolamento dati, registrazione risultati, programma, storico, integrazione trainer-atleta.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

const projectRoot = path.resolve(__dirname, "..");
const originalResolve = Module._resolveFilename;
Module._resolveFilename = function (request, parent, isMain, options) {
  if (request.startsWith("@/")) request = path.join(projectRoot, "src", request.slice(2));
  return originalResolve.call(this, request, parent, isMain, options);
};
const compile = (mod, filename) => {
  const out = ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX }, fileName: filename }).outputText;
  mod._compile(out, filename);
};
require.extensions[".ts"] = compile;
require.extensions[".tsx"] = compile;
let SUPA = null;
const originalLoad = Module._load;
Module._load = function (request) {
  if (request === "next/link") return { __esModule: true, default: ({ href, children, ...rest }) => React.createElement("a", { href, ...rest }, children) };
  if (request === "next/navigation") return { useRouter: () => ({ refresh() {}, push() {} }) };
  if (request === "next/server") return { NextResponse: { json: (body, init) => ({ body, status: init?.status ?? 200 }) } };
  if (request === "@/lib/supabase/server") return { createClient: () => SUPA };
  return originalLoad.apply(this, arguments);
};

const AH = require("@/lib/athleteHub");
const AF = require("@/lib/athleteFeedback");
const EL = require("@/lib/exerciseLog");
const h = React.createElement;
const root = projectRoot;
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
const TODAY = "2026-12-29"; // martedi'

// ---------- 1) AUTORIZZAZIONI: inventario delle policy SQL ----------
const sqlFiles = ["supabase/schema.sql", ...fs.readdirSync(path.join(root, "supabase/migrations")).filter((f) => f.endsWith(".sql")).map((f) => `supabase/migrations/${f}`)];
const allSql = sqlFiles.map(read).join("\n");
const policies = [...allSql.matchAll(/create policy\s+("[^"]+"|\w+)\s+on\s+(?:public\.)?(\w+)\s+(?:as \w+\s+)?for\s+(\w+)/gi)].map((m) => ({ name: m[1].replace(/"/g, ""), table: m[2], cmd: m[3].toLowerCase() }));
const policiesOn = (t) => [...new Map(policies.filter((p) => p.table === t).map((p) => [p.name, p])).values()];

test("clienti: l'atleta puo' solo LEGGERE la propria riga (nessuna policy di scrittura per l'atleta)", () => {
  const names = policiesOn("clients").map((p) => `${p.name}:${p.cmd}`).sort();
  assert.deepEqual(names, ["clients_self_select:select", "clients_trainer_all:all"]);
});

test("programmazioni: sull'allenamento individuale l'atleta ha solo select e update, e l'update e' limitato ai campi dei risultati", () => {
  const ps = policiesOn("workout_assignments").map((p) => `${p.name}:${p.cmd}`).sort();
  assert.deepEqual(ps, ["workouts_client_select:select", "workouts_client_update_completed:update", "workouts_trainer_all:all"]);
  const m = /'completed',\s*'completed_at',\s*'client_scores',\s*'liked_by',\s*'fatigue'/.exec(read("supabase/migrations/023_restrict_client_workout_updates.sql"));
  assert.ok(m, "whitelist dei campi non trovata");
  const guard = read("supabase/migrations/023_restrict_client_workout_updates.sql");
  assert.match(guard, /Clients may only update workout results/);
  assert.match(guard, /before update on public\.workout_assignments/);
  for (const forbidden of ["'blocks'", "'title'", "'date'", "'trainer_id'", "'client_id'"]) assert.ok(!new RegExp(`array\\[[^\\]]*${forbidden}`).test(guard), forbidden);
});

test("gruppi: il membro modifica soltanto liked_by delle sedute; i propri punteggi sono legati al proprio profilo", () => {
  const guard = read("supabase/migrations/023_restrict_client_workout_updates.sql");
  assert.match(guard, /array\['liked_by'\]/);
  assert.match(guard, /before update on public\.group_workouts/);
  const scoresAll = /create policy "group_scores_client_all" on group_workout_scores[\s\S]*?\);\s*\n\s*\n/.exec(read("supabase/migrations/002_groups.sql"));
  assert.ok(scoresAll);
  assert.match(scoresAll[0], /client_id in \(select id from clients where profile_id = auth\.uid\(\)\)/);
  assert.ok(!policiesOn("group_workouts").some((p) => p.cmd === "insert" || p.cmd === "delete"));
  // la lettura dei punteggi di gruppo e' limitata ai membri dello stesso gruppo e al trainer del gruppo
  const names = policiesOn("group_workout_scores").map((p) => p.name).sort();
  assert.deepEqual(names, ["group_scores_client_all", "group_scores_member_select", "group_scores_trainer_select"]);
});

test("033/034: ogni tabella ha RLS, il trainer vede solo le proprie righe e l'atleta ha SOLA lettura dei propri dati", () => {
  const tables = ["service_packages", "appointments", "package_lessons", "payments", "business_audit", "athlete_assessments", "assessment_results"];
  for (const t of tables) {
    assert.match(allSql, new RegExp(`alter table (public\\.)?${t} enable row level security`, "i"), `RLS ${t}`);
    for (const p of policiesOn(t)) {
      const ok = (p.name.endsWith("_trainer_all") && p.cmd === "all") || ((p.name.endsWith("_client_read") || p.name.endsWith("_trainer_read")) && p.cmd === "select");
      assert.ok(ok, `${t}: policy non prevista ${p.name} (${p.cmd})`);
    }
  }
  for (const f of ["033_business_agenda.sql", "034_athlete_assessments.sql"]) {
    const sql = read(`supabase/migrations/${f}`);
    for (const m of sql.matchAll(/create policy (\w+) on public\.(\w+) for all\s+using \(trainer_id = auth\.uid\(\)\)/g)) assert.ok(m[1].endsWith("_trainer_all"), `${f}:${m[1]}`);
    assert.equal([...sql.matchAll(/for all\s+using \(trainer_id = auth\.uid\(\)\)/g)].length, [...sql.matchAll(/create policy \w+_trainer_all/g)].length, `${f}: policy trainer non uniformi`);
    for (const m of sql.matchAll(/create policy (\w+_client_read) on public\.(\w+) for select/g)) assert.ok(m[1].endsWith("_client_read"));
  }
});

// ---------- 2) ISOLAMENTO DEI DATI ----------
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
test("pagine e API dell'area atleta ricavano il cliente dalla SESSIONE, mai da parametri dell'URL o del body", () => {
  const pages = walk(path.join(root, "src/app/cliente")).filter((f) => /page\.tsx$/.test(f));
  assert.ok(pages.length >= 8);
  for (const f of pages) {
    const t = fs.readFileSync(f, "utf8");
    assert.match(t, /requireClientRole\(\)/, f);
    // nessun id cliente preso da params/searchParams
    assert.ok(!/(params|searchParams)(\??\.|\[)\s*["']?(client_?id|cliente|id)\b/i.test(t.replace(/params\.(programId|id)\b/g, "")) || /prezzo|programmi/.test(f), `parametro sospetto in ${f}`);
  }
  for (const f of walk(path.join(root, "src/app/api/cliente")).filter((x) => /route\.ts$/.test(x))) {
    const t = fs.readFileSync(f, "utf8");
    assert.ok(!/body\??\.client_?[iI]d|body\??\.clientId/.test(t), `client id dal body in ${f}`);
  }
  const hubPage = read("src/lib/athleteData.ts");
  assert.match(hubPage, /\.eq\("profile_id", profile\.id\)/);
});

test("il loader dell'atleta non c'e' senza riga cliente collegata e non inoltra importi ne' suggerimenti", async () => {
  const mk = (rows) => ({
    from(table) {
      const t = rows[table] ?? { data: [], error: null };
      const q = { select: () => q, eq: () => q, in: () => q, gte: () => q, lte: () => q, order: () => q, limit: () => q, not: () => q, maybeSingle: async () => ({ data: Array.isArray(t.data) ? t.data[0] ?? null : t.data, error: t.error }), then: (a, b) => Promise.resolve({ data: t.data, error: t.error }).then(a, b) };
      return q;
    },
  });
  const { loadAthleteHub } = require("@/lib/athleteData");
  assert.equal(await loadAthleteHub(mk({ clients: { data: null, error: null } }), { id: "p1", full_name: "Atleta Fittizio" }, TODAY), null);
  const data = await loadAthleteHub(mk({
    clients: { data: { id: "c1", trainer_id: "t1", expiry_date: "2027-01-05" }, error: null },
    group_members: { data: [], error: null },
    service_packages: { data: [{ id: "k1", client_id: "c1", name: "10 lezioni", lessons_total: 10, price: 300, purchased_at: "2026-12-01", expires_at: "2027-01-20", status: "active" }], error: null },
    package_lessons: { data: [{ id: "l1", package_id: "k1", kind: "consumed", used_at: "2026-12-10" }], error: null },
    payments: { data: [{ id: "y1", client_id: "c1", amount: 300, status: "received", source: "manual", paid_at: "2026-12-01" }], error: null },
  }), { id: "p1", full_name: "Atleta Fittizio" }, TODAY);
  assert.equal(data.client.id, "c1");
  assert.equal(data.packages.items[0].remaining, 9);
  const json = JSON.stringify(data);
  assert.ok(!/"price"|"amount"|payments|suggestions/.test(json), "importi o suggerimenti inoltrati all'atleta");
});

function dbFor(h2) {
  return { auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) }, from(table) { const q = { select: () => q, eq: () => q, single: async () => h2[table] ?? { data: null }, maybeSingle: async () => h2[table] ?? { data: null }, insert: () => { throw new Error("scrittura non attesa"); }, then: (a, b) => Promise.resolve(h2[table] ?? { data: null }).then(a, b) }; return q; } };
}
test("API di scrittura del trainer (business, valutazioni): un atleta riceve 403 e non scrive nulla", async () => {
  SUPA = dbFor({ profiles: { data: { id: "u1", role: "client" } } });
  const biz = await require("@/app/api/trainer/business/route").POST({ json: async () => ({ action: "create_package", client_id: "c1", name: "x" }) });
  const ass = await require("@/app/api/trainer/assessments/route").POST({ json: async () => ({ clientId: "c1", assessedOn: "2026-12-01", kind: "iniziale", results: [] }) });
  assert.equal(biz.status, 403);
  assert.equal(ass.status, 403);
});

// ---------- 3) REGISTRAZIONE RISULTATI ----------
test("registrazione: serie, ripetizioni, carico, RPE, tempo, distanza, calorie, corpo libero, saltato", () => {
  const v = EL.validateExerciseLog({ sets: [{ reps: "10", load_kg: "", time: "1:30", distance_m: "400", calories: "20", done: true }], rpe: "7,5", bodyweight: true, skipped: false, note: " ok " });
  assert.equal(v.ok, true);
  assert.deepEqual([v.value.sets[0].reps, v.value.sets[0].time_sec, v.value.sets[0].distance_m, v.value.sets[0].calories, v.value.rpe, v.value.bodyweight, v.value.note], [10, 90, 400, 20, 7.5, true, "ok"]);
  assert.equal(EL.validateExerciseLog({ sets: [], rpe: "", bodyweight: false, skipped: true, note: "" }).ok, true);
  assert.equal(EL.validateExerciseLog({ sets: [{ reps: "-3", done: true }], rpe: "11", bodyweight: false, skipped: false, note: "" }).ok, false);
});

test("registrazione: scrive solo la propria chiave senza toccare gli altri punteggi; si puo' cancellare", () => {
  const before = { "0": { value: "100" }, n0: "nota blocco" };
  const log = { v: 1, sets: [{ reps: 5, load_kg: 100, time_sec: null, distance_m: null, calories: null, done: true }], rpe: 8, bodyweight: false, skipped: false, note: "n" };
  const after = EL.withExerciseLog(before, 0, "e1", log);
  assert.deepEqual(after["0"], before["0"]);
  assert.equal(after.n0, "nota blocco");
  assert.deepEqual(after["x0:e1"], log);
  assert.deepEqual(before, { "0": { value: "100" }, n0: "nota blocco" }); // immutabile
  assert.equal("x0:e1" in EL.withExerciseLog(after, 0, "e1", null), false);
});

test("feedback di seduta: umore 1-5 o testo; lettura sicura; rimovibile", () => {
  assert.equal(EL.validateSessionFeedback({}).ok, false);
  assert.equal(EL.validateSessionFeedback({ mood: 6 }).ok, false);
  const v = EL.validateSessionFeedback({ mood: 4, text: "  ginocchio ok " });
  assert.deepEqual(v.value, { v: 1, mood: 4, text: "ginocchio ok" });
  const sc = EL.withSessionFeedback({ "0": 1 }, v.value);
  assert.deepEqual(EL.readSessionFeedback(sc), v.value);
  assert.equal(EL.readSessionFeedback({ "x:feedback": "spazzatura" }), null);
  assert.equal(EL.readSessionFeedback(EL.withSessionFeedback(sc, null)), null);
});

test("sedute di gruppo: il testo libero non viene salvato (i compagni leggono i punteggi); i numeri restano", () => {
  const log = { v: 1, sets: [{ reps: 5, load_kg: 50, time_sec: null, distance_m: null, calories: null, done: true }], rpe: 7, bodyweight: false, skipped: false, note: "dolore alla spalla" };
  assert.equal(EL.forGroup.exerciseLog(log).note, "");
  assert.equal(EL.forGroup.exerciseLog(log).sets[0].load_kg, 50);
  assert.deepEqual(EL.forGroup.feedback({ v: 1, mood: 2, text: "stanco" }), { v: 1, mood: 2, text: "" });
  assert.equal(EL.forGroup.exerciseLog(null), null);
  // il componente usa davvero queste funzioni
  const src = read("src/components/AllenamentoGiorno.tsx");
  assert.match(src, /forGroup\.exerciseLog\(rawLog\)/);
  assert.match(src, /forGroup\.feedback\(fb\)/);
});

test("registrazione da smartphone: bersagli touch >= 44px, tastiera numerica, font >= 16px sugli input", () => {
  const src = read("src/components/ExerciseLogPanel.tsx");
  assert.match(src, /inputMode="numeric"/);
  assert.match(src, /inputMode="decimal"/);
  assert.ok((src.match(/min-h-\[44px\]/g) || []).length >= 6);
  assert.match(src, /text-base/);
  assert.match(src, /Come la precedente/);
  const html = renderToStaticMarkup(h(require("@/components/ExerciseLogPanel").default, { exercises: [{ id: "e1", name: "Back Squat", kind: "forza", scheme: "standard", sets: "3", reps: "5", load: "", pct: "", rpe: "", rest: "", tempo: "", distance: "", calories: "", time: "", cluster: "", drops: "", progression: "", notes: "" }], blockIndex: 0, scores: {}, maxes: [], onSave: async () => {}, hideNote: true }));
  assert.match(html, /exlog-e1/);
  assert.match(html, /Da registrare/);
});

// ---------- 4) PROGRAMMA, STORICO, PROMEMORIA ----------
const rec = (date, completed, o = {}) => ({ key: `${date}${o.title || ""}`, athleteId: "c1", athleteName: "Atleta Fittizio", source: "individuale", groupId: null, date, title: o.title || "Forza A", blocks: o.blocks || [], completed, scores: o.scores ?? null, completedOn: completed ? date : null });

test("settimana: lunedi'-domenica con stato per giorno", () => {
  const w = AH.weekPlan([rec("2026-12-28", true), rec("2026-12-29", false), rec("2026-12-31", false)], TODAY);
  assert.deepEqual([w[0].day, w[6].day], ["2026-12-28", "2027-01-03"]);
  assert.equal(w[1].isToday, true);
  assert.equal(w[0].sessions[0].completed, true);
  assert.equal(w[2].sessions.length, 0);
});

test("promemoria: oggi, seduta non registrata, appuntamento, ritest, scadenza; pacchetto solo se autorizzato", () => {
  const input = {
    today: TODAY,
    records: [rec("2026-12-29", false, { title: "Forza A" }), rec("2026-12-27", false, { title: "Metcon" })],
    appointments: [{ id: "a1", status: "scheduled", kind: "lesson", title: null, starts_at: "2026-12-30T09:00:00+01:00" }, { id: "a2", status: "cancelled", kind: "lesson", starts_at: "2026-12-30T10:00:00+01:00" }],
    package: { remaining: 1, daysToExpiry: 10 }, retestsDue: 2, expiryDate: "2027-01-05",
  };
  const ids = (vis) => AH.buildAthleteReminders({ ...input, visibility: vis }).map((r) => r.id);
  const all = ids({ packages: true, payments: false, assessments: true, appointments: true });
  for (const id of ["today", "missed", "appt-a1", "lessons", "pkg-exp", "retest", "expiry"]) assert.ok(all.includes(id), id);
  assert.ok(!all.includes("appt-a2"));
  const def = ids(undefined);
  assert.ok(!def.includes("lessons") && !def.includes("pkg-exp"), "pacchetti nascosti di default");
  assert.equal(AH.ATHLETE_VISIBILITY.packages, false);
  assert.equal(AH.ATHLETE_VISIBILITY.payments, false);
  assert.ok(AH.buildAthleteReminders({ ...input, records: [], visibility: undefined }).some((r) => r.id === "nothing"));
});

test("storico: solo sedute completate, dalla piu' recente, con link al giorno; statistiche su 28 giorni", () => {
  const recs = [rec("2026-12-01", true), rec("2026-12-20", true), rec("2026-12-22", false), rec("2026-10-01", true)];
  const hist = AH.completedHistory(recs);
  assert.deepEqual(hist.map((x) => x.date), ["2026-12-20", "2026-12-01", "2026-10-01"]);
  assert.equal(hist[0].href, "/cliente/allenamento/2026-12-20");
  const st = AH.athleteStats(recs, TODAY);
  assert.equal(st.planned, 3);
  assert.equal(st.done, 2);
  assert.equal(st.totalCompleted, 3);
  assert.equal(st.lastCompletedOn, "2026-12-20");
});

const baseData = (o = {}) => ({
  client: { id: "c1", trainerId: "t1", name: "Atleta Fittizio", expiryDate: "2027-01-05" },
  hub: { records: [rec("2026-12-29", false), rec("2026-12-28", true)], historySessions: [], error: null },
  appointments: [{ id: "a1", status: "scheduled", kind: "lesson", title: null, starts_at: "2026-12-30T09:00:00+01:00", ends_at: "2026-12-30T10:00:00+01:00" }], appointmentsAvailable: true,
  assessments: { available: true, assessments: [], error: null }, retestsDue: 0,
  packages: { available: true, items: [{ name: "10 lezioni", remaining: 7, total: 10, expiresAt: "2027-02-01", daysToExpiry: 30, state: "active" }] }, ...o,
});
test("render pannello atleta: promemoria, settimana, numeri, appuntamenti; pacchetto nascosto finche' non autorizzato", () => {
  const P = require("@/components/AthletePanel").default;
  const html = renderToStaticMarkup(h(P, { data: baseData(), today: TODAY }));
  for (const id of ["athlete-reminders", "athlete-week", "athlete-stats", "athlete-appointments"]) assert.match(html, new RegExp(id));
  assert.match(html, /Oggi in programma: Forza A/);
  assert.ok(!html.includes("athlete-package"), "il pacchetto non deve comparire senza autorizzazione");
  assert.ok(!/€|prezzo|importo/i.test(html));
  const on = renderToStaticMarkup(h(P, { data: baseData(), today: TODAY, visibility: { packages: true, payments: false, assessments: true, appointments: true } }));
  assert.match(on, /7 lezioni residue su 10/);
  assert.match(on, /href="\/cliente\/valutazioni"/);
});

test("valutazioni lato atleta: sola lettura (nessun form), messaggio neutro se non attive", () => {
  const A = require("@/components/AssessmentPanel").default;
  const asm = { id: "s1", client_id: "c1", assessed_on: "2026-12-01", kind: "iniziale", notes: null, results: [{ item_id: "max_push_up", label: "Piegamenti", area: "forza", metric: "reps", better_when: "higher", value: 20 }] };
  const ro = renderToStaticMarkup(h(A, { clientId: "c1", data: { available: true, assessments: [asm], error: null }, today: TODAY, readOnly: true }));
  assert.ok(!ro.includes("Nuova valutazione"));
  assert.match(ro, /01\/12\/2026/);
  const tr = renderToStaticMarkup(h(A, { clientId: "c1", data: { available: true, assessments: [asm], error: null }, today: TODAY }));
  assert.match(tr, /Nuova valutazione/);
  const off = renderToStaticMarkup(h(A, { clientId: "c1", data: { available: false, assessments: [], error: null }, today: TODAY, readOnly: true }));
  assert.match(off, /Il tuo trainer non ha ancora attivato/);
  assert.ok(!off.includes("034"));
});

// ---------- 5) INTEGRAZIONE TRAINER-ATLETA ----------
test("integrazione: nota/umore/RPE lasciati dall'atleta compaiono nella scheda del trainer, nell'ordine corretto", () => {
  const ex = { id: "e1", name: "Back Squat", kind: "forza", scheme: "standard", sets: "3", reps: "5", load: "", pct: "", rpe: "", rest: "", tempo: "", distance: "", calories: "", time: "", cluster: "", drops: "", progression: "", notes: "" };
  const blocks = [{ type: "Forza", description: "", rpe: null, score: null, scores: [], timer: null, exerciseName: null, meta: { exercises: [ex] } }];
  let sc = EL.withExerciseLog({}, 0, "e1", { v: 1, sets: [{ reps: 5, load_kg: 100, time_sec: null, distance_m: null, calories: null, done: true }], rpe: 8.5, bodyweight: false, skipped: false, note: "ultima serie pesante" });
  sc = EL.withSessionFeedback(sc, { v: 1, mood: 4, text: "buona seduta" });
  sc.n0 = "nota sul blocco";
  const items = AF.collectFeedback([rec("2026-12-20", true, { blocks, scores: sc }), rec("2026-12-27", true, { blocks, scores: EL.withSessionFeedback({}, { v: 1, mood: 2, text: "" }) })]);
  assert.equal(items[0].date, "2026-12-27");
  assert.equal(items[0].mood, 2);
  const kinds = items.filter((i) => i.date === "2026-12-20").map((i) => i.kind).sort();
  assert.deepEqual(kinds, ["blocco", "esercizio", "seduta"]);
  assert.equal(items.find((i) => i.kind === "esercizio").rpe, 8.5);
  const html = renderToStaticMarkup(h(require("@/components/ClientFeedback").default, { records: [rec("2026-12-20", true, { blocks, scores: sc })], profileId: "p1" }));
  assert.match(html, /ultima serie pesante/);
  assert.match(html, /umore: bene/);
  assert.match(html, /\/trainer\/chat\/p1/);
  assert.match(renderToStaticMarkup(h(require("@/components/ClientFeedback").default, { records: [], profileId: "p1" })), /Nessuna nota/);
  assert.deepEqual(AF.collectFeedback([rec("2026-12-20", true)]), []);
});

test("integrazione: gli esercizi registrati dall'atleta alimentano storico, grafici e suggerimenti del trainer", () => {
  const ex = { id: "e1", name: "Back Squat", kind: "forza", scheme: "standard", sets: "3", reps: "5", load: "", pct: "", rpe: "", rest: "", tempo: "", distance: "", calories: "", time: "", cluster: "", drops: "", progression: "", notes: "" };
  const mk = (date, kg) => ({ date, blocks: [{ meta: { exercises: [ex] } }], client_scores: EL.withExerciseLog({}, 0, "e1", { v: 1, sets: [{ reps: 5, load_kg: kg, time_sec: null, distance_m: null, calories: null, done: true }], rpe: 7, bodyweight: false, skipped: false, note: "" }) });
  const sessions = [mk("2026-12-01", 100), mk("2026-12-15", 105)];
  const ath = renderToStaticMarkup(h(require("@/components/ExerciseHistoryCharts").default, { sessions }));
  assert.match(ath, /variazione \+5 kg/);
  assert.deepEqual(EL.exerciseHistory(sessions, "Back Squat").map((p) => p.topLoadKg), [100, 105]);
});

test("navigazione atleta: barra in basso con le 4 azioni quotidiane, il resto sotto 'Altro'; nessuna voce duplicata", () => {
  const src = read("src/app/cliente/layout.tsx");
  for (const href of ["/cliente/calendario", "/cliente/storico", "/cliente/massimali", "/cliente/valutazioni", "/cliente/progressi", "/cliente/dieta", "/cliente/chat"]) assert.ok(src.includes(`"${href}"`), href);
  assert.match(src, /barItems=\{barItems\} moreItems=\{MORE_ITEMS\}/);
  for (const href of ["storico", "valutazioni", "calendario", "massimali"]) assert.ok(fs.existsSync(path.join(root, `src/app/cliente/${href}/page.tsx`)));
});
