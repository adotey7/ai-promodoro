// Spec 006 — abuse guard for the AI routes: a Cloudflare Turnstile gate
// (one human check → signed 18h cookie) in front of a shared per-IP daily
// budget kept in Upstash Redis. Both layers are env-guarded D1: with no
// secrets configured every function inlines to "allow" and the app behaves
// exactly as before (local dev, existing tests).

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { Redis } from "@upstash/redis";

export const GATE_COOKIE = "ap_gate";
export const GATE_MAX_AGE_S = 18 * 60 * 60; // 18h — one human check per day-ish

const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

// ---------------------------------------------------------------- gate config

export interface GateConfig {
  siteKey: string;
  secretKey: string;
}

export function gateConfig(): GateConfig | null {
  const secretKey = process.env.TURNSTILE_SECRET_KEY ?? "";
  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";
  return secretKey && siteKey ? { siteKey, secretKey } : null;
}

function budgetConfigured(): boolean {
  return Boolean(process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN);
}

// ------------------------------------------------------------- gate passes (D2)
// Stateless HMAC pass: `<ts36>.<nonce>.<sig>` signed with the Turnstile
// secret (D4). Tamper-proof, replayable until expiry — fine, because the
// per-IP budget below is the real credit guard.

export function signGatePass(nowMs: number, secret: string): string {
  const ts = Math.floor(nowMs / 1000).toString(36);
  const nonce = randomBytes(8).toString("hex");
  const body = `${ts}.${nonce}`;
  const sig = createHmac("sha256", secret).update(body).digest("hex");
  return `${body}.${sig}`;
}

export function verifyGatePass(pass: string | undefined, secret: string, nowMs: number): boolean {
  if (!pass) return false;
  const parts = pass.split(".");
  if (parts.length !== 3) return false;
  const [ts36, nonce, sig] = parts;
  const expected = createHmac("sha256", secret).update(`${ts36}.${nonce}`).digest("hex");
  if (sig.length !== expected.length) return false;
  if (!timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return false;
  const ts = parseInt(ts36, 36) * 1000;
  if (!Number.isFinite(ts)) return false;
  if (ts > nowMs + 60_000) return false; // future passes are nonsense
  return nowMs - ts <= GATE_MAX_AGE_S * 1000;
}

// ----------------------------------------------------------------- ip source

export function extractClientIp(req: Request): string {
  const real = req.headers.get("x-real-ip")?.trim();
  if (real) return real;
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || "anon";
}

// ---------------------------------------------------------------- Turnstile

export async function verifyTurnstile(token: string, secret: string, ip: string): Promise<boolean> {
  try {
    const res = await fetch(SITEVERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ secret, response: token, remoteip: ip }),
      signal: AbortSignal.timeout(5_000),
    });
    const data = (await res.json()) as { success?: boolean };
    return data.success === true;
  } catch (err) {
    // D1 — Cloudflare blips must not lock users out.
    console.warn("[guard] siteverify unreachable, failing open", err);
    return true;
  }
}

// ------------------------------------------------------------ daily budget (D3)

let redisSingleton: Redis | null | undefined;

function budgetStore(): Redis | null {
  if (redisSingleton !== undefined) return redisSingleton;
  if (!budgetConfigured()) return null; // don't cache — envs may appear later
  return (redisSingleton = new Redis({
    url: process.env.UPSTASH_REDIS_REST_URL!,
    token: process.env.UPSTASH_REDIS_REST_TOKEN!,
  }));
}

export function dailyLimit(): number {
  const raw = Number(process.env.AI_DAILY_LIMIT);
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 30;
}

function utcMidnightAfter(nowMs: number): number {
  const day = new Date(nowMs).toISOString().slice(0, 10);
  return Date.parse(`${day}T00:00:00.000Z`) + 86_400_000;
}

export interface BudgetResult {
  limited: boolean;
  retryAfter: number;
}

export async function consumeDailyBudget(
  ip: string,
  nowMs: number,
  limit = dailyLimit(),
): Promise<BudgetResult> {
  const store = budgetStore();
  if (!store) return { limited: false, retryAfter: 0 };
  const midnight = utcMidnightAfter(nowMs);
  const retryAfter = Math.max(1, Math.ceil((midnight - nowMs) / 1000));
  const day = new Date(nowMs).toISOString().slice(0, 10);
  try {
    // Key is app-namespaced so one shared Upstash db can host several projects
    // safely; keys self-delete at UTC midnight via EXPIREAT.
    const key = `aipomo:budget:${day}:${ip}`;
    const count = await store.incr(key);
    if (count === 1) await store.expireat(key, Math.ceil(midnight / 1000));
    return { limited: count > limit, retryAfter };
  } catch (err) {
    // D1 — honest limiting resumes when Redis returns.
    console.warn("[guard] budget store unreachable, failing open", err);
    return { limited: false, retryAfter: 0 };
  }
}

// -------------------------------------------------------------- route wiring

function readCookie(req: Request, name: string): string | undefined {
  const header = req.headers.get("cookie");
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === name) return rest.join("=");
  }
  return undefined;
}

/** Returns null to allow, or a Response to deny (403 gate / 429 budget). */
export async function guardRequest(req: Request, nowMs = Date.now()): Promise<Response | null> {
  const gate = gateConfig();
  if (!gate && !budgetConfigured()) return null;
  if (gate && !verifyGatePass(readCookie(req, GATE_COOKIE), gate.secretKey, nowMs)) {
    return Response.json({ error: "ai_gate_required" }, { status: 403 });
  }
  if (budgetConfigured()) {
    const { limited, retryAfter } = await consumeDailyBudget(extractClientIp(req), nowMs);
    if (limited) {
      return Response.json(
        { error: "ai_limited" },
        { status: 429, headers: { "Retry-After": String(retryAfter) } },
      );
    }
  }
  return null;
}
