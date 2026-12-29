// Decisione di accesso del middleware, separata per poterla testare.
//
// Regola di sicurezza (fail-closed): una pagina protetta si serve SOLO se getUser() ha verificato un utente.
//  - utente verificato                      -> "allow"
//  - nessun utente (sessione assente/non valida, errore di autenticazione reale) -> "login"
//  - errore di RETE/servizio (timeout, fetch failed, 5xx): l'identita' non e' verificabile ->
//    "unavailable": si risponde 503 e NON si serve la pagina. Non e' un logout e non e' un accesso.
// Le rotte pubbliche passano sempre.

export type AuthGate = "allow" | "login" | "unavailable";

type ErrLike = { name?: string; message?: string; status?: number; code?: string } | null | undefined;

// Errori transitori: rete assente/lenta o servizio di autenticazione non disponibile.
// Un token non valido o scaduto (401/403/400, refresh_token_not_found...) NON e' transitorio.
export function isTransientAuthError(err: ErrLike): boolean {
  if (!err) return false;
  if (err.name === "AuthRetryableFetchError") return true;
  if (typeof err.status === "number" && (err.status === 0 || err.status >= 500)) return true;
  const msg = String(err.message || "").toLowerCase();
  return msg.includes("fetch failed") || msg.includes("network") || msg.includes("timeout") || msg.includes("timed out") || msg.includes("econnreset") || msg.includes("enotfound");
}

export function authGate(args: { hasUser: boolean; error?: ErrLike; isPublic: boolean }): AuthGate {
  if (args.isPublic) return "allow";
  if (args.hasUser) return "allow";
  return isTransientAuthError(args.error) ? "unavailable" : "login";
}
