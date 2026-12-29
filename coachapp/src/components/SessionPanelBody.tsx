"use client";

import { useState } from "react";
import { Block } from "@/lib/workoutTypes";
import SessionOverview from "@/components/SessionOverview";
import AthleteSessionView from "@/components/AthleteSessionView";

// Corpo del pannello seduta: Panoramica (trainer) oppure Vista atleta (anteprima di cio' che vede il cliente).
export default function SessionPanelBody({ title, activity, blocks, dateLabel }: { title: string; activity?: string | null; blocks: Block[]; dateLabel?: string }) {
  const [mode, setMode] = useState<"overview" | "athlete">("overview");
  return (
    <div className="space-y-3">
      <div className="inline-flex rounded-xl border border-gray-200 bg-gray-50 p-0.5 text-xs font-bold">
        <button type="button" onClick={() => setMode("overview")} className={`rounded-lg px-3 py-1.5 ${mode === "overview" ? "bg-brand text-brand-dark" : "text-gray-600"}`}>Panoramica</button>
        <button type="button" onClick={() => setMode("athlete")} className={`rounded-lg px-3 py-1.5 ${mode === "athlete" ? "bg-brand text-brand-dark" : "text-gray-600"}`}>Vista atleta</button>
      </div>
      {mode === "overview" ? (
        <SessionOverview title={title} activity={activity} blocks={blocks} dateLabel={dateLabel} />
      ) : (
        <AthleteSessionView title={title} activity={activity} blocks={blocks} dateLabel={dateLabel} />
      )}
    </div>
  );
}
