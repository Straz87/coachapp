"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

const GOALS = [
  "Perdere peso",
  "Aumentare massa muscolare",
  "Migliorare la forma fisica generale",
  "Performance sportiva",
  "Tornare in forma dopo un infortunio",
];

const LEVELS = ["Principiante", "Intermedio", "Avanzato"];

const DAYS_OPTIONS = [1, 2, 3, 4, 5, 6];
const DURATION_OPTIONS = [30, 45, 60, 75, 90];
const SEXES = [
  { value: "F", label: "Femmina" },
  { value: "M", label: "Maschio" },
  { value: "Altro", label: "Altro" },
];

// Popup facoltativo che compare una sola volta sulla home del cliente per
// raccogliere i suoi dati: contatti, salute, obiettivo, livello,
// disponibilita e misure, cosi il trainer sa subito chi ha davanti. Si puo
// saltare con "Piu tardi" e il banner permette di riaprirlo. Usa il flag
// induction_onboarded sulla tabella clients.
export default function InductionPopup({ clientId, onDone, forceOpen }: { clientId: string; onDone: () => void; forceOpen?: boolean }) {
  const supabase = createClient();
  const [visible, setVisible] = useState(false);
  const [goal, setGoal] = useState("");
  const [experience, setExperience] = useState("");
  const [daysPerWeek, setDaysPerWeek] = useState("");
  const [sessionDuration, setSessionDuration] = useState("");
  const [availabilityNotes, setAvailabilityNotes] = useState("");
  const [secondaryGoals, setSecondaryGoals] = useState("");
  const [equipment, setEquipment] = useState("");
  const [preferences, setPreferences] = useState("");
  const [dislikes, setDislikes] = useState("");
  const [progressionNotes, setProgressionNotes] = useState("");
  const [recoveryNotes, setRecoveryNotes] = useState("");
  const [error, setError] = useState("");
  const [limitations, setLimitations] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [sex, setSex] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [heightCm, setHeightCm] = useState("");
  const [weightKg, setWeightKg] = useState("");
  const [sportsBackground, setSportsBackground] = useState("");
  const [phone, setPhone] = useState("");
  const [city, setCity] = useState("");
  const [taxCode, setTaxCode] = useState("");
  const [health, setHealth] = useState("");

  useEffect(() => {
    if (forceOpen) {
      setVisible(true);
      return;
    }
    let isMounted = true;
    async function load() {
      const { data: client } = await supabase
        .from("clients")
        .select("induction_onboarded")
        .eq("id", clientId)
        .maybeSingle();

      if (!isMounted) return;
      if (client?.induction_onboarded) {
        onDone();
        return;
      }
      setVisible(true);
    }
    load();
    return () => {
      isMounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId, forceOpen]);

  async function handleSkip() {
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/cliente/induction", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ skip: true }),
      });
      if (!response.ok) throw new Error("Non è stato possibile aggiornare lo stato del questionario.");
      setVisible(false);
      onDone();
    } catch {
      setError("Salvataggio non riuscito. Riprova.");
    } finally {
      setSaving(false);
    }
  }

  async function handleSave() {
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/cliente/induction", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          goal,
          experience,
          daysPerWeek,
          sessionDuration,
          availabilityNotes,
          secondaryGoals,
          equipment,
          preferences,
          dislikes,
          progressionNotes,
          recoveryNotes,
          limitations,
          sex,
          birthDate,
          heightCm,
          weightKg,
          sportsBackground,
          notes,
          phone,
          city,
          taxCode,
          health,
        }),
      });
      if (!response.ok) throw new Error("Non è stato possibile salvare le risposte.");
      setVisible(false);
      onDone();
    } catch {
      setError("Salvataggio non riuscito. Riprova.");
    } finally {
      setSaving(false);
    }
  }

  if (!visible) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-sm bg-white rounded-2xl flex flex-col max-h-[85vh]">
        <div className="p-5 pb-3 border-b border-gray-100 shrink-0">
          <h2 className="font-semibold">Benvenuto! Due minuti per conoscerci</h2>
          <p className="text-xs text-gray-400 mt-1">
            Facoltativo: rispondi cosi il tuo trainer puo seguirti al meglio. Puoi anche completarlo dopo.
          </p>
        </div>
        <div className="p-5 py-3 overflow-y-auto space-y-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">I tuoi dati</p>
          <div className="flex gap-3">
            <div className="flex-1">
              <label className="text-sm text-gray-600 block mb-1">Telefono</label>
              <input type="tel" className="input w-full" placeholder="Es. 333 1234567" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </div>
            <div className="flex-1">
              <label className="text-sm text-gray-600 block mb-1">Citta</label>
              <input type="text" className="input w-full" placeholder="Es. Milano" value={city} onChange={(e) => setCity(e.target.value)} />
            </div>
          </div>
          <div>
            <label className="text-sm text-gray-600 block mb-1">Codice fiscale (per la fatturazione)</label>
            <input type="text" className="input w-full uppercase" maxLength={16} value={taxCode} onChange={(e) => setTaxCode(e.target.value.toUpperCase())} />
          </div>
          <div>
            <label className="text-sm text-gray-600 block mb-1">Sesso</label>
            <div className="flex gap-2">
              {SEXES.map((s) => <button key={s.value} type="button" onClick={() => setSex(s.value)} className={`flex-1 text-xs py-2 rounded-lg border ${sex === s.value ? "bg-black text-white border-black" : "border-gray-200 text-gray-600"}`}>{s.label}</button>)}
            </div>
          </div>
          <div className="flex gap-3">
            <div className="flex-1">
              <label className="text-sm text-gray-600 block mb-1">Data di nascita</label>
              <input type="date" className="input w-full" value={birthDate} onChange={(e) => setBirthDate(e.target.value)} />
            </div>
            <div className="flex-1">
              <label className="text-sm text-gray-600 block mb-1">Altezza (cm)</label>
              <input type="number" className="input w-full" placeholder="Es. 175" value={heightCm} onChange={(e) => setHeightCm(e.target.value)} />
            </div>
            <div className="flex-1">
              <label className="text-sm text-gray-600 block mb-1">Peso (kg)</label>
              <input type="number" className="input w-full" placeholder="Es. 72" value={weightKg} onChange={(e) => setWeightKg(e.target.value)} />
            </div>
          </div>

          <p className="text-xs font-semibold uppercase tracking-wide text-gray-400 pt-2">Salute</p>
          <p className="-mt-3 text-xs text-gray-400">Facoltativo: indica solo ciò che è utile per svolgere l’allenamento in sicurezza. Per valutazioni mediche rivolgiti a un professionista sanitario.</p>
          <div>
            <label className="text-sm text-gray-600 block mb-1">Infortuni o limitazioni fisiche</label>
            <textarea className="input w-full" rows={2} placeholder="Es. dolore alla spalla destra, nessuno..." value={limitations} onChange={(e) => setLimitations(e.target.value)} />
          </div>
          <div>
            <label className="text-sm text-gray-600 block mb-1">Patologie, farmaci o allergie</label>
            <textarea className="input w-full" rows={2} placeholder="Es. ipertensione, nessuna..." value={health} onChange={(e) => setHealth(e.target.value)} />
          </div>

          <p className="text-xs font-semibold uppercase tracking-wide text-gray-400 pt-2">Obiettivi ed esperienza</p>
          <div>
            <label className="text-sm text-gray-600 block mb-1">Qual e il tuo obiettivo principale?</label>
            <select className="input w-full" value={goal} onChange={(e) => setGoal(e.target.value)}>
              <option value="">Seleziona...</option>
              {GOALS.map((g) => <option key={g} value={g}>{g}</option>)}
            </select>
          </div>
          <div>
            <label className="text-sm text-gray-600 block mb-1">Livello di esperienza</label>
            <div className="flex gap-2">
              {LEVELS.map((lvl) => <button key={lvl} type="button" onClick={() => setExperience(lvl)} className={"flex-1 text-xs py-2 rounded-lg border " + (experience === lvl ? "border-black bg-black text-white" : "border-gray-200 text-gray-600")}>{lvl}</button>)}
            </div>
          </div>
          <div>
            <label className="text-sm text-gray-600 block mb-1">Quanti giorni a settimana puoi allenarti?</label>
            <select className="input w-full" value={daysPerWeek} onChange={(e) => setDaysPerWeek(e.target.value)}>
              <option value="">Seleziona...</option>
              {DAYS_OPTIONS.map((d) => <option key={d} value={d}>{d} giorni</option>)}
            </select>
          </div>
          <div>
            <label className="text-sm text-gray-600 block mb-1">Quanto tempo hai per ogni allenamento?</label>
            <select className="input w-full" value={sessionDuration} onChange={(e) => setSessionDuration(e.target.value)}>
              <option value="">Seleziona...</option>
              {DURATION_OPTIONS.map((minutes) => <option key={minutes} value={minutes}>{minutes} minuti</option>)}
            </select>
          </div>
          <div>
            <label className="text-sm text-gray-600 block mb-1">Giorni e orari preferiti</label>
            <input type="text" className="input w-full" placeholder="Es. lunedì e giovedì dopo le 18" value={availabilityNotes} onChange={(e) => setAvailabilityNotes(e.target.value)} />
          </div>
          <div>
            <label className="text-sm text-gray-600 block mb-1">Sport praticati in passato</label>
            <input type="text" className="input w-full" placeholder="Es. calcio, nuoto, palestra..." value={sportsBackground} onChange={(e) => setSportsBackground(e.target.value)} />
          </div>
          <div>
            <label className="text-sm text-gray-600 block mb-1">Obiettivi secondari (facoltativo)</label>
            <input type="text" className="input w-full" placeholder="Es. migliorare la mobilità" value={secondaryGoals} onChange={(e) => setSecondaryGoals(e.target.value)} />
          </div>
          <div>
            <label className="text-sm text-gray-600 block mb-1">Attrezzatura che hai a disposizione</label>
            <textarea className="input w-full" rows={2} placeholder="Es. manubri, elastici, bilanciere; oppure nessuna" value={equipment} onChange={(e) => setEquipment(e.target.value)} />
          </div>
          <div>
            <label className="text-sm text-gray-600 block mb-1">Attività o esercizi che preferisci</label>
            <input type="text" className="input w-full" value={preferences} onChange={(e) => setPreferences(e.target.value)} />
          </div>
          <div>
            <label className="text-sm text-gray-600 block mb-1">Attività o esercizi che preferisci evitare</label>
            <input type="text" className="input w-full" value={dislikes} onChange={(e) => setDislikes(e.target.value)} />
          </div>
          <div>
            <label className="text-sm text-gray-600 block mb-1">Come preferisci progredire?</label>
            <input type="text" className="input w-full" placeholder="Es. aumentare gradualmente i carichi" value={progressionNotes} onChange={(e) => setProgressionNotes(e.target.value)} />
          </div>
          <div>
            <label className="text-sm text-gray-600 block mb-1">Cosa aiuta il tuo recupero o va considerato nella programmazione?</label>
            <input type="text" className="input w-full" placeholder="Facoltativo" value={recoveryNotes} onChange={(e) => setRecoveryNotes(e.target.value)} />
          </div>
          <div>
            <label className="text-sm text-gray-600 block mb-1">Altro che vorresti farci sapere</label>
            <textarea className="input w-full" rows={2} placeholder="Altre informazioni utili al tuo trainer" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </div>
        <div className="p-5 pt-3 border-t border-gray-100 flex gap-2 shrink-0">
          {error && <p role="alert" className="absolute bottom-20 left-5 right-5 rounded-lg bg-red-50 p-2 text-xs text-red-700">{error}</p>}
          <button onClick={handleSkip} disabled={saving} className="btn-secondary flex-1">{forceOpen ? "Chiudi" : "Piu tardi"}</button>
          <button onClick={handleSave} disabled={saving} className="btn-primary flex-1">{saving ? "Invio..." : "Invia al trainer"}</button>
        </div>
      </div>
    </div>
  );
}
