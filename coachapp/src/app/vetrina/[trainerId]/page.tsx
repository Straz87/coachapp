import { createAdminClient } from "@/lib/supabase/admin";
import { heroImageDataUri } from "@/lib/heroImage";
import Link from "next/link";

// Pagina pubblica "vetrina": il trainer la mette nella bio Instagram al
// posto del link fisso di iscrizione, cosi chi la trova puo scegliere il
// percorso giusto per lui (coaching individuale, un gruppo o un programma
// a durata fissa) prima di iscriversi. Compaiono qui SOLO le offerte per
// cui il trainer ha acceso "mostra in vetrina". Letta con il client admin
// perche va vista da chiunque, anche senza sessione Supabase.
export const dynamic = "force-dynamic";

function euro(n: number) {
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(".", ",");
}

export default async function VetrinaPage({
  params,
}: {
  params: { trainerId: string };
}) {
  const admin = createAdminClient();

  const { data: trainer } = await admin
    .from("profiles")
    .select("full_name, vetrina_bio, vetrina_photo_url, vetrina_testimonials")
    .eq("id", params.trainerId)
    .eq("role", "trainer")
    .maybeSingle();

  if (!trainer) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-gray-50">
        <div className="card max-w-sm text-center">
          <p className="text-gray-500 text-sm">Pagina non disponibile.</p>
        </div>
      </div>
    );
  }

  const [{ data: link }, { data: groups }, { data: programs }] = await Promise.all([
    admin
      .from("public_signup_links")
      .select("*")
      .eq("trainer_id", params.trainerId)
      .eq("active", true)
      .eq("show_in_vetrina", true)
      .maybeSingle(),
    admin
      .from("workout_groups")
      .select("id, name, description, price, one_shot_total, one_shot_months")
      .eq("trainer_id", params.trainerId)
      .eq("public", true)
      .eq("show_in_vetrina", true)
      .order("created_at", { ascending: false }),
    admin
      .from("programs")
      .select("id, name, description, length_days, price, one_shot_total, one_shot_months")
      .eq("trainer_id", params.trainerId)
      .eq("public", true)
      .eq("show_in_vetrina", true)
      .order("created_at", { ascending: false }),
  ]);

  type Card = {
    key: string;
    tag: string;
    tagClass: string;
    title: string;
    description: string | null;
    price: string | null;
    alt: string | null;
    cta: string;
    href: string;
  };

  const priceLabel = (p: unknown) => {
    const n = Number(p);
    if (p === null || p === undefined || Number.isNaN(n)) return null;
    return n <= 0 ? "Gratis" : euro(n) + " €/mese";
  };
  const altLabel = (total: unknown, months: unknown) => {
    const t = Number(total);
    const m = Number(months);
    if (!t || !m) return null;
    return "oppure " + euro(t) + " € per " + m + (m === 1 ? " mese" : " mesi");
  };

  const cards: Card[] = [];

  if (link) {
    cards.push({
      key: "individuale",
      tag: "1 a 1",
      tagClass: "bg-blue-50 text-blue-700",
      title: link.title || "Coaching individuale",
      description: link.description,
      price: priceLabel(link.price),
      alt: altLabel(
        (link as Record<string, unknown>).one_shot_total,
        (link as Record<string, unknown>).one_shot_months
      ),
      cta: "Iscriviti",
      href: "/iscriviti/" + params.trainerId,
    });
  }

  for (const group of groups || []) {
    cards.push({
      key: "gruppo-" + group.id,
      tag: "Gruppo",
      tagClass: "bg-green-50 text-green-700",
      title: group.name,
      description: group.description,
      price: priceLabel(group.price),
      alt: altLabel(group.one_shot_total, group.one_shot_months),
      cta: "Iscriviti",
      href: "/iscriviti/" + params.trainerId + "/" + group.id,
    });
  }

  for (const program of programs || []) {
    cards.push({
      key: "programma-" + program.id,
      tag: "Programma " + program.length_days + " giorni",
      tagClass: "bg-amber-50 text-amber-700",
      title: program.name,
      description: program.description,
      price: priceLabel(program.price),
      alt: altLabel(program.one_shot_total, program.one_shot_months),
      cta: "Scopri",
      href: "/iscriviti-programma/" + params.trainerId + "/" + program.id,
    });
  }

  const testimonials: { name: string; text: string }[] = Array.isArray(
    (trainer as { vetrina_testimonials?: unknown }).vetrina_testimonials
  )
    ? ((trainer as { vetrina_testimonials: { name: string; text: string }[] }).vetrina_testimonials).filter(
        (t) => t && typeof t.text === "string" && t.text.trim().length > 0
      )
    : [];

  const firstName = trainer.full_name.split(" ")[0];
  const photoSrc = trainer.vetrina_photo_url || heroImageDataUri;
  const rawBio = (trainer.vetrina_bio || "").trim();
  const isQuote = /^[“"”«]/.test(rawBio) && rawBio.length < 160;
  const quoteText = rawBio.replace(/^[“"”«‘’'\s]+|[“"”»‘’'\s]+$/g, "");
  const bioText =
    rawBio ||
    "Ciao, sono " + firstName + ". Ti alleno con lo stesso impegno che ci metto ogni giorno in palestra: programmi su misura, niente scuse, risultati concreti. Scegli qui sotto il percorso più adatto a te.";

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="relative w-full h-72 sm:h-80 overflow-hidden">
        <img
          src={photoSrc}
          alt={trainer.full_name}
          className="w-full h-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent" />
        <div className="absolute bottom-0 left-0 right-0 p-6">
          <h1 className="text-2xl font-bold text-white">{trainer.full_name}</h1>
          <p className="text-white/90 text-sm mt-1">Personal Coach · Weightlifting e Hyrox</p>
        </div>
      </div>

      <div className="max-w-lg mx-auto p-6">
        <p className={"text-gray-600 text-sm text-center mb-6" + (isQuote ? " italic" : "")}>
          {isQuote ? "“" + quoteText + "”" : bioText}
        </p>

        {cards.length === 0 ? (
          <div className="card text-center">
            <p className="text-gray-500 text-sm">Nessun percorso disponibile al momento.</p>
          </div>
        ) : (
          <div className="space-y-4">
            {cards.map((c) => (
              <Link key={c.key} href={c.href} className="card block hover:shadow-md transition-shadow">
                <div className="flex items-center justify-between gap-3">
                  <span className={"text-xs font-medium px-2 py-0.5 rounded-md " + c.tagClass}>{c.tag}</span>
                  {c.price && <span className="text-sm font-semibold text-gray-900">{c.price}</span>}
                </div>
                <h2 className="font-semibold mt-3">{c.title}</h2>
                {c.description && (
                  <p className="text-gray-500 text-sm mt-1 line-clamp-2">{c.description}</p>
                )}
                <div className="flex items-center justify-between gap-3 mt-4">
                  <span className="text-xs text-gray-400">{c.alt || ""}</span>
                  <span className="text-sm font-medium bg-gray-900 text-white px-4 py-2 rounded-lg shrink-0">
                    {c.cta}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        )}

        {testimonials.length > 0 && (
          <div className="mt-6 rounded-xl bg-gray-100 p-4">
            <p className="text-sm font-medium text-gray-900 mb-3">Cosa dicono i miei clienti</p>
            <div className="space-y-3">
              {testimonials.map((t, i) => (
                <div key={i}>
                  <p className="text-sm text-gray-600 leading-relaxed">“{t.text}”</p>
                  {t.name && <p className="text-xs text-gray-400 mt-1">— {t.name}</p>}
                </div>
              ))}
            </div>
          </div>
        )}

        <a
          href="https://ig.me/m/hybridmethod"
          target="_blank"
          rel="noopener noreferrer"
          className="block text-center border border-gray-300 rounded-xl py-3 mt-6 text-sm text-gray-700 hover:bg-white transition"
        >
          Hai dubbi? Scrivimi su Instagram
        </a>
      </div>
    </div>
  );
}
