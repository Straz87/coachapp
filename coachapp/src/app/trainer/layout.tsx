import { requireTrainer } from "@/lib/auth";
import TrainerShell from "@/components/TrainerShell";

export default async function TrainerLayout({ children }: { children: React.ReactNode }) {
  const { supabase, profile } = await requireTrainer();

  // Messaggi non letti: dato reale (stesso criterio della chat).
  const { count: unread } = await supabase
    .from("messages")
    .select("id", { count: "exact", head: true })
    .eq("receiver_id", profile.id)
    .is("read_at", null);

  // Sidebar organizzata per aree. Nessuna voce "Gruppi": i gruppi si gestiscono da Clienti e da Programmazione.
  const items = [
    { href: "/trainer", label: "Dashboard", icon: "⌂", iconKey: "dashboard", section: "GESTIONE" },
    { href: "/trainer/clienti", label: "Clienti", icon: "♙", iconKey: "clienti", section: "GESTIONE" },
    { href: "/trainer/agenda", label: "Agenda", icon: "▦", iconKey: "calendario", section: "GESTIONE" },
    { href: "/trainer/programmazione", label: "Programmazione", icon: "▱", iconKey: "programmazione", section: "ALLENAMENTO" },
    { href: "/trainer/vetrina", label: "Vetrina", icon: "◫", iconKey: "vetrina", section: "BUSINESS" },
    { href: "/trainer/finanza", label: "Finanza", icon: "$", iconKey: "finanza", section: "BUSINESS" },
    { href: "/trainer/chat", label: "Messaggi", icon: "✉", iconKey: "messaggi", badge: unread || 0, section: "COMUNICAZIONE" },
  ];

  return (
    <TrainerShell items={items} fullName={profile.full_name} trainerId={profile.id}>
      {children}
    </TrainerShell>
  );
}
