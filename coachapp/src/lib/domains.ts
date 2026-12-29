// Domini di allenamento Hybridmethod: Weightlifting, Powerlifting, Ginnastica, Endurance,
// Metcon/WOD, Forza generale (palestra) e sedute Multidominio (combinazioni).
//
// Le sessioni salvate usano una stringa libera nel campo `domain` (es. "W → G · Double"):
// le lettere sono i codici qui sotto. Le schede cliente usano `activity_type`
// ("Palestra", "Metcon", "Sollevamento pesi", ...). Entrambe vengono ricondotte allo stesso
// catalogo, cosi' colori e statistiche coincidono in tutta l'app.

export type DomainKey = "forza" | "weightlifting" | "powerlifting" | "ginnastica" | "endurance" | "metcon" | "multi" | "altro";

export type DomainDef = {
  key: DomainKey;
  code: string; // lettera usata nella stringa `domain` delle sessioni
  label: string;
  hint: string;
  hex: string; // colore pieno (grafici, barre)
  // classi statiche (Tailwind non vede classi composte a runtime)
  dark: string; // card su tema scuro
  light: string; // card su tema chiaro
  chipDark: string;
  chipLight: string;
  bar: string; // barra/indicatore
};

export const DOMAINS: Record<DomainKey, DomainDef> = {
  forza: {
    key: "forza", code: "S", label: "Forza", hint: "Palestra e forza generale", hex: "#38bdf8",
    dark: "border-sky-400/40 bg-sky-500/15 text-sky-50", light: "border-sky-200 bg-sky-50 text-sky-950",
    chipDark: "bg-sky-400/20 text-sky-300", chipLight: "bg-sky-100 text-sky-700", bar: "bg-sky-400",
  },
  weightlifting: {
    key: "weightlifting", code: "W", label: "Weightlifting", hint: "Slancio, strappo e derivati", hex: "#a78bfa",
    dark: "border-violet-400/40 bg-violet-500/15 text-violet-50", light: "border-violet-200 bg-violet-50 text-violet-950",
    chipDark: "bg-violet-400/20 text-violet-300", chipLight: "bg-violet-100 text-violet-700", bar: "bg-violet-400",
  },
  powerlifting: {
    key: "powerlifting", code: "P", label: "Powerlifting", hint: "Squat, panca, stacco", hex: "#fb7185",
    dark: "border-rose-400/40 bg-rose-500/15 text-rose-50", light: "border-rose-200 bg-rose-50 text-rose-950",
    chipDark: "bg-rose-400/20 text-rose-300", chipLight: "bg-rose-100 text-rose-700", bar: "bg-rose-400",
  },
  ginnastica: {
    key: "ginnastica", code: "G", label: "Ginnastica", hint: "Skill e forza ginnica", hex: "#fbbf24",
    dark: "border-amber-400/40 bg-amber-500/15 text-amber-50", light: "border-amber-200 bg-amber-50 text-amber-950",
    chipDark: "bg-amber-400/20 text-amber-300", chipLight: "bg-amber-100 text-amber-700", bar: "bg-amber-400",
  },
  endurance: {
    key: "endurance", code: "E", label: "Endurance", hint: "Corsa, remo, bike", hex: "#22d3ee",
    dark: "border-cyan-400/40 bg-cyan-500/15 text-cyan-50", light: "border-cyan-200 bg-cyan-50 text-cyan-950",
    chipDark: "bg-cyan-400/20 text-cyan-300", chipLight: "bg-cyan-100 text-cyan-700", bar: "bg-cyan-400",
  },
  metcon: {
    key: "metcon", code: "M", label: "Metcon / WOD", hint: "Condizionamento metabolico", hex: "#e879f9",
    dark: "border-fuchsia-400/40 bg-fuchsia-500/15 text-fuchsia-50", light: "border-fuchsia-200 bg-fuchsia-50 text-fuchsia-950",
    chipDark: "bg-fuchsia-400/20 text-fuchsia-300", chipLight: "bg-fuchsia-100 text-fuchsia-700", bar: "bg-fuchsia-400",
  },
  multi: {
    key: "multi", code: "X", label: "Multidominio", hint: "Combinazione di piu' domini", hex: "#34d399",
    dark: "border-emerald-400/40 bg-emerald-500/15 text-emerald-50", light: "border-emerald-200 bg-emerald-50 text-emerald-950",
    chipDark: "bg-emerald-400/20 text-emerald-300", chipLight: "bg-emerald-100 text-emerald-700", bar: "bg-emerald-400",
  },
  altro: {
    key: "altro", code: "-", label: "Altro", hint: "Non classificato", hex: "#94a3b8",
    dark: "border-slate-500/40 bg-slate-500/15 text-slate-100", light: "border-slate-200 bg-slate-50 text-slate-900",
    chipDark: "bg-slate-400/20 text-slate-300", chipLight: "bg-slate-100 text-slate-600", bar: "bg-slate-400",
  },
};

// Ordine di presentazione (selettori, legende).
export const DOMAIN_ORDER: DomainKey[] = ["weightlifting", "powerlifting", "forza", "ginnastica", "endurance", "metcon", "multi"];

const BY_CODE: Record<string, DomainKey> = { S: "forza", W: "weightlifting", P: "powerlifting", G: "ginnastica", E: "endurance", M: "metcon" };

// Ricava i codici-dominio da una stringa tipo "W → G · Double" (formato storico) o "Weightlifting + Ginnastica".
export function domainCodes(raw: string | null | undefined): string[] {
  const text = String(raw || "");
  if (!text.trim()) return [];
  const head = text.split("·")[0];
  const out: string[] = [];
  for (const part of head.split(/→|\+|\/|,/)) {
    const t = part.trim();
    if (!t) continue;
    if (/^[SWPGEM]$/i.test(t)) { out.push(t.toUpperCase()); continue; }
    const k = domainFromActivity(t);
    if (k !== "altro" && k !== "multi") out.push(DOMAINS[k].code);
  }
  return Array.from(new Set(out));
}

// Costruisce la stringa `domain` salvata nelle sessioni, compatibile col formato storico.
export function buildDomain(codes: string[]): string {
  const uniq = Array.from(new Set(codes.filter((c) => BY_CODE[c])));
  if (uniq.length === 0) return "";
  const size = ["Single", "Double", "Triple", "Quad", "Penta", "Hexa"][uniq.length - 1] || `${uniq.length}x`;
  return `${uniq.join(" → ")} · ${size}`;
}

export function domainOfSession(raw: string | null | undefined): DomainKey {
  const codes = domainCodes(raw);
  if (codes.length === 0) return "altro";
  if (codes.length > 1) return "multi";
  return BY_CODE[codes[0]] || "altro";
}

export function domainLabelOfSession(raw: string | null | undefined): string {
  const codes = domainCodes(raw);
  if (codes.length === 0) return "Seduta";
  if (codes.length === 1) return DOMAINS[BY_CODE[codes[0]]].label;
  return codes.map((c) => DOMAINS[BY_CODE[c]].label).join(" + ");
}

// Tipo di attivita' delle schede cliente -> dominio.
export function domainFromActivity(raw: string | null | undefined): DomainKey {
  const t = String(raw || "").trim().toLowerCase();
  if (!t) return "altro";
  if (t.includes("multi")) return "multi";
  if (t.includes("power")) return "powerlifting";
  if (t.includes("sollev") || t.includes("weightlift") || t.includes("olimp")) return "weightlifting";
  if (t.includes("gin") || t.includes("gym")) return "ginnastica";
  if (t.includes("endur") || t.includes("corsa") || t.includes("run") || t.includes("cardio") || t.includes("row")) return "endurance";
  if (t.includes("metcon") || t.includes("wod") || t.includes("condiz")) return "metcon";
  if (t.includes("palestra") || t.includes("forza") || t.includes("strength")) return "forza";
  return "altro";
}
