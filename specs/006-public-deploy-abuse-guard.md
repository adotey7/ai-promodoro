# Spec 006 — Public deployment + AI abuse guard

**Status:** Draft · **Roadmap:** post-MVP ops (deploys the shipped MVP) · **Date:** 2026-07-30

## User story

As the owner, I want to deploy the app publicly on my own Vercel account without strangers burning my DeepSeek credits; as a visitor, I want the protection to be invisible (one silent human-check the first time I use AI, then nothing) — Christian

## Context

- Three AI routes exist, all server-side-keyed and unauthenticated: `POST /api/chat`, `POST /api/breakdown`, `POST /api/coach`. Payloads already zod-capped.
- Decision (locked with owner): **Cloudflare Turnstile gate + per-IP daily rate limit via Upstash Redis.** No user accounts, no BYOK.
- Deployment is Vercel CLI (`vercel`) from this repo — no GitHub remote required.

## Functional requirements

- **F1 — Gate verify endpoint `POST /api/gate`:** body `{ token }`; verifies against Cloudflare siteverify (5s timeout); on success sets httpOnly cookie `ap_gate` = `timestamp.nonce.signature` (HMAC-SHA256 with `TURNSTILE_SECRET_KEY`), max-age 18h, sameSite=lax, secure in prod. Stateless — no token storage.
- **F2 — Server guard in all three AI routes:** when `TURNSTILE_SECRET_KEY`+`NEXT_PUBLIC_TURNSTILE_SITE_KEY` are set, a valid `ap_gate` cookie is required; missing/invalid → `403 { error: "ai_gate_required" }`. Env-guarded: without secrets the app behaves exactly as today (local dev friction-free).
- **F3 — Daily AI budget:** when Upstash envs are set, every AI route consumes from a shared budget of `AI_DAILY_LIMIT` (default **30**) calls per UTC day per client IP, via Upstash Redis `INCR` + `EXPIREAT` (fixed window, resets UTC midnight). Over budget → `429 { error: "ai_limited" }` + `Retry-After` seconds to midnight. IP source: `x-real-ip` → first `x-forwarded-for` → `"anon"`.
- **F4 — Client gate UX:** when any AI call returns `ai_gate_required`, the PlanDock renders the Turnstile widget (managed mode, compact, `interaction-only`) inline in place of the composer with one line "quick human check"; on success → `POST /api/gate` → automatically retry the pending action once; after that, invisible for 18h. *(Corrected during implementation: there is no background coach call — both coach and chat fire from explicit dock clicks (spec 003 D4), so the same inline gate panel serves both views.)*
- **F5 — Deploy runbook:** deploy via Vercel CLI to owner's account; set envs (`DEEPSEEK_API_KEY`, `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, optional `AI_DAILY_LIMIT`); update `.env.example` + README deployment section.

## Non-functionals

- **N1:** the DeepSeek key and both secrets never reach the client bundle; only `NEXT_PUBLIC_TURNSTILE_SITE_KEY` is public (by design).
- **N2:** guards add <100ms p95 latency (siteverify runs only once per 18h per browser; limiter is one Upstash REST roundtrip).
- **N3:** `Retry-After` and the 403/429 codes are the machine-readable contract; UI copy stays human ("daily AI limit reached — resets at midnight" / "quick human check").

## Decisions

- **D1 — Fail-open on infra outage:** if Upstash or siteverify can't be reached, log a warning and allow the request (attacker can't remotely down our infra; users shouldn't be blocked by a Redis blip). Honest rate limiting resumes when infra returns.
- **D2 — Gate cookie is a pass, not an identity:** HMAC binds timestamp+nonce only; tamper-proof, replayable within 18h. Acceptable because the **real** credit guard is the per-IP daily budget — the Turnstile layer just keeps bulk-bots from eating strangers' limits.
- **D3 — Fixed window over sliding window:** resets at UTC midnight → predictable, explainable ("resets at midnight"), and `Retry-After` is exact.
- **D4 — One secret to manage:** gate HMAC reuses `TURNSTILE_SECRET_KEY`; rotating that secret invalidates all passes (harmless: users re-check once).
- **D5 — Dependencies:** add `@upstash/redis` (REST client) and `@marsidev/react-turnstile` (handles script loading, expiry, reset); no other new deps.

## Validation

1. Unit: cookie sign/verify roundtrip + tamper rejection; IP extraction precedence; guard decision matrix (no-envs → allow; configured + no cookie → 403; cookie → allow; N+1th call → 429). Route-level 403/429 paths with mocked fetch.
2. Live local with real secrets: ungated AI call → gate widget appears → verify → retry succeeds; set `AI_DAILY_LIMIT=2` → third call 429s with correct `Retry-After`; dev without envs unchanged (all existing tests green).
3. Deployed preview on Vercel: manifest/icons still 200 (spec 005), gate flow works over HTTPS, `Secure` cookie present.
4. Owner UAT: use the deployed app end-to-end as a stranger would.

## Out of scope

- Accounts/auth, per-user budgets, BYOK, abuse analytics dashboards, WAF rules (Vercel Attack Challenge Mode can be flipped on in the dashboard anytime, it's orthogonal).
- Timer, tasks, coaching model behavior — untouched.

## Test list

1. `src/lib/guard.test.ts` — sign/verify/tamper, ip precedence, decision matrix
2. prompt content unchanged (existing parser/coach tests stay green untouched)
3. `data-ai="coach"` untouched — no coach DOM changes (gate failure is silent by design)
4. Regression: full suite green; build passes
