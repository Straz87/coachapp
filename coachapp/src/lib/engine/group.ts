// Profilo di GRUPPO per la generazione: la struttura della seduta e' condivisa, quindi si usa il vincolo piu' prudente tra i membri;
// carichi, risultati e progressi restano individuali (le percentuali si risolvono sul 1RM di ciascun atleta).
// Nessun dato di un atleta viene attribuito a un altro: i massimali non si fondono, si conta solo chi li ha.

import { buildAthleteProfile, type AthleteProfile, type HistoryInput, type MaxInput, type Questionnaire, type Field, type RecordedMax } from "@/lib/engine/profile";
import type { Level } from "@/lib/engine/method";
import { movementById, type EquipmentTag } from "@/lib/engine/taxonomy";

export type GroupMemberInput = { id: string; name: string; questionnaire: Questionnaire | null; maxes: MaxInput[]; history: HistoryInput[] };

const LEVEL_ORDER: Level[] = ["beginner", "intermediate", "advanced"];

export function buildGroupProfile(members: GroupMemberInput[], todayIso: string): { profile: AthleteProfile; memberNames: string[]; membersWithoutMax: { name: string; movements: string[] }[] } {
  if (!members.length) throw new Error("empty_group");
  const ps = members.map((m) => ({ m, p: buildAthleteProfile({ questionnaire: m.questionnaire, maxes: m.maxes, history: m.history, todayIso }) }));
  const assumptions: string[] = [];
  const missing: string[] = [];

  // Livello: il piu' basso tra i dichiarati (la seduta deve essere sostenibile per tutti).
  const lv = ps.map((x) => x.p.level.value).filter((x): x is Level => !!x);
  const level: Field<Level> = lv.length ? { status: "declared", value: lv.sort((a, b) => LEVEL_ORDER.indexOf(a) - LEVEL_ORDER.indexOf(b))[0] } : { status: "missing", value: null };
  if (ps.some((x) => !x.p.level.value)) { missing.push("Livello di alcuni atleti"); assumptions.push("Livello non dichiarato per alcuni atleti: si usa il piu' basso tra quelli dichiarati."); }
  if (!lv.length) assumptions.push("Nessun livello dichiarato nel gruppo: intensita' prudente (principiante).");

  // Attrezzatura: solo cio' che hanno TUTTI quelli che l'hanno dichiarata.
  const declaredEq = ps.map((x) => x.p.equipment.value).filter((x): x is EquipmentTag[] => !!x);
  const eqAll = declaredEq.length ? declaredEq.reduce((a, b) => a.filter((t) => b.includes(t))) : [];
  const equipment: Field<EquipmentTag[]> = declaredEq.length ? { status: "declared", value: eqAll } : { status: "missing", value: null };
  if (!declaredEq.length) { missing.push("Attrezzatura"); assumptions.push("Attrezzatura non indicata: solo corpo libero e corsa."); }
  else if (declaredEq.length < ps.length) assumptions.push("Attrezzatura dichiarata solo da alcuni atleti: si usa quella comune a chi l'ha indicata.");

  const mins = ps.map((x) => x.p.minutesPerSession.value).filter((x): x is number => x != null);
  const minutesPerSession: Field<number> = mins.length ? { status: "declared", value: Math.min(...mins) } : { status: "missing", value: null };
  if (!mins.length) assumptions.push("Durata non indicata: seduta da 60 minuti.");

  // Massimali: per movimento si prescrive in % se almeno meta' del gruppo ha un 1RM registrato; kg = mediana (serve solo come presenza).
  const byMov = new Map<string, number[]>();
  for (const { p } of ps) for (const mx of p.maxes.value ?? []) if (mx.movementId) (byMov.get(mx.movementId) || byMov.set(mx.movementId, []).get(mx.movementId)!).push(mx.kg);
  const groupMaxes: RecordedMax[] = [];
  for (const [id, kgs] of byMov) if (kgs.length >= Math.ceil(members.length / 2)) {
    const sorted = [...kgs].sort((a, b) => a - b);
    groupMaxes.push({ movementId: id, name: movementById(id)?.name ?? id, kg: sorted[Math.floor(sorted.length / 2)], recordedAt: todayIso });
  }
  const maxes: Field<RecordedMax[]> = groupMaxes.length ? { status: "recorded", value: groupMaxes } : { status: "missing", value: null };
  if (!groupMaxes.length) assumptions.push("Meno della meta' del gruppo ha massimali registrati: intensita' in RPE, senza percentuali.");

  const membersWithoutMax = ps
    .map(({ m, p }) => ({ name: m.name, movements: groupMaxes.filter((g) => !(p.maxes.value ?? []).some((x) => x.movementId === g.movementId)).map((g) => g.name) }))
    .filter((x) => x.movements.length > 0);

  const profile: AthleteProfile = {
    goals: { status: "missing", value: null }, secondaryGoals: { status: "missing", value: null },
    level, sportsBackground: { status: "missing", value: null },
    daysPerWeek: { status: "missing", value: null }, minutesPerSession, availableDays: { status: "missing", value: null },
    equipment, preferred: { status: "missing", value: null },
    // Movimenti da evitare: unione (se uno atleta li esclude, la struttura condivisa li evita).
    disliked: (() => { const u = Array.from(new Set(ps.flatMap((x) => x.p.disliked.value ?? []))); return u.length ? { status: "declared" as const, value: u } : { status: "missing" as const, value: null }; })(),
    maxes, tests: { status: "missing", value: null },
    history: { completedSessions: 0, weeksObserved: 0, recordedFrequencyPerWeek: null, lastCompletedOn: null, avgFatigue: null, fatigueSamples: 0, status: "missing" },
    assessments: { status: "missing", count: 0, lastOn: null, hasInitial: false, coveredAreas: [], missingAreas: [], dueRetests: [] },
    hasLimitationsNote: ps.some((x) => x.p.hasLimitationsNote),
    missing, assumptions,
  };
  return { profile, memberNames: members.map((m) => m.name), membersWithoutMax };
}
