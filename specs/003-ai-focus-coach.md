# Spec 003 — AI Focus Coach

**Status:** ✅ Validated (V1–V7 passed, incl. live DeepSeek round-trip + Christian's rating) · **Roadmap:** M3 ✅ · **Date:** 2026-07-30
**Traces:** mission.md (pillar 2, "the app starts feeling like it knows you") · roadmap.md M3 · tech-stack.md (Vercel AI SDK + DeepSeek via `@ai-sdk/deepseek`)

---

## User story

> As a knowledge worker with a couple of weeks of sessions behind me,
> I want the app to notice patterns in *when* and *how* I focus that I can't see myself,
> so I change one habit that actually matters instead of guessing.

## The experience

1. Christian works normally for days. The session log grows silently (already happening since M1).
2. He taps a new **coach** view in the floating dock (alongside **plan** — one dock, two views).
3. With enough data: a stats strip (7-day focus minutes, sessions/day, day streak, best window) + 2–3 AI suggestions written against *his* numbers, each ≤ 2 lines, imperative and specific.
4. With too little data: no AI call at all — an honest empty state ("complete N more focus sessions and I'll have something worth saying").
5. Suggestions are generated on demand via a refresh button and cached; opening the coach never silently burns an API call.

## Requirements — functional

- **F1 — Coach view in the dock.** The floating dock gains a view switcher: `plan | coach`. Same minimal chrome; coach defaults closed. No new floating elements, no navigation away from the timer.
- **F2 — Client-side stats.** A pure module computes aggregates from `loadLog()` + the current task list — **raw session entries never leave the browser**; only the aggregates below are sent to the AI:
  - focus minutes and focus sessions, last 7 days and all-time
  - sessions per active day; current day streak
  - hour-of-day histogram of *completed focus* intervals → best 3-hour window
  - task stats: tasks completed vs created, pomodoros ticked vs estimated
- **F3 — Honesty gate.** If completed focus intervals < **5**, the coach skips the API entirely and renders the empty state with the exact remaining count. Threshold lives in one named constant.
- **F4 — On-demand insight call.** `POST /api/coach` with the F2 stats JSON → DeepSeek → `{ kind: "insights", insights: [{ title, detail }] }` (2–3 items). Same resilience contract as breakdown: off-contract output → friendly `ai_off_contract` state; unreachable → `ai_unavailable`; no key → `ai_not_configured`; 30 s abort → `ai_timeout`. Official provider, default mode (spec 002 lessons apply).
- **F5 — Cached insights.** Last successful insight set + its generation timestamp persist via `storage.ts` (per the seam rule). Coach view renders cache instantly; the refresh button re-computes stats and re-calls F4. Cache key must not collide with existing keys.
- **F6 — Errors keep the cache.** A failed refresh shows the error inline *and keeps the last good insights visible*. No error ever wipes data.

## Requirements — non-functional

- **NF1 — Stats module is pure and unit-tested** (fixed logs in, expected aggregates out) — mirrors parser test discipline from spec 002.
- **NF2 — Prompt contains the word "json"** (DeepSeek json_object constraint, learned in M2); official `@ai-sdk/deepseek`, default types — no explicit `mode:"json"`.
- **NF3 — No background calls.** AI fires only on explicit refresh. Route stays under `maxDuration = 45`, 30 s abort.
- **NF4 — Coach never delays the timer.** Stats computation is synchronous and trivial (≤ a few thousand entries); insight rendering is non-blocking.
- **NF5 — UI: Vercel-minimal dark.** Stats as quiet mono text/lines; suggestions as a plain numbered list; one refresh button. No charts, no gradients, no new colors beyond existing phase accents.

## Decision log — defaults taken, veto any

- **D1 — Coach lives in the dock** (view switcher), not a separate panel or page. Fewer UI atoms; dock is already "where plans and AI live."
- **D2 — Aggregates-only to the AI**, never raw logs. Smaller prompt, privacy posture survives a future cloud backend unchanged (D3/D5 in spec 002 style: door stays open).
- **D3 — Honesty threshold = 5 focus sessions.** Below that, nothing an LLM says is honest. Named constant `MIN_SESSIONS_FOR_COACH`.
- **D4 — Manual refresh only.** Auto-generating on open would charge an API call for a cached-quality answer.
- **D5 — Best window = fixed 3-hour buckets** (00–02, 03–05, …) over completed focus start hours, ties to the earliest bucket — simple to compute, honestly worded ("your focus clusters around …"), no false precision.
- **D6 — Suggestions cap at 3, each ≤ 2 rendered lines.** One habit change at a time; a wall of advice is a chatbot, not a coach.

## Validation — acceptance criteria

- **V1 (honesty)** — fresh browser / cleared storage → coach shows "not enough data" with correct remaining count; **zero network calls** made (verify devtools).
- **V2 (stats truth)** — known-sequence log → every displayed number independently hand-verified (minutes, streak, best window).
- **V3 (insight quality)** — with real accumulated data, refresh → 2–3 suggestions that cite his actual numbers (window, streak, rate); none generic enough to apply to anyone.
- **V4 (cache)** — refresh → reload page → identical insights instantly, no new call.
- **V5 (error honesty)** — key removed → refresh → `ai_not_configured` shown, old insights still visible. Key restored → works.
- **V6 (offline timer)** — timer runs untouched with no network.
- **V7 (Christian rates it)** — ≥ 1 suggestion genuinely worth trying (roadmap M3 done-means).

## Explicitly out of scope (inherit roadmap M3)

- Proactive nudges, mid-session coaching, notifications
- Charts/graphs, weekly reports, export
- Coaching on break habits or sleep; anything not backed by existing logged data

## Test list (drives implementation)

1. Stats: empty log → all zeros, best window `null`, honesty gate closed
2. Stats: log spanning midnight → sessions attributed to *start* day
3. Stats: histogram → correct 3-hour window; ties → earliest window
4. Stats: streak breaks on a gap day; today-only log → streak 1
5. Stats: task aggregates respect done/tick/estimate fields
6. Honesty: 4 focus sessions → gate closed; 5th → opens
7. Parser: good insights JSON → 2–3 items; >3 → capped; off-contract → `ai_off_contract`; empty insights → treated as off-contract
8. Cache: save → load round-trip; failed refresh preserves cache

## Change history

- 2026-07-30 · ✅ **Validated.** 39/39 tests green, clean build. Live: V1 honesty gate shows "0/5 focus sessions" with refresh disabled (zero AI calls) · V2 stats strip hand-verified against seeded 7-session log (175m/7d, streak 4, best ≈ 09–12; break entries excluded) · V3 three insights citing real numbers · V4 cache renders instantly after reload ("updated 1m ago") · 400 zod gate on `/api/coach` confirmed · V7 Christian's rating passed. Amended during dev: D5 buckets fixed (not rolling) — noted in decision log.
