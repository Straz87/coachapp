import { Block } from "@/lib/workoutTypes";
import { BLOCK_CATS, blockCategory, sessionStats } from "@/lib/blockCategories";

// Riassunto compatto di una seduta dentro la cella del calendario: durata, blocchi e categorie (colori).
export default function CellSummary({ blocks }: { blocks: Block[] }) {
  const st = sessionStats(blocks);
  const cats = Array.from(new Set(blocks.map((b) => blockCategory(b.type)).filter((c) => c !== "nota")));
  return (
    <div className="mt-2 space-y-1.5">
      <p className="text-[10px] font-semibold text-slate-500">{st.blockCount} blocchi{st.minutes ? ` · ${st.minutes} min` : ""}</p>
      <div className="flex flex-wrap gap-1">
        {cats.slice(0, 6).map((c) => <span key={c} title={BLOCK_CATS[c].label} className={`h-2 w-2 rounded-full ${BLOCK_CATS[c].dot}`} />)}
      </div>
      {st.intensity && <p className="text-[10px] font-bold text-slate-600">{st.intensity}</p>}
    </div>
  );
}
