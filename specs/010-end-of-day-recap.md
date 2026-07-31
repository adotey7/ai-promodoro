# Spec 010 — End-of-day recap

**Status:** Draft · **Roadmap:** post-MVP · **Date:** 2026-07-31
**Traces:** spec 003 (AI coach: aggregates-only, honesty gates, cached insights) · spec 005 (M3) · mission.md (pillar 2 — "learns how *you* focus")

## User story

> As someone closing my laptop after a workday,
> I want one honest sentence about how my day of focus actually went,
> so I end the day with a reflection, not just a streak count.

## Context

- Spec 003 gave the coach a **7-day** lens with insights. The recap is its **single-day** sibling: a concrete "what today was" grounded in real numbers, not a vibe.
- Aggregates-only + honesty gates (spec 003 F3, D4) proved themselves in `/api/coach`; the recap must follow the same posture — the AI sees a bounded day-stats payload, nothing else.
- The dock already holds two views (`plan | coach`, `PlanDock.tsx`); a third tab is the natural home. `computeDayStats` is a pure sibling of `coach/stats.ts`.

## Functional requirements

- **F1 · Recap view.** A third dock tab `plan | coach | recap`. Button fetches a fresh recap; once fetched, content is cached for the day.
- **F2 · Day stats (pure module `src/lib/recap/stats.ts`).** `computeDayStats(log, now) → DayStats` over completed focus intervals (the log is pure, monotonic, and keyed by `startedAt`):
  - `date` (day key), `completedIntervals`, `focusMinutesTotal`, `breakMinutesTotal` (breaks after completed focuses only — honest accounting), `completedPomodoros` (25m-equivalents), `longestFocus`, `bestWindow` (3-hour bucket, reused from `coach/stats.ts`), `tasksCompleted` (from task model events if present, else omitted)
- **F3 · `POST /api/recap`.** Request body: `DayStats` (zod `dayStatsSchema`). Guards: `guardRequest(req)` (spec 006) + `minLength(1)`; second `parseRecap` normalizer; errors map to the shared AI error codes (503/422/504/502/400). Returns `{ recap }` ≤ ~200 words.
- **F4 · Honesty gate (today only).** With **≥ 1** completed focus interval today, the prompt *mandates* citing ≥ 2 real numbers from the payload. With **0**, the AI never runs — the UI shows the honest empty state **"no focus yet today"** with a prompt to go start one. (Day granularity, not the 5-session coach gate — a single completed pomodoro is already "a day".)
- **F5 · Cache + refresh.** Day-keyed cache in localStorage (`ai-pomodoro:recap`, keyed by `date`), mirroring `loadCoachCache`/`saveCoachCache`. One "Refresh" button re-asks today's recap; errors **preserve the cached recap** and surface a message (spec 003 F8 pattern). Cache is per-day; a new day shows the empty state until refetched.

## Non-functional

- **NF1 · Zero new dependencies.** Reuses the Vercel AI SDK + DeepSeek setup from spec 003.
- **NF2 · Aggregates only to the AI** — the payload is the bounded `DayStats`; no raw log entries, no task names (mission G3).
- **NF3 · Pure + unit-tested stats module**; storage access via `storage.ts` seam only.
- **NF4 · Max duration/`AbortSignal.timeout`** on the route, matching `/api/coach` (spec 003 D5).

## Decision log — defaults taken, veto any

- **D1 — Second AI route, not a coach mode.** The recap is a different *posture* (day vs 7d, daily ritual vs on-demand). A separate route keeps both prompts simple and individually testable; it shares guards and error mapping so maintenance stays cheap.
- **D2 — Day-keyed cache, no timezone guessing.** `date` is computed from the client's local `now` at request time; the key makes "a day" unambiguous and refreshable.
- **D3 — Honest empty state over "low-data" AI chatter.** With 0 intervals, running the AI would produce fluff that violates the honesty gate philosophy. Say the true thing instead. A "vibe recap" with no focus is a toy, not a feature.
- **D4 — ≥1 interval = enough for a recap.** Unlike the coach's 5-session gate (advice), a recap is *reportage* — it can be true with one completed pomodoro. This is deliberate; veto if you want parity with the coach gate.

## Validation — acceptance criteria

- **V1 (empty day):** a day with no completed intervals → empty state shown; `/api/recap` not called; no spinner hang.
- **V2 (normal day):** seed ≥ 1 completed focus interval → recap cites ≥ 2 real numbers from the day (numbers match `computeDayStats` output exactly).
- **V3 (cache):** fetched recap persists across reload; same-day re-fetch shows cached content instantly; "Refresh" replaces it; a failed refresh keeps the cached recap.
- **V4 (AI guard):** bad payload → 400; Turnstile fail → 403/`guardRequest` behavior per spec 006; timeouts → 504 with cached recap preserved.
- **V5 (regression):** coach + stats suites green; dock still renders `plan | coach` normally.

## Explicitly out of scope

- Multi-day / weekly recap (backlog)
- Recap sharing or export
- Chart/heatmap visualizations
- Timezone-aware "day" setting

## Test list (drives implementation)

1. Pure `computeDayStats`: seeded log → all fields correct; empty log → zeros; breaks only counted after completed focuses; `bestWindow` reuse
2. Route: happy path returns recap; zod rejection → 400; `parseRecap` ParserError → 422; guard → spec 006 codes
3. Honesty gate: 0 intervals → empty state, no fetch
4. Cache: per-day key isolation (yesterday ≠ today), refresh replaces, error preserves
5. UI: third dock tab renders; "no focus yet today" empty state; button states (loading/error/refresh)

## Change history

- 2026-07-31 · Draft v1.
- 2026-07-31 · Implemented v1. `computeDayStats`/`dayKey` in `src/lib/recap/stats.ts` (pure, tested); `POST /api/recap` in `src/app/api/recap/route.ts` (guardRequest, dayStatsSchema 400 gate, parseRecap second gate, AbortSignal.timeout 30s); day-keyed recap cache in `src/lib/storage.ts` (RECAP_KEY, junk→null); third "recap" tab in PlanDock with honesty gate (0 intervals → no fetch), Turnstile handling, cache-preserving refresh.
