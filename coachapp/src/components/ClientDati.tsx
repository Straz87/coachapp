"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

type Dati = {
  induction_onboarded: boolean | null;
  induction_updated_at: string | null;
  induction_phone: string | null;
  induction_city: string | null;
  induction_tax_code: string | null;
  induction_sex: string | null;
  induction_birth_date: string | null;
  induction_height_cm: number | null;
  induction_weight_kg: number | null;
  induction_limitations: string | null;
  induction_health: string | null;
  induction_goal: string | null;
  induction_secondary_goals: string | null;
  induction_experience: string | null;
  induction_days_per_week: number | null;
  induction_session_duration_minutes: number | null;
  induction_availability_notes: string | null;
  induction_sports_background: string | null;
  induction_equipment: string | null;
  induction_preferences: string | null;
  induction_dislikes: string | null;
  induction_progression_notes: string | null;
  induction_recovery_notes: string | null;
  induction_notes: string | null;
};

const FIELDS = "induction_onboarded, induction_updated_at, induction_phone, induction_city, induction_tax_code, induction_sex, induction_birth_date, induction_height_cm, induction_weight_kg, induction_limitations, induction_health, induction_goal, induction_secondary_goals, induction_experience, induction_days_per_week, induction_session_duration_minutes, induction_availability_notes, induction_sports_background, induction_equipment, induction_preferences, induction_dislikes, induction_progression_notes, induction_recovery_notes, induction_notes";

function displayDate(value: string | null) {
  if (!value) return null;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00`) : new Date(value);
  return date.toLocaleDateString("it-IT", { day: "numeric", month: "long", year: "numeric" });
}

export default function ClientDati({ clientId, email }: { clientId: string; email?: string | null }) {
  const supabase = createClient();
  const [d, setD] = useState<Dati | null>(null);
  const [draft, setDraft] = useState<Dati | null>(null);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    (async () => {
      const { data } = await supabase.from("clients").select(FIELDS).eq("id", clientId).maybeSingle();
      if (active && data) setD(data as Dati);
    })();
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId]);

  useEffect(() => {
    if (d) setDraft(d);
  }, [d]);

  if (!d || !draft) return null;

  const rows: { title: string; items: [string, string | null | undefined][] }[] = [
    { title: "Dati personali", items: [
      ["Email", email && email.endsWith("@invito.hybridmethod.app") ? "In attesa di iscrizione" : email],
      ["Telefono", d.induction_phone], ["Città", d.induction_city], ["Codice fiscale", d.induction_tax_code],
      ["Sesso", d.induction_sex], ["Data di nascita", displayDate(d.induction_birth_date)],
      ["Altezza", d.induction_height_cm ? `${d.induction_height_cm} cm` : null], ["Peso", d.induction_weight_kg ? `${d.induction_weight_kg} kg` : null],
    ] },
    { title: "Obiettivi ed esperienza", items: [
      ["Obiettivo principale", d.induction_goal], ["Obiettivi secondari", d.induction_secondary_goals],
      ["Esperienza", d.induction_experience], ["Sport praticati", d.induction_sports_background],
    ] },
    { title: "Disponibilità", items: [
      ["Giorni a settimana", d.induction_days_per_week ? String(d.induction_days_per_week) : null],
      ["Durata sessione", d.induction_session_duration_minutes ? `${d.induction_session_duration_minutes} minuti` : null],
      ["Giorni e orari", d.induction_availability_notes],
    ] },
    { title: "Programmazione", items: [
      ["Attrezzatura", d.induction_equipment], ["Attività preferite", d.induction_preferences],
      ["Attività da evitare", d.induction_dislikes], ["Progressione", d.induction_progression_notes],
      ["Recupero", d.induction_recovery_notes], ["Altre note", d.induction_notes],
    ] },
    { title: "Salute — visibile solo al trainer", items: [
      ["Infortuni e limitazioni", d.induction_limitations], ["Patologie, farmaci o allergie", d.induction_health],
    ] },
  ];
  const hasAnswers = rows.some((section) => section.items.some(([label, value]) => label !== "Email" && !!value));
  const completionLabel = !d.induction_onboarded
    ? "Questionario non ancora compilato"
    : d.induction_updated_at || hasAnswers
    ? "Questionario compilato"
    : "Questionario saltato o completato senza risposte";

  const set = (key: keyof Dati, value: string) => setDraft((old) => old ? ({ ...old, [key]: value } as Dati) : old);

  async function saveProfile(event: React.FormEvent) {
    event.preventDefault();
    const current = draft;
    if (!current) return;
    setSaving(true);
    setMessage("");
    const updatedAt = new Date().toISOString();
    const values = {
      induction_phone: current.induction_phone || null,
      induction_city: current.induction_city || null,
      induction_tax_code: current.induction_tax_code || null,
      induction_sex: current.induction_sex || null,
      induction_birth_date: current.induction_birth_date || null,
      induction_height_cm: current.induction_height_cm ? Number(current.induction_height_cm) : null,
      induction_weight_kg: current.induction_weight_kg ? Number(current.induction_weight_kg) : null,
      induction_limitations: current.induction_limitations || null,
      induction_health: current.induction_health || null,
      induction_goal: current.induction_goal || null,
      induction_secondary_goals: current.induction_secondary_goals || null,
      induction_experience: current.induction_experience || null,
      induction_days_per_week: current.induction_days_per_week ? Number(current.induction_days_per_week) : null,
      induction_session_duration_minutes: current.induction_session_duration_minutes ? Number(current.induction_session_duration_minutes) : null,
      induction_availability_notes: current.induction_availability_notes || null,
      induction_sports_background: current.induction_sports_background || null,
      induction_equipment: current.induction_equipment || null,
      induction_preferences: current.induction_preferences || null,
      induction_dislikes: current.induction_dislikes || null,
      induction_progression_notes: current.induction_progression_notes || null,
      induction_recovery_notes: current.induction_recovery_notes || null,
      induction_notes: current.induction_notes || null,
      induction_onboarded: true,
      induction_updated_at: updatedAt,
    };
    const { error } = await supabase.from("clients").update(values).eq("id", clientId);
    setSaving(false);
    if (error) {
      setMessage("Non sono riuscito a salvare. Riprova.");
      return;
    }
    setD({ ...current, ...values });
    setEditing(false);
    setMessage("Profilo aggiornato.");
  }

  return (
    <section className="card space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">Profilo iniziale</h2>
          <p className="text-xs text-gray-500 mt-1">
            {completionLabel}
            {d.induction_updated_at ? ` · aggiornato il ${displayDate(d.induction_updated_at)}` : d.induction_onboarded ? " · data non disponibile" : ""}
          </p>
        </div>
        <button type="button" className="btn-secondary text-sm" onClick={() => { setMessage(""); setDraft(d); setEditing((value) => !value); }}>
          {editing ? "Annulla" : "Modifica profilo"}
        </button>
      </div>

      {editing ? (
        <form onSubmit={saveProfile} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm">Obiettivo principale<input className="input mt-1" value={draft.induction_goal || ""} onChange={(e) => set("induction_goal", e.target.value)} /></label>
            <label className="text-sm">Obiettivi secondari<input className="input mt-1" value={draft.induction_secondary_goals || ""} onChange={(e) => set("induction_secondary_goals", e.target.value)} /></label>
            <label className="text-sm">Esperienza<input className="input mt-1" value={draft.induction_experience || ""} onChange={(e) => set("induction_experience", e.target.value)} /></label>
            <label className="text-sm">Sport praticati<input className="input mt-1" value={draft.induction_sports_background || ""} onChange={(e) => set("induction_sports_background", e.target.value)} /></label>
            <label className="text-sm">Giorni a settimana<input type="number" min="1" max="7" className="input mt-1" value={draft.induction_days_per_week ?? ""} onChange={(e) => set("induction_days_per_week", e.target.value)} /></label>
            <label className="text-sm">Durata sessione (minuti)<input type="number" min="15" max="240" step="5" className="input mt-1" value={draft.induction_session_duration_minutes ?? ""} onChange={(e) => set("induction_session_duration_minutes", e.target.value)} /></label>
            <label className="text-sm sm:col-span-2">Giorni e orari disponibili<input className="input mt-1" value={draft.induction_availability_notes || ""} onChange={(e) => set("induction_availability_notes", e.target.value)} /></label>
            <label className="text-sm sm:col-span-2">Attrezzatura disponibile<textarea rows={2} className="input mt-1" value={draft.induction_equipment || ""} onChange={(e) => set("induction_equipment", e.target.value)} /></label>
            <label className="text-sm">Attività preferite<input className="input mt-1" value={draft.induction_preferences || ""} onChange={(e) => set("induction_preferences", e.target.value)} /></label>
            <label className="text-sm">Attività da evitare<input className="input mt-1" value={draft.induction_dislikes || ""} onChange={(e) => set("induction_dislikes", e.target.value)} /></label>
            <label className="text-sm">Progressione<textarea rows={2} className="input mt-1" value={draft.induction_progression_notes || ""} onChange={(e) => set("induction_progression_notes", e.target.value)} /></label>
            <label className="text-sm">Recupero<textarea rows={2} className="input mt-1" value={draft.induction_recovery_notes || ""} onChange={(e) => set("induction_recovery_notes", e.target.value)} /></label>
            <label className="text-sm sm:col-span-2">Altre note<textarea rows={2} className="input mt-1" value={draft.induction_notes || ""} onChange={(e) => set("induction_notes", e.target.value)} /></label>
          </div>
          <details className="rounded-xl border border-gray-200 p-3">
            <summary className="cursor-pointer text-sm font-medium">Dati personali e salute</summary>
            <p className="text-xs text-gray-500 mt-2">Modifica solo le informazioni necessarie; i dati sanitari restano facoltativi.</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="text-sm">Telefono<input className="input mt-1" value={draft.induction_phone || ""} onChange={(e) => set("induction_phone", e.target.value)} /></label>
              <label className="text-sm">Città<input className="input mt-1" value={draft.induction_city || ""} onChange={(e) => set("induction_city", e.target.value)} /></label>
              <label className="text-sm">Codice fiscale<input className="input mt-1" value={draft.induction_tax_code || ""} onChange={(e) => set("induction_tax_code", e.target.value.toUpperCase())} /></label>
              <label className="text-sm">Sesso<input className="input mt-1" value={draft.induction_sex || ""} onChange={(e) => set("induction_sex", e.target.value)} /></label>
              <label className="text-sm">Data di nascita<input type="date" className="input mt-1" value={draft.induction_birth_date || ""} onChange={(e) => set("induction_birth_date", e.target.value)} /></label>
              <label className="text-sm">Altezza (cm)<input type="number" className="input mt-1" value={draft.induction_height_cm ?? ""} onChange={(e) => set("induction_height_cm", e.target.value)} /></label>
              <label className="text-sm">Peso (kg)<input type="number" className="input mt-1" value={draft.induction_weight_kg ?? ""} onChange={(e) => set("induction_weight_kg", e.target.value)} /></label>
              <label className="text-sm">Infortuni o limitazioni<textarea rows={2} className="input mt-1" value={draft.induction_limitations || ""} onChange={(e) => set("induction_limitations", e.target.value)} /></label>
              <label className="text-sm sm:col-span-2">Patologie, farmaci o allergie<textarea rows={2} className="input mt-1" value={draft.induction_health || ""} onChange={(e) => set("induction_health", e.target.value)} /></label>
            </div>
          </details>
          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" disabled={saving} className="btn-primary">{saving ? "Salvataggio…" : "Salva profilo"}</button>
            {message && <span role="status" className="text-sm text-gray-600">{message}</span>}
          </div>
        </form>
      ) : (
        <>
          {!d.induction_onboarded && <p className="text-sm text-gray-500">Il cliente non ha ancora compilato il questionario di benvenuto.</p>}
          {d.induction_onboarded && !hasAnswers && <p className="text-sm text-gray-500">Il cliente ha saltato il questionario o non ha inserito risposte.</p>}
          {rows.map((section) => {
            const filled = section.items.filter(([, value]) => !!value);
            if (!filled.length) return null;
            return <div key={section.title}>
              <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-gray-400">{section.title}</p>
              <dl className="space-y-1 text-sm">
                {filled.map(([label, value]) => <div key={label} className="flex justify-between gap-4"><dt className="text-gray-500">{label}</dt><dd className="max-w-[65%] break-words text-right text-gray-800">{value}</dd></div>)}
              </dl>
            </div>;
          })}
          {message && <p role="status" className="text-sm text-gray-600">{message}</p>}
        </>
      )}
    </section>
  );
}
