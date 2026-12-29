"use client";

import { usePathname } from "next/navigation";
import SideNav from "@/components/SideNav";

type Item = { href: string; label: string; icon: string; iconKey?: string; badge?: number };

// Cornice dell'area trainer. La dashboard (/trainer) usa il tema scuro "neon";
// tutte le altre sezioni (Programmazione compresa) restano sul tema chiaro.
export default function TrainerShell({
  items,
  fullName,
  trainerId,
  children,
}: {
  items: Item[];
  fullName: string;
  trainerId: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const dark = pathname === "/trainer";
  return (
    <div className={`flex min-h-screen flex-col md:flex-row ${dark ? "neon-theme bg-[#070b12] text-slate-100" : ""}`}>
      <SideNav items={items} fullName={fullName} trainerId={trainerId} isTrainer />
      <main className={`min-w-0 flex-1 px-4 pb-24 pt-5 md:px-7 md:py-8 xl:px-10 ${dark ? "neon-main" : ""}`}>{children}</main>
    </div>
  );
}
