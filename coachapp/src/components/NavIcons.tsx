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
  oggi: <><circle cx="12" cy="12" r="8.5" /><path d="m10 8.5 5.5 3.5-5.5 3.5v-7Z" /></>,
  progressi: <><path d="M3.5 17.5 9 12l3.5 3.5L20.5 7" /><path d="M15 7h5.5v5.5" /></>,
  storico: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
  massimali: <><path d="M7 4h10v4.5a5 5 0 0 1-10 0V4Z" /><path d="M7 6H4v1.5A3 3 0 0 0 7 10.5M17 6h3v1.5a3 3 0 0 1-3 3" /><path d="M12 13.5V17M8.5 20h7M10 17h4" /></>,
  valutazioni: <><rect x="5" y="4" width="14" height="17" rx="2.5" /><path d="M9 4V3h6v1M9 11l2 2 4-4M9 17h6" /></>,
  dieta: <><path d="M12 7c-1.5-2-5-2-6 1-1 3.2 1 8.5 4 10 1 .5 1.5.5 2 .3.5.2 1 .2 2-.3 3-1.5 5-6.8 4-10-1-3-4.5-3-6-1Z" /><path d="M12 7c0-1.8.8-3 2.3-3.5" /></>,
  altro: <><circle cx="6" cy="12" r="1.4" /><circle cx="12" cy="12" r="1.4" /><circle cx="18" cy="12" r="1.4" /></>,
  sole: <><circle cx="12" cy="12" r="3.8" /><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4" /></>,
  luna: <><path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5Z" /></>,
  profilo: <><circle cx="12" cy="8.5" r="3.6" /><path d="M4.5 20c.5-3.6 3.6-5.8 7.5-5.8s7 2.2 7.5 5.8" /></>,
  play: <><path d="m8 5.5 11 6.5-11 6.5v-13Z" /></>,
  check: <><path d="m5 12.5 4.5 4.5L19 7.5" /></>,
  freccia: <><path d="M5 12h14M13 6l6 6-6 6" /></>,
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
