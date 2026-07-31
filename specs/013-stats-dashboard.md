# Spec 013 — Stats & insights dashboard

**Status:** Draft · **Roadmap:** post-MVP backlog · **Date:** 2026-08-01
**Traces:** spec 003 (coach stats: `computeStats`, honesty gate) · spec 008 (interruption logging: `withinFocus`, types) · spec 010 (recap: `computeDayStats`, `dayKey`) · mission.md (G1 daily driver — "learns how *you* focus") · backlog item "Stats/insights dashboard"

## User story

> As someone who wants to know whether my focus is actually improving,
> I want to open one calm screen that shows my real numbers — focus minutes per day, streaks, best hours, what keeps interrupting me — without asking the AI to interpret them,
> so I can see my own trends at a glance and let the coach handle the interpretation.

## Context

- The app already computes rich stats but only **behind the AI**: `computeStats` (spec 003, 7d + all-time) feeds the coach's prompt; `computeDayStats` (spec 010) powers today's recap. Neither is shown to the user as a visual — the coach tab renders a two-line text readout, the recap tab a prose paragraph. The raw numbers live in `ai-pomodoro:log` (`CompletedInterval[]`), `ai-pomodoro:interruptions`, and `ai-pomodoro:tasks`.
- The dock (PlanDock) is the app's single navigation surface: `view: "plan" | "coach" | "recap"`, header tabs in `font-timer` uppercase with lucide icons, each tab re-computing its data when opened (`open` + `view` effect). The dashboard is a fourth tab — no new navigation paradigm.
- Repo convention NF1 (specs 003/010/012): **zero new dependencies** — copy-in the two or three primitives needed (here: an owned SVG bar chart, not a charting library).
- Spec 008 already solved the trickiest join: `withinFocus(interruptions, log)` keeps only interruptions belonging to a *completed* focus session (orphans from abandoned/reset intervals are dropped). The dashboard reuses it verbatim.
- The mission says "no gamification/streaks/leaderboards" (non-goal) — a *streak* counter already exists inside `computeStats` (spec 003) as a coach input. The dashboard shows it as an **informational** number alongside focus minutes and best window; it is not a badge, award, or leaderboard.

## Functional requirements

- **F1 · Stats tab in the dock.** A fourth dock tab (`BarChart` icon, label "stats") joins plan/coach/recap in the header. It re-computes its data every time the tab is opened, exactly like coach and recap (same `open && view` effect pattern). Dock stays the only navigation surface — nothing changes on the timer screen.
- **F2 · Window selector.** Three small buttons: **7d** / **14d** / **30d** (default 7d). The window is inclusive day-count ending today, computed in **local** time (reuses `dayKey`). Everything below respects the window unless marked "all-time".
- **F3 · Daily focus bar chart.** A zero-dependency SVG/CSS bar chart of **focus minutes per day** across the window. Days with no sessions are empty columns (not missing); the tallest bar is marked, and each bar carries an accessible label (`aria-label="Monday: 47 focus minutes"`). The chart is purely visual — no tooltip library, no animation beyond a fade-in.
- **F4 · Stat cards.** A row of quiet numeric cards (font-timer, tabular-nums, muted like coach/recap readouts): **focus sessions** (count), **focus minutes** (sum), **active days** (days with ≥ 1 completed focus), **current streak** (consecutive active days ending today, from `computeStats`'s `dayStreak`), and **best window** (≈ hour-of-day 3h window with most focus, if any). Cards show the window's numbers; streak and best window are all-time (matching spec 003 semantics).
- **F5 · Week-over-week.** A one-line delta: **this week's focus minutes vs. last week's**, e.g. "this week 142m · last week 118m · +20%". Shown only when both weeks have data; if the current week is partial it's still compared honestly (the delta is computed on elapsed days? No — a **per-week raw sum**, labeled clearly). If there is no prior week data, the line is omitted.
- **F6 · Interruption breakdown.** For the window: one row per `INTERRUPTION_TYPES` entry that occurred inside a completed focus session (`withinFocus`), sorted by count, with a proportional bar (width = share of the top type) and the raw count. Types with zero in-window occurrences are omitted. A one-line summary — "3.1 interruptions per focus session" (reuses the coach's formula) — sits above the rows.
- **F7 · Task progress.** Two quiet numbers from the task list: **tasks completed / created**, and **pomodoros ticked / estimated** (sum across all tasks). No task list rendering — just the aggregate pair, matching the coach tab's existing tasks line.
- **F8 · Honesty gate.** With zero completed focus sessions in the window, the dashboard shows the chart's empty columns plus one muted line — "no focus sessions in this window — they'll show up here once you complete one." No zeroed-out fake cards, no chart library fallback. With sessions but zero interruptions, F6 shows "no interruptions logged in this window."

## Non-functional

- **NF1 · Zero new dependencies.** Bar chart is an owned `<svg>`/CSS primitive (repo copy-in convention, e.g. `ui/button.tsx`). No recharts, chart.js, or date library.
- **NF2 · storage.ts stays the only persistence seam.** The dashboard reads via `loadLog`/`loadInterruptions`/`loadTasks`/existing pure modules — it never touches `localStorage` directly, and writes nothing.
- **NF3 · G2 quiet instrument.** Same visual language as coach/recap: `font-timer` uppercase micro-labels, `tabular-nums`, `text-muted-foreground`, small spacings. No toast, no banner, no confetti, no animation beyond a 200ms fade-in on open.
- **NF4 · Pure + testable.** All aggregation lives in one pure module `src/lib/stats/dashboard.ts` (co-located `.test.ts`) taking `(log, interruptions, tasks, now, windowDays)` and returning a serializable structure. The tab component only renders it. `now` is injected so tests are deterministic.
- **NF5 · Cheap.** A recompute is a few passes over ≤ a few hundred entries — well under 1ms. No memoization infrastructure, no caching layer, no API route. Opening the tab is instant even with months of history (the log is small by design).

## Decision log — defaults taken, veto any

- **D1 — A fourth dock tab over a separate page/route.** The dock is the established navigation surface; plan/coach/recap each re-compute on open. A page would need routing, a back affordance, and a second home for a feature that is naturally glanced-at — the dock's exact job.
- **D2 — Dashboard is numbers-only; AI interpretation stays in the coach tab.** The backlog item is "stats/insights dashboard." The coach already exists to interpret. Splitting them keeps the dashboard **free of API calls, latency, and honesty-gate friction** — it always renders. (Traces: coach tab keeps its own F3 honesty gate untouched.)
- **D3 — Owned SVG chart over a library.** One static bar series doesn't justify a dependency (NF1 precedent in specs 003/010/012). SVG gives exact control of the quiet aesthetic.
- **D4 — Window in local calendar days via `dayKey`.** Consistent with the recap's day bucketing; `dayKey` already converts `Date.now()` → `YYYY-MM-DD` in local time. No timezone handling, no dayjs.
- **D5 — Raw per-week sums for week-over-week (no elapsed-day normalization).** Normalizing a partial week invites fake precision and a rule nobody remembers. A raw "this week 142m" is honest, readable, and matches the app's "honest clock" philosophy (spec 001 NF1). The partial week reads lower — that's true.
- **D6 — Interruptions shown only when joined to completed sessions.** `withinFocus` (spec 008 D4) exists precisely to avoid counting distractions from sessions you abandoned. Reusing it keeps one definition of "a real interruption" across coach and dashboard.

## Validation — acceptance criteria

- **V1 (bar chart):** after finishing a focus session each day for 3 days (with one skipped day in between), the 7d chart shows 3 columns + empty columns for no-focus days; heights proportional to focus minutes; the tallest is visually marked; each column has an accessible label.
- **V2 (window):** switching 7d → 14d → 30d updates the chart, cards, interruption rows, and week-over-week line without reload; selection persists across tab close/reopen within the page load.
- **V3 (stats correctness):** with a known hand-built log, cards match `computeStats`/`computeDayStats` outputs for the same window (focus sessions, focus minutes, active days, streak, best window); week-over-week arithmetic is correct.
- **V4 (interruptions):** 2 logged interruptions inside completed focus sessions + 1 logged inside an abandoned interval → the dashboard shows 2, with correct per-type counts and proportional bars; "per focus session" ratio matches the coach's formula.
- **V5 (honesty):** fresh profile → empty chart columns + the "no focus sessions in this window" line, no zeroed cards; after 1 focus with no interruptions → F6's "no interruptions logged" line appears.
- **V6 (regression):** existing suites green (149 tests + new dashboard suite); `bun run build` green; prod server serving (GET / 200); coach/recap tabs render unchanged.

## Explicitly out of scope

- Charts beyond the daily focus-minutes bar (no line/area/pie/heatmap; interruption rows are simple proportional bars, not a chart)
- Export, sharing, screenshots, or printing
- Projections/forecasts, "focus score", or any synthesized metric not directly derived from logged data
- Per-task dashboards, task analytics beyond the F7 aggregate pair
- Period presets beyond 7/14/30; custom date ranges; month view
- Server-side aggregation, persistence of derived stats, or an API route
- Cloud sync / cross-device history (its own backlog item)

## Test list (drives implementation)

1. `dashboard.ts` window bucketing: local-day boundaries (UTC + offset cases), inclusive window, days-with-no-focus render as empty buckets
2. `dashboard.ts` aggregation: sessions/minutes/active-days totals match `computeStats` for the same inputs; week-over-week sums + delta; all-time streak & best window passthrough
3. `dashboard.ts` interruptions: `withinFocus` join, per-type counts, per-session ratio; zero-type omission; no sessions → empty series
4. `dashboard.ts` tasks: completed/created + pomodoros ticked/estimated aggregates over the stored list
5. `dashboard.ts` edge cases: empty log, single entry, log containing only breaks (no focus), future-dated entries ignored, junk entry shapes
6. Regression: full suite green; build green; prod server GET / 200

## Change history

- 2026-08-01 · Draft v1.
