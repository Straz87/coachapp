import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { authGate, isTransientAuthError } from "@/lib/authGate";

// Protegge le rotte: se non sei loggato vieni rimandato a /login.
// Le rotte pubbliche (login, invito) restano accessibili. Le API route
// gestiscono la propria autenticazione internamente (sessione cookie per
// le chiamate dal browser, CRON_SECRET per i job schedulati come
// /api/cron/*, che non hanno alcuna sessione utente).
// /v/ e /i/ sono i link corti (vetrina e invito) per i social.
const PUBLIC_PATHS = ["/login", "/invito", "/auth", "/api", "/iscriviti", "/s", "/vetrina", "/v/", "/i/"];

export async function middleware(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        get(name: string) {
          return request.cookies.get(name)?.value;
        },
        set(name: string, value: string, options: CookieOptions) {
          response = NextResponse.next({ request });
          response.cookies.set({ name, value, ...options });
        },
        remove(name: string, options: CookieOptions) {
          response = NextResponse.next({ request });
          response.cookies.set({ name, value: "", ...options });
        },
      },
    }
  );

  const isPublic = PUBLIC_PATHS.some((p) => request.nextUrl.pathname.startsWith(p));

  // getUser() resta chiamato su TUTTE le rotte (rinnova i cookie di sessione, anche per le API), come prima.
  let {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  // Un errore di rete non prova che la sessione sia assente: un solo nuovo tentativo.
  if (!user && !isPublic && isTransientAuthError(error)) {
    await new Promise((r) => setTimeout(r, 300));
    ({
      data: { user },
      error,
    } = await supabase.auth.getUser());
  }

  const gate = authGate({ hasUser: !!user, error, isPublic });

  if (gate === "login") {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }

  // Identita' non verificabile per un guasto temporaneo: fail-closed (la pagina protetta NON viene servita),
  // ma senza buttare fuori l'utente: la sessione resta nei cookie e un nuovo caricamento funziona.
  if (gate === "unavailable") {
    return new NextResponse("Servizio di autenticazione temporaneamente non raggiungibile. Ricarica la pagina tra qualche secondo.", {
      status: 503,
      headers: { "Retry-After": "5", "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  }

  return response;
}

export const config = {
  // manifest.json e sw.js sono letti dal sistema operativo del telefono ad
  // ogni apertura dell'app installata sulla home: non devono passare da
  // Supabase per un controllo di autenticazione che non serve a nulla (sono
  // file pubblici) e che aggiungeva un giro di rete inutile proprio nel
  // momento piu delicato, l'avvio dell'app.
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|manifest.json|sw.js|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
