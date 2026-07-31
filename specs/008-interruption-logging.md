# Spec 008 — Interruption logging (distraction-aware coach)

**Status:** Draft · **Roadmap:** post-MVP (extends M3 coach) · **Date:** 2026-07-31
**Traces:** mission.md (pillar 2 — "learns how *you* focus") · spec 003 (coach aggregates + honesty gate) · spec 001 (session log)

## User story

> As someone mid-focus who keeps getting pulled away,
> I want to log a distraction with one quiet tap and keep going,
> and I want the coach to eventually tell me what's *actually* stealing my focus —
> so I fix the real interruption, not the one I guess at.

## Context

- The session log records completed intervals only (`{ type, startedAt, plannedMin, completedAt }`); **nothing captures *why* focus breaks**. Resets aren't logged (spec 001 D3).
- The coach (spec 003) already proves aggregates-only-to-AI + an honesty gate; this spec feeds it a missing dimension. Mission pillar 2 says the app "learns how you focus" — interruption data is the largest hole in that claim.
- Timer aesthetics are deliberately quiet (spec 005 F5): the interruption control must be **one quiet tap, never a modal**.
- Storage seam + pure-module discipline apply exactly as in `tasks/` and `coach/`.

## Functional requirements

- **F1 · Quiet interruption control.** While a *focus* interval runs, a small ghost button appears near the timer controls (e.g., `CircleDashed` icon, `aria-label="log a distraction"`). Click opens a compact inline picker of six fixed types: `notifications | social | noise | people | hunger | other`. A second tap records and the picker closes. **The timer keeps running, untouched.**
- **F2 · Friction budget.** No form, no text input, no modal. Picker closes on outside-click or ~6s idle. Keyboard: `D` during focus opens the picker. Nothing animates beyond the existing phase accents.
- **F3 · Data model (pure module `src/lib/interruptions/`).** `Interruption = { id, focusStartedAt, type, atMs }`, where `focusStartedAt` = the running interval's `state.intervalStartedAt`. Written **immediately** on tap via the storage seam (`ai-pomodoro:interruptions`) — crash-safe, nothing lost on tab close.
- **F4 · Orphan semantics.** Abandoned intervals (reset) leave records with no matching completed session; the coach joins by `startedAt` against **completed focus intervals only**, so orphans are ignored. No deletion path needed.
- **F5 · Coach integration.** `computeStats` (spec 003) gains interruption aggregates over completed focus sessions: `interruptions7d`, `interruptionsPerFocusSession` (7d), `topInterruptionType` (7d). `coachStatsSchema` and the `/api/coach` prompt are extended; the prompt is instructed to ground any distraction advice in these numbers and to use only the fixed type names.
- **F6 · Distraction honesty gate.** The coach offers distraction advice only when focus sessions ≥ `MIN_SESSIONS_FOR_COACH` (**5**) **and** interruptions ≥ `MIN_INTERRUPTIONS_FOR_COACH` (**3**, named constant). Below either threshold, no interruption claims — the existing honesty gate (spec 003 F3) already keeps generic advice out.
- **F7 · Insight surface.** Suggestions may now cite the stats ("social hit you 3× in your morning sessions — try a phone-off first pomodoro"). Still ≤ 3 suggestions (spec 003 D6).

## Non-functional

- **NF1 · Timer machine untouched** (spec 005 N3 discipline): interruption logging is additive; `usePomodoro`'s tick/completion paths are unchanged.
- **NF2 · Zero new dependencies.**
- **NF3 · Pure + unit-tested module; defensive restore** (junk JSON → empty), mirroring `restoreTaskList` / `loadCoachCache`.
- **NF4 · UI stays quiet:** no badges on the timer, no new colors, no interruption count visible during focus (stats live in the coach view only).

## Decision log — defaults taken, veto any

- **D1 — Separate interruption store keyed by `focusStartedAt`, not embedded in log entries.** Written at tap-time (crash-safe); the coach joins by `startedAt`. Avoids reshaping the validated `CompletedInterval` log contract and its restore path.
- **D2 — Fixed six types over free text.** A category pick is fast (a distraction mustn't cost focus time); free text burns the exact willpower this feature protects. The AI is constrained to the fixed set — it must never invent types.
- **D3 — No discard on reset.** Orphans are harmless (join ignores them), honest (the attempt did happen), and deletion logic is complexity we don't need.
- **D4 — Orphans excluded from advice.** Insights are only grounded in interruptions inside completed focus sessions.

## Validation — acceptance criteria

- **V1 (UX):** quick-durations focus → `D` (or tap) opens the picker → tap a type → picker closes, timer still running, countdown unaffected.
- **V2 (data truth):** 3 interruptions logged inside one completed focus session → `loadInterruptions()` returns 3 records with correct `focusStartedAt`/`type`/`atMs`; a page reload keeps them.
- **V3 (orphans):** log 2 interruptions then reset → records persist, but coach stats count only interruptions inside completed sessions (these 2 are ignored).
- **V4 (coach honesty):** ≥ 5 focus sessions + ≥ 3 interruptions → a distraction insight appears citing real numbers; below either threshold → no distraction claim appears in any insight.
- **V5 (regression):** full suite green.

## Explicitly out of scope

- Free-text interruption reasons or user-defined categories
- A visual session timeline / retrospection UI (backlog)
- Mid-session coaching nudges (spec 003 explicitly cut — unchanged)
- Auto-detection of distractions (not honestly possible client-side)

## Test list (drives implementation)

1. Pure: record/list; join (`withinFocus`) matches interruptions to completed focus sessions by `startedAt`; junk restore → `[]`
2. Stats: `interruptions7d`, `interruptionsPerFocusSession`, `topInterruptionType` correct for a seeded log; orphans excluded; ties → first-seen type
3. Honesty gate: 4 focus + 9 interruptions → no distraction advice; 5 focus + 2 interruptions → none; 5 focus + 3 → allowed
4. Storage: round-trip persistence; `ai-pomodoro:interruptions` never collides with existing keys
5. Regression: coach + stats suites green (schema change is additive)

## Change history

- 2026-07-31 · v2 — hover/focus tooltip on the ghost button + "what pulled you away?" caption inside the picker, so the control reads as a distraction logger without adding permanent chrome (NF4 preserved).
- 2026-07-31 · Draft v1.
