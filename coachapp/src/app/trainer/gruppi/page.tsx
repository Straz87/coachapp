import { redirect } from "next/navigation";

// I gruppi non hanno piu una voce autonoma in sidebar: si gestiscono da Clienti (vista Gruppi)
// e si programmano da Programmazione. Questo percorso resta solo per i vecchi link.
export default function GruppiPage() {
  redirect("/trainer/clienti?vista=gruppi");
}
