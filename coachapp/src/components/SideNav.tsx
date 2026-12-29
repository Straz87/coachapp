"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import NotificationBell from "@/components/NotificationBell";
import PushSubscribeButton from "@/components/PushSubscribeButton";
import { NavIcon } from "@/components/NavIcons";

type NavItem = { href: string; label: string; icon: string; short?: string; section?: string; iconKey?: string; badge?: number };

export default function SideNav({
  items,
  barItems,
  moreItems,
  fullName,
  trainerId,
  isTrainer,
}: {
  items: NavItem[];
  barItems?: NavItem[];
  moreItems?: NavItem[];
  fullName: string;
  trainerId?: string;
  isTrainer?: boolean;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const supabase = createClient();
  const [open, setOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const barList = barItems ?? items;
  // Tema scuro "neon": solo la dashboard del trainer. Tutto il resto resta chiaro.
  const dark = !!isTrainer && pathname === "/trainer";
  const moreActive = (moreItems || []).some(
    (m) => pathname === m.href || pathname.startsWith(m.href + "/")
  );

  const [mounted, setMounted] = useState(false);
  const [isDesktop, setIsDesktop] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 768px)");
    setIsDesktop(mq.matches);
    setMounted(true);
    const handler = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, []);
  const showMobileBell = !mounted || !isDesktop;
  const showDesktopBell = mounted && isDesktop;

  // "Vista cliente (PROVA)": permette al trainer di entrare nell'account
  // cliente di test con un click, per controllare l'app come la vede un
  // cliente reale, senza dover fare logout e login a mano ogni volta.
  // Prima di passare all'account di prova salviamo la sessione owner in
  // sessionStorage (dura solo per questa scheda del browser) cosi da poterla
  // ripristinare subito con "Torna a owner".
  const [impersonating, setImpersonating] = useState(false);
  const [hasImpersonation, setHasImpersonation] = useState(false);
  useEffect(() => {
    setHasImpersonation(!!sessionStorage.getItem("impersonate_owner_session"));
  }, []);

  async function handleImpersonate() {
    setImpersonating(true);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (session) {
        sessionStorage.setItem(
          "impersonate_owner_session",
          JSON.stringify({
            access_token: session.access_token,
            refresh_token: session.refresh_token,
          })
        );
      }
      const res = await fetch("/api/trainer/impersonate", { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        alert(data.error || "Errore nell'attivare la vista cliente.");
        sessionStorage.removeItem("impersonate_owner_session");
        return;
      }
      const { error } = await supabase.auth.verifyOtp({
        token_hash: data.tokenHash,
        type: "magiclink",
      });
      if (error) {
        alert("Errore nel passaggio all'account di prova: " + error.message);
        sessionStorage.removeItem("impersonate_owner_session");
        return;
      }
      router.push("/cliente");
      router.refresh();
    } finally {
      setImpersonating(false);
    }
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

  async function handleLogout() {
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  }

  return (
    <>
      {/* Barra in alto visibile solo su mobile: apre il menu */}
      <div className={`md:hidden sticky top-0 z-30 flex items-center gap-3 border-b px-4 py-3 backdrop-blur-xl ${dark ? "border-white/10 bg-[#070b12]/95 text-white" : "border-gray-200 bg-white/95"}`}>
        <button
          onClick={() => setOpen(true)}
          aria-label="Apri menu"
          className="text-xl leading-none p-1 -ml-1"
        >
          ☰
        </button>
        <span className="flex flex-1 items-center gap-2 text-base font-extrabold tracking-tight"><img src="/logo-mark.svg" alt="" className="h-6 w-6 shrink-0" />HYBRIDMETHOD <span className="text-xs font-semibold text-lime-600">Coach</span></span>
        {trainerId && showMobileBell && <NotificationBell trainerId={trainerId} />}
      </div>

      {/* Barra in basso solo su mobile e solo per i clienti: le sezioni
          principali sempre a un tocco, senza aprire il menu. */}
      {!trainerId && !isTrainer && barList.length > 0 && (
        <div className="md:hidden fixed bottom-0 left-0 right-0 z-30 flex justify-around border-t border-gray-200 bg-white/95 px-1 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] shadow-[0_-8px_28px_rgba(20,32,54,.08)] backdrop-blur-xl">
          {barList.map((item) => {
            const active =
              item.href === "/cliente"
                ? pathname === "/cliente" || pathname.startsWith("/cliente/allenamento")
                : pathname === item.href || pathname.startsWith(item.href + "/");
            return (
              <Link
                key={item.href}
                href={item.href}
                prefetch={false}
                className="flex flex-col items-center gap-0.5 text-[11px] flex-1 min-w-0"
              >
                <span
                  className={`w-12 h-7 rounded-full flex items-center justify-center text-lg leading-none ${
                    active ? "bg-brand" : ""
                  }`}
                >
                  {item.icon}
                </span>
                <span className={`truncate max-w-full ${active ? "font-semibold text-gray-900" : "text-gray-500"}`}>
                  {item.short || item.label}
                </span>
              </Link>
            );
          })}
          {moreItems && moreItems.length > 0 && (
            <button
              type="button"
              onClick={() => setMoreOpen(true)}
              className="flex flex-col items-center gap-0.5 text-[11px] flex-1 min-w-0"
            >
              <span
                className={`w-12 h-7 rounded-full flex items-center justify-center text-lg leading-none ${
                  moreActive ? "bg-brand" : ""
                }`}
              >
                ⋯
              </span>
              <span className={moreActive ? "font-semibold text-gray-900" : "text-gray-500"}>Altro</span>
            </button>
          )}
        </div>
      )}

      {/* Foglio "Altro" dal basso: sezioni usate meno spesso */}
      {moreOpen && (
        <div className="md:hidden fixed inset-0 z-50">
          <div className="absolute inset-0 bg-black/30" onClick={() => setMoreOpen(false)} />
        <div className="absolute bottom-0 left-0 right-0 rounded-t-3xl border border-gray-200 bg-white px-4 pt-3 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-2xl">
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-gray-200" />
            <ul className="space-y-1">
              {(moreItems || []).map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    prefetch={false}
                    onClick={() => setMoreOpen(false)}
                    className="flex items-center gap-3 px-3 py-3 rounded-xl text-base font-medium text-gray-800 hover:bg-gray-100"
                  >
                    <span className="w-9 h-9 rounded-full bg-gray-100 flex items-center justify-center text-lg">
                      {item.icon}
                    </span>
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* Sfondo scuro dietro al menu quando è aperto su mobile */}
      {open && (
        <div
          className="md:hidden fixed inset-0 bg-black/30 z-40"
          onClick={() => setOpen(false)}
        />
      )}

      <nav
        className={`fixed left-0 top-0 z-50 flex min-h-screen w-[min(84vw,19rem)] shrink-0 flex-col border-r shadow-2xl transition-transform duration-200 md:sticky md:h-screen md:min-h-0 md:w-[17rem] md:overflow-y-auto md:translate-x-0 ${
          dark ? "border-white/10 bg-[#080d15] text-white md:shadow-none" : "border-gray-200 bg-white md:shadow-[8px_0_30px_rgba(20,32,54,.035)]"
        } ${
          open ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className={`flex items-center justify-between gap-2 border-b px-5 py-5 ${dark ? "border-white/10" : "border-gray-100"}`}>
          <span className="flex items-center gap-2.5"><img src="/logo-mark.svg" alt="" className="h-8 w-8 shrink-0" /><span className="leading-tight"><strong className="block text-[15px] font-black tracking-tight">HYBRIDMETHOD</strong><span className="text-xs font-semibold text-lime-600">Coach workspace</span></span></span>
          <div className="hidden md:block">{trainerId && showDesktopBell && <NotificationBell trainerId={trainerId} />}</div>
          <button
            onClick={() => setOpen(false)}
            aria-label="Torna indietro"
            className="md:hidden text-xl leading-none p-1"
          >
            ←
          </button>
        </div>

        <ul className="flex-1 space-y-1 px-3 py-4">
          {items.map((item, index) => {
            const active = item.href === "/trainer" ? pathname === "/trainer" : pathname === item.href || pathname.startsWith(item.href + "/");
            return (
              <li key={item.href}>
                {item.section && (index === 0 || items[index - 1]?.section !== item.section) && <p className={`${index ? "mt-5" : ""} mb-2 px-3 text-[10px] font-extrabold tracking-[.16em] text-gray-400`}>{item.section}</p>}
                <Link
                  href={item.href}
                  prefetch={false}
                  onClick={() => setOpen(false)}
                  aria-current={active ? "page" : undefined}
                  className={`group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition ${
                    dark
                      ? active
                        ? "border border-brand bg-brand/15 text-white shadow-[0_0_0_1px_rgba(183,246,0,.25),0_0_18px_rgba(183,246,0,.18)]"
                        : "border border-transparent text-slate-300 hover:bg-white/5 hover:text-white"
                      : active
                        ? "bg-brand text-brand-dark shadow-sm"
                        : "text-gray-600 hover:bg-gray-50 hover:text-gray-950"
                  }`}
                >
                  {item.iconKey ? (
                    <span className={`flex h-8 w-8 shrink-0 items-center justify-center ${dark ? (active ? "text-brand" : "text-slate-400 group-hover:text-white") : ""}`}><NavIcon name={item.iconKey} /></span>
                  ) : (
                    <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-base ${active ? "bg-white/55" : "bg-gray-50 group-hover:bg-white"}`}>{item.icon}</span>
                  )}
                  <span className="flex-1">{item.label}</span>
                  {!!item.badge && item.badge > 0 && <span className="min-w-[1.4rem] rounded-full bg-brand px-1.5 py-0.5 text-center text-[11px] font-extrabold text-brand-dark">{item.badge > 99 ? "99+" : item.badge}</span>}
                </Link>
              </li>
            );
          })}
        </ul>

        <div className={`space-y-2 border-t px-3 py-4 ${dark ? "border-white/10" : "border-gray-100"}`}>
          <div className={`mx-1 mb-3 flex items-center gap-3 rounded-2xl p-3 ${dark ? "bg-white/5" : "bg-gray-50"}`}>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gray-900 text-sm font-bold text-white">{fullName.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()}</span>
            <div className="min-w-0"><p className={`truncate text-sm font-bold ${dark ? "text-white" : "text-gray-900"}`}>{fullName}</p><p className={`text-[11px] ${dark ? "text-slate-400" : "text-gray-500"}`}>{isTrainer ? "Coach" : "Atleta"}</p></div>
          </div>
          <PushSubscribeButton />
          {isTrainer && (
            <button
              onClick={handleImpersonate}
              disabled={impersonating}
              className={`w-full text-left px-3 py-2 text-sm ${dark ? "text-slate-400 hover:text-white" : "text-gray-500 hover:text-gray-800"}`}
            >
              🧪 {impersonating ? "Attivazione…" : "Vista cliente (PROVA)"}
            </button>
          )}
          {hasImpersonation && (
            <button
              onClick={handleRestoreOwner}
              className="w-full text-left px-3 py-2 text-sm font-semibold text-brand-dark hover:text-gray-800"
            >
              🔧 Torna a owner
            </button>
          )}
          <button
            onClick={handleLogout}
            className={`w-full text-left px-3 py-2 text-sm ${dark ? "text-slate-400 hover:text-white" : "text-gray-500 hover:text-gray-800"}`}
          >
            Esci
          </button>
        </div>
      </nav>
    </>
  );
}
