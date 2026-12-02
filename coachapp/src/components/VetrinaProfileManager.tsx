"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

type Testimonial = { name: string; text: string };

// Foto, testo di presentazione e testimonianze mostrati nella vetrina
// pubblica. La foto viene caricata direttamente dal browser del trainer
// (bucket "progress-photos", cartella "vetrina/"), cosi arriva al server
// alla qualita' originale, senza ricompressioni intermedie.
export default function VetrinaProfileManager({
  trainerId,
  initialBio,
  initialPhotoUrl,
  initialTestimonials,
}: {
  trainerId: string;
  initialBio: string | null;
  initialPhotoUrl: string | null;
  initialTestimonials?: Testimonial[] | null;
}) {
  const supabase = createClient();
  const [bio, setBio] = useState(initialBio || "");
  const [photoUrl, setPhotoUrl] = useState(initialPhotoUrl);
  const [testimonials, setTestimonials] = useState<Testimonial[]>(
    Array.isArray(initialTestimonials) ? initialTestimonials : []
  );
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0] || null;
    setFile(f);
    setPreview(f ? URL.createObjectURL(f) : null);
  }

  function updateTestimonial(i: number, patch: Partial<Testimonial>) {
    setTestimonials((list) => list.map((t, idx) => (idx === i ? { ...t, ...patch } : t)));
  }

  async function handleSave() {
    setSaving(true);
    setError(null);
    try {
      let nextPhotoUrl = photoUrl;

      if (file) {
        const path = "vetrina/" + trainerId + "/hero-" + Date.now() + "-" + file.name;
        const { error: uploadError } = await supabase.storage.from("progress-photos").upload(path, file);
        if (uploadError) {
          setError("Errore nel caricamento della foto: " + uploadError.message);
          setSaving(false);
          return;
        }
        const { data: publicUrlData } = supabase.storage.from("progress-photos").getPublicUrl(path);
        nextPhotoUrl = publicUrlData.publicUrl;
      }

      const res = await fetch("/api/trainer/vetrina-profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bio, photoUrl: nextPhotoUrl, testimonials }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Errore nel salvataggio");
      } else {
        setPhotoUrl(nextPhotoUrl);
        setFile(null);
        setTestimonials((list) => list.filter((t) => t.text.trim().length > 0));
        setSaved(true);
        setTimeout(() => setSaved(false), 2000);
      }
    } catch {
      setError("Errore di rete, riprova");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="card space-y-3 mb-6">
      <h3 className="font-semibold text-sm">Foto e presentazione in vetrina</h3>
      <p className="text-xs text-gray-400">
        Compaiono nella tua pagina vetrina pubblica, quella che condividi nella bio.
      </p>

      <div className="flex items-center gap-4">
        <div className="w-20 h-20 rounded-lg overflow-hidden bg-gray-100 shrink-0">
          {(preview || photoUrl) && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={preview || photoUrl || ""} alt="" className="w-full h-full object-cover" />
          )}
        </div>
        <div>
          <label className="btn-secondary text-sm cursor-pointer inline-block">
            Scegli foto
            <input type="file" accept="image/*" className="hidden" onChange={handleFileChange} />
          </label>
          <p className="text-xs text-gray-400 mt-1">Meglio orizzontale, es. mentre ti alleni.</p>
        </div>
      </div>

      <div>
        <label className="text-xs font-medium text-gray-500">Testo di presentazione</label>
        <textarea
          className="input mt-1 text-sm"
          rows={3}
          value={bio}
          onChange={(e) => setBio(e.target.value)}
          placeholder="Ciao, sono... Ti alleno con..."
        />
      </div>

      <div className="pt-2 border-t border-gray-100">
        <label className="text-xs font-medium text-gray-500">Testimonianze dei clienti</label>
        <p className="text-xs text-gray-400 mt-1">
          Inserisci solo frasi che i clienti ti hanno scritto davvero, con il loro permesso. Se non ne hai, la sezione resta nascosta.
        </p>

        <div className="space-y-3 mt-3">
          {testimonials.map((t, i) => (
            <div key={i} className="rounded-lg border border-gray-200 p-3 space-y-2">
              <textarea
                className="input text-sm"
                rows={2}
                maxLength={300}
                value={t.text}
                onChange={(e) => updateTestimonial(i, { text: e.target.value })}
                placeholder="Cosa ti ha scritto il cliente"
              />
              <div className="flex items-center gap-2">
                <input
                  className="input text-sm flex-1"
                  maxLength={60}
                  value={t.name}
                  onChange={(e) => updateTestimonial(i, { name: e.target.value })}
                  placeholder="Nome (es. Valerio)"
                />
                <button
                  type="button"
                  onClick={() => setTestimonials((list) => list.filter((_, idx) => idx !== i))}
                  className="text-xs text-red-600 px-2 py-1"
                >
                  Elimina
                </button>
              </div>
            </div>
          ))}
        </div>

        {testimonials.length < 10 && (
          <button
            type="button"
            onClick={() => setTestimonials((list) => [...list, { name: "", text: "" }])}
            className="btn-secondary text-sm mt-3"
          >
            + Aggiungi testimonianza
          </button>
        )}
      </div>

      {error && <p className="text-xs text-red-600">{error}</p>}

      <div className="flex items-center gap-3">
        <button onClick={handleSave} disabled={saving} className="btn-primary text-sm">
          {saving ? "Salvataggio…" : "Salva"}
        </button>
        {saved && <span className="text-green-600 text-sm">Salvato ✓</span>}
      </div>
    </div>
  );
}
