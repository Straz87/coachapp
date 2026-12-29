import type { Block } from "@/lib/workoutTypes";
import type { ProgramSection } from "@/lib/crossfitOpenMonth1";
import { emptyBlock } from "@/lib/workoutTypes";

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// Le sedute dei cicli salvano "sezioni" {title, duration, lines}: le mostriamo con la stessa panoramica a blocchi.
export function sectionsToBlocks(sections: ProgramSection[]): Block[] {
  return sections.map((s) => {
    const b = emptyBlock();
    const m = parseInt(String(s.duration || "").replace(/[^0-9]/g, ""), 10);
    // I titoli tipo "B. Metcon" perdono il prefisso per la classificazione.
    b.type = String(s.title || "").replace(/^[A-Z]\.\s*/, "");
    b.description = (s.lines || []).filter((l) => l.trim()).map((l) => `<p>${esc(l)}</p>`).join("");
    if (!isNaN(m) && m > 0) b.meta = { duration: String(m) };
    return b;
  });
}
