// Icone di navigazione (SVG a tratto, colore ereditato). Chiave testuale -> icona, cosi' possono
// essere indicate dal layout server senza passare componenti ai client component.
import type { ReactNode } from "react";

const P: Record<string, ReactNode> = {
  dashboard: <><path d="M3 11.5 12 4l9 7.5" /><path d="M5.5 10v9.5h13V10" /><path d="M10 19.5v-5h4v5" /></>,
  clienti: <><circle cx="9" cy="8" r="3.2" /><path d="M3 19c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5" /><circle cx="17" cy="9" r="2.4" /><path d="M16 14c2.9 0 5 1.8 5 4.6" /></>,
  gruppi: <><circle cx="8" cy="9" r="2.8" /><circle cx="16.5" cy="9" r="2.8" /><path d="M2.5 19c0-3 2.4-5 5.5-5s5.5 2 5.5 5" /><path d="M14 14.3c.8-.2 1.6-.3 2.5-.3 3 0 5 2 5 5" /></>,
  programmi: <><path d="m12 3 9 4.5-9 4.5-9-4.5L12 3Z" /><path d="m3 12 9 4.5 9-4.5" /><path d="m3 16.5 9 4.5 9-4.5" /></>,
  calendario: <><rect x="3.5" y="5" width="17" height="15" rx="2.5" /><path d="M8 3v4M16 3v4M3.5 10h17" /></>,
  programmazione: <><rect x="3.5" y="4" width="17" height="16" rx="2.5" /><path d="M3.5 9h17M9 9v11" /><path d="M13 13h4M13 16.5h3" /></>,
  vetrina: <><path d="M4 9.5 5.5 4h13L20 9.5" /><path d="M4 9.5c0 1.4 1.1 2.5 2.5 2.5S9 10.9 9 9.5c0 1.4 1.1 2.5 3 2.5s3-1.1 3-2.5c0 1.4 1.1 2.5 2.5 2.5S20 10.9 20 9.5" /><path d="M5.5 12v8h13v-8" /></>,
  finanza: <><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></>,
  messaggi: <><path d="M4 5.5h16v11H9.5L5 20v-3.5H4v-11Z" /></>,
  esci: <><path d="M10 4H5.5v16H10" /><path d="M15 8.5 19 12l-4 3.5M19 12H9.5" /></>,
};

export function NavIcon({ name, className = "h-5 w-5" }: { name: string; className?: string }) {
  const body = P[name];
  if (!body) return null;
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      {body}
    </svg>
  );
}

export function HybridMark({ className = "h-9 w-9" }: { className?: string }) {
  // Marchio Hybridmethod gia' presente nel progetto (public/logo-mark.svg).
  // eslint-disable-next-line @next/next/no-img-element
  return <img src="/logo-mark.svg" alt="" className={className} />;
}
