# Spec 001 — Core Pomodoro Timer

**Status:** ✅ Validated 2026-07-30 (V1–V6 passed; UI redesigned once per V6 feedback — "quiet instrument") · **Roadmap:** M1 · **Date:** 2026-07-30
**Traces:** mission.md (problems 1–2, goals G1/G3) · roadmap.md M1

---

## User story

> As a knowledge worker who struggles to start and sustain focus,
> I want a timer that walks me through work/break cycles automatically,
> so that what to do next is never a decision I have to make.

## Requirements — functional

| # | Requirement |
|---|-------------|
| F1 | Explicit state machine: `idle(next)` → `running` ⇄ `paused` → `idle(next)` — one state variable, no scattered booleans |
| F2 | Durations: 25 min focus, 5 min break, and a 15 min **long break** after every 4th completed focus (classic Pomodoro) |
| F3 | Controls: **Start**, **Pause/Resume**, **Reset** (abandon interval, return to idle without logging) |
| F4 | Intervals auto-*end*; the next interval is queued and shown, but starts only when the user presses Start (see D2) |
| F5 | Display: remaining `mm:ss`, current interval type, and completed-focus count — Focus/Break/Paused visually unmistakable (color + label, readable at a glance) |
| F6 | Session log: every *naturally completed* interval (focus and break) is appended via `storage.ts` → `{ id, type, startedAt, plannedMin, completedAt }` |
| F7 | Refresh resilience: on reload mid-interval, restore exact remaining time (persist an `endsAt` timestamp; recompute on load — never trust a ticked counter) |
| F8 | Browser tab title mirrors remaining time + interval type |

## Requirements — non-functional

| # | Requirement |
|---|-------------|
| NF1 | Correct under background tabs/CPU sleep: all timing derives from `Date.now()` vs `endsAt`, not interval counting |
| NF2 | Fully offline: zero network requests for any timer function (mission G3) |
| NF3 | Timer logic + storage are pure modules, unit-testable with no DOM |

## Decision log — defaults taken, veto any

| # | Decision | Alternative | Why this default |
|---|----------|-------------|------------------|
| D1 | Long break (15 min) after every 4th focus | No long breaks | Classic Pomodoro; prevents marathon burnout |
| D2 | Next interval waits for manual Start | Auto-start next interval | Starting is a conscious act; kills zombie half-breaks where you're away from the desk |
| D3 | Reset/abandon logs nothing | Log partial sessions | Coach (M3) needs clean data: only real completions count |
| D4 | Dev aid: duration overrides via URL query (`?focus=30s&break=10s&long=20s`) | Wait 25 real minutes to test | Validation & dev sanity; not linked in the UI |
| D5 | Persistence model: rebuild state from `{ status, endsAt, pausedRemainingMs, focusCount }` | Store tick values | Survives refresh, tab sleep, laptop lid |

## Validation — acceptance criteria

- [ ] V1 — Run `?focus=30s&break=10s&long=20s`: every transition of F1–F4 works; manual Start gates each interval
- [ ] V2 — Refresh mid-focus → remaining time resumes within ±2 s; V2b — refresh while paused → still paused, correct remainder
- [ ] V3 — Complete a focus → log entry with all F6 fields; Reset mid-focus → **no** entry
- [ ] V4 — `bun run test` green: state-machine transitions, long-break-after-4th, storage round-trip, endsAt restore math
- [ ] V5 — DevTools network tab shows **zero** requests during a full cycle
- [ ] V6 — From across the room you can tell Focus vs Break vs Paused at a glance (human judgment — your call, Christian)

## Explicitly out of scope (inherit roadmap M1)

Tasks · AI · sounds/notifications · settings UI · statistics

## Test list (drives implementation)

1. idle → running → paused → running → completes → idle(next=break)
2. 4th focus completion queues long break, not short break
3. Reset from every state clears without logging
4. `storage.ts`: save → reload → identical log
5. endsAt math: `remaining = endsAt − now`, clamps at 0
