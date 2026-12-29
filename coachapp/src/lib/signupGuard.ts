// Protezione delle iscrizioni pubbliche (/api/public/signup e /api/public/signup-invito) SENZA servizi a pagamento.
// Livelli: (1) validazione stretta degli input, (2) campo trappola "website" (honeypot), (3) limite di tentativi per IP, per email e per
// link del trainer, in memoria (sempre) e nella tabella public_signup_attempts se la migrazione 038 e' applicata (condiviso tra istanze).
// L'IP non viene mai salvato in chiaro: si usa un hash con sale.
import { createHash } from "node:crypto";

export const SIGNUP_LIMITS = {
  windowMs: 60 * 60 * 1000, // 1 ora
  perIp: 8,
  perEmail: 3,
  perTrainer: 60,
} as const;

export interface SignupInput { trainerId?: unknown; fullName?: unknown; email?: unknown; password?: unknown; website?: unknown }
export type ValidationResult = { ok: true; honeypot: false } | { ok: true; honeypot: true } | { ok: false; error: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;

export function validateSignupInput(b: SignupInput): ValidationResult {
  if (typeof b.website === "string" && b.website.trim() !== "") return { ok: true, honeypot: true }; // un utente reale non vede il campo
  if (b.trainerId != null && !(typeof b.trainerId === "string" && UUID.test(b.trainerId))) return { ok: false, error: "Link non valido" };
  if (typeof b.fullName !== "string" || b.fullName.trim().length < 2 || b.fullName.length > 80) return { ok: false, error: "Inserisci il tuo nome (2-80 caratteri)" };
  if (typeof b.email !== "string" || b.email.length > 254 || !EMAIL.test(b.email.trim())) return { ok: false, error: "Email non valida" };
  if (typeof b.password !== "string" || b.password.length < 6 || b.password.length > 72) return { ok: false, error: "La password deve avere da 6 a 72 caratteri" };
  return { ok: true, honeypot: false };
}

export function clientIp(headers: { get(name: string): string | null }): string {
  const xf = headers.get("x-forwarded-for");
  return (xf ? xf.split(",")[0] : headers.get("x-real-ip") || "unknown").trim();
}
export const hashBucket = (kind: string, value: string, salt = process.env.SIGNUP_HASH_SALT || "hm-signup"): string => `${kind}:${createHash("sha256").update(`${salt}|${value.toLowerCase()}`).digest("hex").slice(0, 32)}`;

// ---------- Decisione pura ----------
export function decide(counts: { ip: number; email: number; trainer: number }): { allowed: boolean; reason?: "ip" | "email" | "trainer" } {
  if (counts.ip >= SIGNUP_LIMITS.perIp) return { allowed: false, reason: "ip" };
  if (counts.email >= SIGNUP_LIMITS.perEmail) return { allowed: false, reason: "email" };
  if (counts.trainer >= SIGNUP_LIMITS.perTrainer) return { allowed: false, reason: "trainer" };
  return { allowed: true };
}

// ---------- Archivio in memoria (per istanza) ----------
const memory = new Map<string, number[]>();
export const resetSignupMemory = () => memory.clear();
function memCount(bucket: string, now: number): number {
  const arr = (memory.get(bucket) || []).filter((t) => now - t < SIGNUP_LIMITS.windowMs);
  memory.set(bucket, arr);
  return arr.length;
}
function memAdd(bucket: string, now: number) {
  const arr = memory.get(bucket) || [];
  arr.push(now);
  memory.set(bucket, arr);
  if (memory.size > 5000) for (const [k, v] of memory) if (!v.some((t) => now - t < SIGNUP_LIMITS.windowMs)) memory.delete(k);
}

type Db = { from: (t: string) => any };
async function dbCount(db: Db | null, bucket: string, now: number): Promise<number> {
  if (!db) return 0;
  const since = new Date(now - SIGNUP_LIMITS.windowMs).toISOString();
  const r = await db.from("public_signup_attempts").select("id", { count: "exact", head: true }).eq("bucket", bucket).gte("created_at", since);
  return r.error ? 0 : r.count || 0; // tabella assente (038 non applicata): si usa solo la memoria
}

// Controlla E registra il tentativo. Da chiamare dopo la validazione, prima di toccare Auth/Stripe.
export async function checkAndRecordSignup(args: { ip: string; email: string; trainerId: string | null; db?: Db | null; now?: number }): Promise<{ allowed: boolean; reason?: "ip" | "email" | "trainer"; retryAfterSec: number }> {
  const now = args.now ?? Date.now();
  const bIp = hashBucket("ip", args.ip), bEm = hashBucket("em", args.email), bTr = args.trainerId ? hashBucket("tr", args.trainerId) : null;
  const db = args.db ?? null;
  const counts = {
    ip: Math.max(memCount(bIp, now), await dbCount(db, bIp, now)),
    email: Math.max(memCount(bEm, now), await dbCount(db, bEm, now)),
    trainer: bTr ? Math.max(memCount(bTr, now), await dbCount(db, bTr, now)) : 0,
  };
  const d = decide(counts);
  if (!d.allowed) return { ...d, retryAfterSec: Math.ceil(SIGNUP_LIMITS.windowMs / 1000) };
  for (const b of [bIp, bEm, bTr]) if (b) memAdd(b, now);
  if (db) {
    const rows = [bIp, bEm, bTr].filter(Boolean).map((bucket) => ({ bucket, trainer_id: args.trainerId }));
    await db.from("public_signup_attempts").insert(rows); // se la tabella manca l'errore e' ignorato
  }
  return { allowed: true, retryAfterSec: 0 };
}
