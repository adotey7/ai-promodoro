// Spec 006 V1 — guard unit tests. Env-guard seams mean each case stubs only
// the envs it needs; Upstash + siteverify traffic is mocked at fetch level.

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  consumeDailyBudget,
  extractClientIp,
  guardRequest,
  signGatePass,
  verifyGatePass,
  verifyTurnstile,
} from "@/lib/guard";

const SECRET = "test-turnstile-secret";

function reqWith(headers: Record<string, string>): Request {
  return new Request("http://localhost/api/chat", { method: "POST", headers });
}

function stubGateEnvs() {
  vi.stubEnv("TURNSTILE_SECRET_KEY", SECRET);
  vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "site-key");
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("gate pass sign/verify", () => {
  it("roundtrips a fresh pass", () => {
    const now = Date.now();
    expect(verifyGatePass(signGatePass(now, SECRET), SECRET, now)).toBe(true);
  });

  it("rejects tampered passes, wrong secrets, and malformed input", () => {
    const now = Date.now();
    const pass = signGatePass(now, SECRET);
    const [ts, nonce, sig] = pass.split(".");
    expect(verifyGatePass(`${ts}.deadbeefdeadbeef.${sig}`, SECRET, now)).toBe(false);
    expect(verifyGatePass(pass, "other-secret", now)).toBe(false);
    expect(verifyGatePass("not-a-pass", SECRET, now)).toBe(false);
    expect(verifyGatePass(undefined, SECRET, now)).toBe(false);
    expect(verifyGatePass("", SECRET, now)).toBe(false);
  });

  it("rejects expired and future passes", () => {
    const now = Date.now();
    const expired = signGatePass(now - (18 * 60 * 60 + 61) * 1000, SECRET);
    expect(verifyGatePass(expired, SECRET, now)).toBe(false);
    const future = signGatePass(now + 5 * 60_000, SECRET);
    expect(verifyGatePass(future, SECRET, now)).toBe(false);
  });
});

describe("extractClientIp", () => {
  it("prefers x-real-ip, then first x-forwarded-for, then anon", () => {
    expect(extractClientIp(reqWith({ "x-real-ip": "1.2.3.4", "x-forwarded-for": "9.9.9.9" }))).toBe("1.2.3.4");
    expect(extractClientIp(reqWith({ "x-forwarded-for": "9.9.9.9, 8.8.8.8" }))).toBe("9.9.9.9");
    expect(extractClientIp(reqWith({}))).toBe("anon");
  });
});

describe("verifyTurnstile", () => {
  it("maps siteverify success through", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ success: true })),
    );
    await expect(verifyTurnstile("tok", SECRET, "1.2.3.4")).resolves.toBe(true);
  });

  it("fails closed on a bad token but open when Cloudflare is unreachable (D1)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ success: false })));
    await expect(verifyTurnstile("bad", SECRET, "1.2.3.4")).resolves.toBe(false);
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("network down"))));
    await expect(verifyTurnstile("tok", SECRET, "1.2.3.4")).resolves.toBe(true);
  });
});

describe("guardRequest decision matrix", () => {
  it("allows everything with no envs configured", async () => {
    await expect(guardRequest(reqWith({}))).resolves.toBeNull();
  });

  it("403s without a pass when the gate is configured, allows with one", async () => {
    stubGateEnvs();
    const denied = await guardRequest(reqWith({}));
    expect(denied?.status).toBe(403);
    await expect(denied?.json()).resolves.toEqual({ error: "ai_gate_required" });

    const now = Date.now();
    const ok = await guardRequest(reqWith({ cookie: `ap_gate=${signGatePass(now, SECRET)}` }));
    expect(ok).toBeNull();
  });
});

describe("daily budget", () => {
  function stubUpstash(results: number[]) {
    let i = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: unknown, init?: { body?: unknown }) => {
        // Upstash REST: command arrives either in the URL path or as a JSON
        // array body — tolerate both, we only care about distinguishing INCR
        // from EXPIREAT.
        const text = `${String(url)} ${String(init?.body ?? "")}`.toLowerCase();
        const isExpire = text.includes("expireat");
        const result = isExpire ? 1 : results[Math.min(i++, results.length - 1)];
        // The client auto-pipelines and always expects an array of results.
        return Response.json([{ result }]);
      }),
    );
  }

  it("is a no-op without Upstash envs", async () => {
    await expect(consumeDailyBudget("1.2.3.4", Date.now(), 1)).resolves.toEqual({
      limited: false,
      retryAfter: 0,
    });
  });

  it("limits beyond the daily cap with a midnight Retry-After (D3)", async () => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://upstash.example");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "tok");
    stubUpstash([1, 2]);
    const before = new Date("2026-07-30T12:00:00.000Z").getTime();
    expect(await consumeDailyBudget("1.2.3.4", before, 1)).toEqual({ limited: false, retryAfter: expect.any(Number) });
    const res = await consumeDailyBudget("1.2.3.4", before, 1);
    expect(res.limited).toBe(true);
    expect(res.retryAfter).toBe(12 * 60 * 60); // noon UTC → midnight
  });

  it("fails open when Upstash is unreachable (D1)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("redis down"))));
    await expect(consumeDailyBudget("1.2.3.4", Date.now(), 1)).resolves.toEqual({
      limited: false,
      retryAfter: 0,
    });
  });
});
