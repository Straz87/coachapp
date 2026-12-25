import { requireTrainer } from "@/lib/auth";
import SideNav from "@/components/SideNav";

const NAV_ITEMS = [
  { href: "/trainer", label: "Clienti", icon: "♙", section: "GESTIONE" },
  { href: "/trainer/gruppi", label: "Gruppi", icon: "♧", section: "GESTIONE" },
  { href: "/trainer/programmi", label: "Programmi", icon: "▤", section: "ALLENAMENTO" },
  { href: "/trainer/calendario", label: "Calendario", icon: "▦", section: "ALLENAMENTO" },
  { href: "/trainer/programmazione", label: "Programmazione", icon: "▱", section: "ALLENAMENTO" },
  { href: "/trainer/vetrina", label: "Vetrina", icon: "◫", section: "BUSINESS" },
  { href: "/trainer/finanza", label: "Finanza", icon: "$", section: "BUSINESS" },
  { href: "/trainer/chat", label: "Messaggi", icon: "✉", section: "COMUNICAZIONE" },
];

export default async function TrainerLayout({ children }: { children: React.ReactNode }) {
const { profile } = await requireTrainer();

return (
<div className="flex min-h-screen flex-col md:flex-row">
<SideNav items={NAV_ITEMS} fullName={profile.full_name} trainerId={profile.id} isTrainer />
<main className="min-w-0 flex-1 px-4 pb-24 pt-5 md:px-7 md:py-8 xl:px-10">{children}</main>
</div>
);
}
