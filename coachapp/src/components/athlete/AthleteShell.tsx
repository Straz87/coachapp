"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import PushSubscribeButton from "@/components/PushSubscribeButton";
import { NavIcon } from "@/components/NavIcons";

type Theme = "light" | "dark";
type Item = { href: string; label: string; short?: string; iconKey: string; badge?: number };

const COOKIE = "hm-ath-theme";

// Cornice dell'area Atleta: navigazione mobile-first (barra in basso), sidebar su desktop,
// tema Dark/Light (predefinito: chiaro; la scelta resta salvata in un cookie).
export default function AthleteShell({
  items,
  barItems,
  moreItems,
  fullName,
  initialTheme,
  children,
}: {
  items: Item[];
  barItems: Item[];
  moreItems: Item[];
  fullName: string;
  initialTheme: Theme;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const supabase = createClient();
  const [theme, setTheme] = useState<Theme>(initialTheme);
  const [moreOpen, setMoreOpen] = useState(false);
  const [hasImpersonation, setHasImpersonation] = useState(false);

  useEffect(() => {
    setHasImpersonation(!!sessionStorage.getItem("impersonate_owner_session"));
  }, []);
  useEffect(() => {
    setMoreOpen(false);
  }, [pathname]);
  useEffect(() => {
    document.documentElement.style.backgroundColor = theme === "dark" ? "#0B0D10" : "#F6F7F5";
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "dark" ? "#0B0D10" : "#F6F7F5");
    return () => {
      document.documentElement.style.backgroundColor = "";
    };
  }, [theme]);

  function toggleTheme() {
    const next: Theme = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.cookie = `${COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
  }

  async function handleLogout() {
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  }

  async function handleRestoreOwner() {
    const raw = sessionStorage.getItem("impersonate_owner_session");
    if (!raw) return;
    const { access_token, refresh_token } = JSON.parse(raw);
    const { error } = await supabase.auth.setSession({ access_token, refresh_token });
    sessionStorage.removeItem("impersonate_owner_session");
    setHasImpersonation(false);
    if (error) {
      alert("Errore nel tornare all'account owner: " + error.message);
      return;
    }
    router.push("/trainer");
    router.refresh();
  }

  const isActive = (href: string) =>
    href === "/cliente"
      ? pathname === "/cliente" || pathname.startsWith("/cliente/allenamento") || pathname.startsWith("/cliente/programmi") || pathname.startsWith("/cliente/tabellone")
      : pathname === href || pathname.startsWith(href + "/");
  const moreActive = moreItems.some((m) => isActive(m.href));
  const initials = fullName.trim().split(/\s+/).slice(0, 2).map((p) => p[0]).join("").toUpperCase();
  const first = fullName.trim().split(/\s+/)[0] || "Atleta";

  const ThemeBtn = ({ className = "" }: { className?: string }) => (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={theme === "dark" ? "Passa al tema chiaro" : "Passa al tema scuro"}
      className={`flex h-10 w-10 items-center justify-center rounded-full border transition active:scale-95 ${className}`}
      style={{ borderColor: "var(--a-line)", background: "var(--a-s1)", color: "var(--a-ink)" }}
    >
      <NavIcon name={theme === "dark" ? "sole" : "luna"} className="h-[18px] w-[18px]" />
    </button>
  );

  return (
    <div className="ath flex min-h-screen flex-col md:flex-row" data-theme={theme}>
      {/* Barra superiore (smartphone) */}
      <header
        className="sticky top-0 z-30 flex items-center gap-3 border-b px-4 py-2.5 backdrop-blur-xl md:hidden"
        style={{ borderColor: "var(--a-line)", background: theme === "dark" ? "rgba(11,13,16,.88)" : "rgba(246,247,245,.9)" }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo-mark.svg" alt="" className="h-7 w-7 shrink-0" />
        <span className="flex-1 leading-tight">
          <span className="block text-[15px] font-extrabold tracking-tight">HYBRIDMETHOD</span>
        </span>
        <ThemeBtn />
        <button
          type="button"
          onClick={() => setMoreOpen(true)}
          aria-label="Profilo e altro"
          className="flex h-10 w-10 items-center justify-center rounded-full text-sm font-extrabold"
          style={{ background: "var(--a-lime)", color: "#0B0D10" }}
        >
          {initials || first[0]}
        </button>
      </header>

      {/* Sidebar (tablet / desktop) */}
      <nav
        aria-label="Navigazione principale"
        className="hidden shrink-0 flex-col border-r md:sticky md:top-0 md:flex md:h-screen md:w-[16.5rem] md:overflow-y-auto"
        style={{ borderColor: "var(--a-line)", background: "var(--a-s1)" }}
      >
        <div className="flex items-center gap-2.5 px-5 py-5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-mark.svg" alt="" className="h-8 w-8 shrink-0" />
          <span className="leading-tight">
            <strong className="block text-[15px] font-black tracking-tight">HYBRIDMETHOD</strong>
            <span className="text-[11px] font-bold" style={{ color: "var(--a-accent)" }}>Area atleta</span>
          </span>
        </div>
        <ul className="flex-1 space-y-1 px-3 py-2">
          {items.map((item) => {
            const active = isActive(item.href);
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  prefetch={false}
                  aria-current={active ? "page" : undefined}
                  className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition"
                  style={active ? { background: "var(--a-lime)", color: "#0B0D10" } : { color: "var(--a-ink2)" }}
                >
                  <NavIcon name={item.iconKey} className="h-5 w-5 shrink-0" />
                  <span className="flex-1">{item.label}</span>
                  {!!item.badge && item.badge > 0 && (
                    <span className="min-w-[1.4rem] rounded-full px-1.5 py-0.5 text-center text-[11px] font-extrabold" style={{ background: "#0B0D10", color: "#C6FF00" }}>
                      {item.badge > 99 ? "99+" : item.badge}
                    </span>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
        <div className="space-y-2 border-t px-3 py-4" style={{ borderColor: "var(--a-line)" }}>
          <div className="mx-1 mb-2 flex items-center gap-3 rounded-2xl p-3" style={{ background: "var(--a-s2)" }}>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-extrabold" style={{ background: "var(--a-lime)", color: "#0B0D10" }}>{initials}</span>
            <div className="min-w-0">
              <p className="truncate text-sm font-bold">{fullName}</p>
              <p className="text-[11px]" style={{ color: "var(--a-muted)" }}>Atleta</p>
            </div>
          </div>
          <button type="button" onClick={toggleTheme} className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-semibold" style={{ color: "var(--a-ink2)" }}>
            <NavIcon name={theme === "dark" ? "sole" : "luna"} className="h-5 w-5" />
            {theme === "dark" ? "Tema chiaro" : "Tema scuro"}
          </button>
          <PushSubscribeButton />
          {hasImpersonation && (
            <button onClick={handleRestoreOwner} className="w-full px-3 py-2 text-left text-sm font-semibold" style={{ color: "var(--a-accent)" }}>
              🔧 Torna a owner
            </button>
          )}
          <button onClick={handleLogout} className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm" style={{ color: "var(--a-muted)" }}>
            <NavIcon name="esci" className="h-5 w-5" /> Esci
          </button>
        </div>
      </nav>

      <main className="min-w-0 flex-1 px-4 pb-28 pt-5 md:px-7 md:py-8 md:pb-8 xl:px-10">{children}</main>

      {/* Barra in basso (smartphone) */}
      <nav
        aria-label="Navigazione"
        className="fixed bottom-0 left-0 right-0 z-30 flex items-stretch justify-around border-t px-1.5 pt-1.5 pb-[max(.5rem,env(safe-area-inset-bottom))] backdrop-blur-xl md:hidden"
        style={{ borderColor: "var(--a-line)", background: theme === "dark" ? "rgba(20,23,27,.94)" : "rgba(255,255,255,.95)" }}
      >
        {barItems.map((item) => {
          const active = isActive(item.href);
          return (
            <Link key={item.href} href={item.href} prefetch={false} aria-current={active ? "page" : undefined} className="relative flex min-w-0 flex-1 flex-col items-center gap-0.5 py-1 text-[11px]">
              <span className="relative flex h-8 w-14 items-center justify-center rounded-full transition" style={active ? { background: "var(--a-lime)", color: "#0B0D10" } : { color: "var(--a-muted)" }}>
                <NavIcon name={item.iconKey} className="h-[22px] w-[22px]" />
                {!!item.badge && item.badge > 0 && (
                  <span className="absolute -right-0.5 -top-0.5 min-w-[1.1rem] rounded-full bg-red-500 px-1 text-center text-[10px] font-extrabold leading-4 text-white">{item.badge > 9 ? "9+" : item.badge}</span>
                )}
              </span>
              <span className="max-w-full truncate" style={{ color: active ? "var(--a-ink)" : "var(--a-muted)", fontWeight: active ? 700 : 500 }}>{item.short || item.label}</span>
            </Link>
          );
        })}
        <button type="button" onClick={() => setMoreOpen(true)} className="flex min-w-0 flex-1 flex-col items-center gap-0.5 py-1 text-[11px]">
          <span className="flex h-8 w-14 items-center justify-center rounded-full" style={moreActive ? { background: "var(--a-lime)", color: "#0B0D10" } : { color: "var(--a-muted)" }}>
            <NavIcon name="profilo" className="h-[22px] w-[22px]" />
          </span>
          <span style={{ color: moreActive ? "var(--a-ink)" : "var(--a-muted)", fontWeight: moreActive ? 700 : 500 }}>Profilo</span>
        </button>
      </nav>

      {/* Foglio "Profilo": sezioni meno frequenti, tema, notifiche, uscita */}
      {moreOpen && (
        <div className="fixed inset-0 z-50 md:hidden" role="dialog" aria-modal="true" aria-label="Profilo e altro">
          <div className="absolute inset-0 bg-black/50" onClick={() => setMoreOpen(false)} />
          <div className="absolute bottom-0 left-0 right-0 max-h-[85vh] overflow-y-auto rounded-t-[1.75rem] border px-4 pt-3 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-2xl" style={{ background: "var(--a-s1)", borderColor: "var(--a-line)", color: "var(--a-ink)" }}>
            <div className="mx-auto mb-4 h-1.5 w-10 rounded-full" style={{ background: "var(--a-s3)" }} />
            <div className="mb-4 flex items-center gap-3 px-1">
              <span className="flex h-12 w-12 items-center justify-center rounded-full text-base font-extrabold" style={{ background: "var(--a-lime)", color: "#0B0D10" }}>{initials}</span>
              <div className="min-w-0">
                <p className="truncate font-bold">{fullName}</p>
                <p className="text-xs" style={{ color: "var(--a-muted)" }}>Atleta</p>
              </div>
            </div>
            <ul className="grid grid-cols-2 gap-2">
              {moreItems.map((item) => (
                <li key={item.href}>
                  <Link href={item.href} prefetch={false} onClick={() => setMoreOpen(false)} className="flex min-h-[56px] items-center gap-3 rounded-2xl px-3.5 py-3 text-sm font-semibold" style={{ background: isActive(item.href) ? "var(--a-lime)" : "var(--a-s2)", color: isActive(item.href) ? "#0B0D10" : "var(--a-ink)" }}>
                    <NavIcon name={item.iconKey} className="h-5 w-5 shrink-0" />
                    <span className="leading-tight">{item.label}</span>
                  </Link>
                </li>
              ))}
            </ul>
            <div className="mt-3 space-y-1 border-t pt-3" style={{ borderColor: "var(--a-line)" }}>
              <button type="button" onClick={toggleTheme} className="flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 text-sm font-semibold">
                <NavIcon name={theme === "dark" ? "sole" : "luna"} className="h-5 w-5" />
                {theme === "dark" ? "Passa al tema chiaro" : "Passa al tema scuro"}
              </button>
              <PushSubscribeButton />
              {hasImpersonation && (
                <button onClick={handleRestoreOwner} className="flex min-h-[48px] w-full items-center px-3 text-sm font-semibold" style={{ color: "var(--a-accent)" }}>🔧 Torna a owner</button>
              )}
              <button onClick={handleLogout} className="flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 text-sm font-semibold" style={{ color: "var(--a-muted)" }}>
                <NavIcon name="esci" className="h-5 w-5" /> Esci
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
