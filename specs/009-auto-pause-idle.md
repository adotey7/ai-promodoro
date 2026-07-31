# Spec 009 — Auto-pause on idle / away

**Status:** Draft · **Roadmap:** post-MVP · **Date:** 2026-07-31
**Traces:** spec 005 (chime/notify path, N3 machine purity) · spec 001 (F7 restore-on-return) · timer hook tick design (`usePomodoro` 250ms tick)

## User story

> As someone who starts a pomodoro and then walks away,
> I want the timer to honestly stop when I'm gone,
> so a "completed" session still means *I actually focused* — my streak and stats don't lie.

## Context

- When the tab is **hidden**, throttling (browsers clamp hidden-tab timers to ~1/min) or **suspension** (tab discarding) makes wall-clock-derived state drift far from a usable countdown. A run meant for 25 focused minutes can report completion after 40 real minutes of nobody present — inflating streaks (spec 003 `dayStreak`, `focusMinutes7d`).
- The machine (`machine.ts`) is pure and derives everything from an explicit `now`; it has **no** concept of "the user is here". The hook ticks at 250ms and only re-renders on whole-second flips. **The machine does not need to change** — pausing is a hook-level concern.
- Spec 005 F5 requires no timers ever fire while the page is fully hidden; spec 001's F7 restore already handles intervals that ended while the tab was closed.

## Functional requirements

- **F1 · Pause on hidden.** On `visibilitychange → hidden` while a focus interval is *running* (not break, not already paused): start a **grace timer** (≈5s). If the tab is still hidden when it fires, pause the interval via the existing hook action. (5s gives quick-app-switches and HMR blips a free pass.)
- **F2 · No new timers.** The grace countdown runs inside the existing 250ms tick — a plain `hiddenAt` timestamp checked on each tick, exactly like the wall-clock second flip. No `setTimeout`, no extra browser scheduling. Timer never fires while hidden (spec 005 F5 preserved).
- **F3 · No auto-resume.** Returning to the tab shows the paused state with a *visible* "paused while you were away" hint; **resume is always a user tap.** A `resume` after a hidden-pause is just the normal action — no magic, no surprising state changes.
- **F4 · Idle Detection (progressive enhancement).** If `IdleDetector` is available *and* permission was granted (requested from a user start gesture, following spec 005 F3's pattern), pause after **60s** of *actual* user inactivity *while visible* (same hidden-while-running condition; pause is monotonic — once paused, stays paused). Optional, fully absent-safe.
- **F5 · Interval integrity.** `plannedMin` and the completion path are untouched; `usePomodoro` pausing writes the same `state.paused` the manual pause button writes. The wall-clock model keeps duration math honest (spec 001 F6). If a hidden interval would have completed before return, the existing `restore()` auto-completes it on hydrate (spec 001 F7) — **unchanged**.

## Non-functional

- **NF1 · Machine purity preserved** — zero edits to `machine.ts`; all changes live in the hook (tick + `visibilitychange` listener).
- **NF2 · Zero new dependencies.**
- **NF3 · No behavior change for focused tabs** — visibility paths only; the "beforeunload → pause" safety (spec 001) still covers reloads.
- **NF4 · Honest stats by construction** — the fix is *preventive* (the run simply doesn't count when nobody's present), so no schema or coach changes are needed.

## Decision log — defaults taken, veto any

- **D1 — Pause (not abort) on hidden.** Aborting loses the session; pausing is reversible and reuses existing state. The user's intent to run again is a tap away.
- **D2 — No auto-resume.** The subtle trap of this feature is "resume on return" making fake focus *easier*, not harder. A tap is the whole point.
- **D3 — Wall-clock pause (grace = 5s)** over activity sensing inside the tab: activity sensors (mouse/keys) misfire on backgrounded/headless tabs and cost listeners; visibility is a browser-guaranteed signal. Idle Detection (F4) is the opt-in refinement.
- **D4 — Pause is monotonic while hidden:** once the interval is paused by this feature it stays paused until the user resumes, even if the tab flickers visible mid-hide. Avoids resume-race bugs.

## Validation — acceptance criteria

- **V1 (hidden pause):** start focus → switch tab (or `document.hidden` via DevTools) → 5s later the interval is `paused`, countdown frozen, no chime/notification fired; returning shows the paused state + hint.
- **V2 (no auto-resume):** return to tab → still paused; only a tap resumes and the countdown continues from the frozen time.
- **V3 (completion honesty):** hide near end-time so restore would complete → the interval completes via the normal `restore()` path on return (stats unchanged), and no hidden-tab timer fired.
- **V4 (Idle Detection):** when available + granted, 60s of *visible* inactivity pauses; without permission, behavior is identical to F1 (hidden-only).
- **V5 (regression):** manual pause/resume/complete flows and spec 005 cue tests green; machine tests untouched and green.

## Explicitly out of scope

- Auto-resume (D2) or auto-extend
- Per-user pause-duration settings (single 5s default now)
- Background activity sensing beyond the Idle Detection enhancement
- Any stats/log schema change

## Test list (drives implementation)

1. Hook: hidden > grace → state.paused; hidden < grace then visible → still running
2. Hook: monotonic pause (flicker back to visible mid-hide → stays paused); no auto-resume on visibilitychange visible
3. Hook: hidden near end-time → no chime/notify (spec 005 F5); restore() completes on next hydrate
4. Pure: no machine.ts change — run existing machine suite untouched
5. Idle Detection: mocked detector path (granted → pause at 60s; denied → no-op)

## Change history

- 2026-07-31 · Draft v1.
- 2026-07-31 · Implemented: `away.ts` pure module (grace boundary, monotonic pause, absent-safe IdleDetector), hook wiring (hiddenAt ref + tick check + idle hook from start gesture), "paused while you were away" hint. Validation: 109/109 tests (9 new in `away.test.ts`), build green, machine suite untouched.
