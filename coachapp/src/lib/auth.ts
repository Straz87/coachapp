import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { isTransientAuthError } from "@/lib/authGate";

// Recupera l'utente loggato + il suo profilo (ruolo, nome, ecc.).
// Se non è loggato, rimanda al login.
export async function requireProfile() {
  const supabase = createClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (!user) {
    // Errore di rete/servizio: l'identita' non e' verificabile, non significa "non loggato".
    // Niente redirect al login (butterebbe fuori l'utente) e niente accesso: errore esplicito, si riprova.
    if (isTransientAuthError(userError)) throw new Error("Servizio di autenticazione temporaneamente non raggiungibile. Ricarica la pagina.");
    redirect("/login");
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .single();

  if (!profile) {
    // PGRST116 = nessuna riga: profilo davvero assente -> login. Ogni altro errore e' un guasto, non un logout.
    if (profileError && profileError.code !== "PGRST116") throw new Error("Profilo non caricato: errore temporaneo del servizio. Ricarica la pagina.");
    redirect("/login");
  }

  return { supabase, user, profile };
}

// Come sopra, ma obbliga il ruolo "trainer". Altrimenti rimanda all'area cliente.
export async function requireTrainer() {
  const ctx = await requireProfile();
  if (ctx.profile.role !== "trainer") redirect("/cliente");
  return ctx;
}

// Come sopra, ma obbliga il ruolo "client".
export async function requireClientRole() {
  const ctx = await requireProfile();
  if (ctx.profile.role !== "client") redirect("/trainer");
  return ctx;
}
