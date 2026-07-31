# Roadmap

**Status:** ✅ Approved v1 (milestones detailed; Bun replaces npm) · **Date:** 2026-07-30
**Legend:** ⬜ pending · 🟡 in progress · ✅ done · ❌ cut

> **MVP definition:** a timer that runs the full focus loop **+ one AI feature that feels
> magical** (task breakdown). Everything below the MVP line is post-MVP. It is *cuttable*
> until it has its own approved feature spec.

| # | Milestone | Spec | Size | Status |
|---|-----------|------|------|--------|
| M0 | Project scaffold | — | S | ✅ |
| M1 | **Core Pomodoro timer** (no AI) | specs/001-core-pomodoro-timer.md | M | ✅ |
| — | **━━━ MVP LINE ━━━** | | | |
| M2 | **AI task breakdown** (pillar 1) | specs/002-ai-task-breakdown.md | M | ✅ |
| 🏁 | **MVP COMPLETE** — M0–M2 validated per SDD Step 4 | | | ✅ |
| M3 | AI focus coach v1 (pillar 2) | specs/003-ai-focus-coach.md | M | ✅ |
| M4 | Conversational planner (pillar 3) | specs/004-conversational-planner.md | L | ✅ |

> **Depth rule:** this table tracks *status*; the sections below define *scope*.
> Full acceptance criteria/edge cases are deliberately NOT here — they live in the
> feature spec, written just before that milestone starts (specs change less when
> written with fresh knowledge).

## Milestone details

### M0 — Project scaffold ✅ validated 2026-07-30
**Goal:** a clean, running skeleton so every feature starts from a stable base.
- `create-next-app --use-bun` (App Router, TS strict) + Tailwind + shadcn/ui
- App shell (header, centered content area) served at `localhost:3000`
- `git init` — we need diffs for the human-review step
- Vitest configured with one passing sanity test
- `src/lib/storage.ts` interface stubbed (unused but present — the seam matters)
- `.env.local` gitignored; `DEEPSEEK_API_KEY` documented in README

**Out of scope:** any timer logic, any visual polish beyond a functional shell.
**Done means:** `bun run dev` shows the shell, `bun run test` (Vitest — *not* Bun's own runner) is green, `git log` has the initial commit.

### M1 — Core Pomodoro timer (no AI) ✅ validated 2026-07-30 · spec 001
**Goal:** the complete focus loop at daily-driver quality, zero AI — the backbone every pillar hangs on.
- Timer state machine: idle → focusing → short break → back to focusing (pause/resume/reset)
- Default 25 min work / 5 min break, auto-transitioning with unmistakable visual state
- Every completed session saved via `storage.ts` (date, type, duration)
- Unit tests: state machine transitions + storage round-trip

**Out of scope:** tasks, AI, sounds/notifications, custom cycle lengths.
**Done means:** Christian runs a real full cycle, refreshes mid-session and loses nothing, tests stay green.

### M2 — AI task breakdown (pillar 1) ✅ validated 2026-07-30 · spec 002
**Goal:** the first magic moment — paste a goal, get tasks you can start *right now*.
- Goal input → Next.js route handler → DeepSeek structured JSON output
- Task list UI: title + estimated pomodoros per task, checkable
- "Focus on this" attaches a task to the timer; completed sessions tick its count
- Graceful failure paths: missing API key / API error / malformed AI JSON all recoverable
- Unit tests: output parser vs good, bad, and truncated JSON

**Out of scope:** streaming, chat, AI-assisted task editing.
**Done means:** paste "write my thesis chapter" → 4–8 startable tasks, ≥ 80% usable (traces mission goal G2). 🏁 **MVP validated.**

### M3 — AI focus coach v1 (pillar 2) ✅ validated 2026-07-30 · spec 003
**Goal:** the app starts feeling like it *knows* you.
- Insights panel aggregates session history (focus time, completion rate, best hours)
- One AI call converts those stats into 2–3 concrete, personal suggestions
- **Honesty rule:** with too little data, the coach says "not enough data yet" — no hallucinated advice

**Out of scope:** proactive nudges, mid-session coaching, notifications.
**Done means:** Christian rates ≥ 1 suggestion as genuinely worth trying.

### M4 — Conversational planner (pillar 3) ✅ validated 2026-07-30 · spec 004
**Goal:** chat your day into existence.
- Multi-turn chat panel backed by DeepSeek
- AI proposes tasks/time blocks; one click applies them to your plan
- Applied plan populates the task list and queues focus sessions

**Out of scope:** calendar sync, multi-day planning, voice input.
**Done means:** plan a real day via chat in ≤ 3 minutes, then execute it with the timer.

## Post-MVP backlog (parking lot — not promised, not scheduled)

- Cloud sync + accounts (Supabase) — flips the `storage.ts` revisit trigger
- ~~Stats/insights dashboard~~ ✅ spec 013 — windowed 7/14/30d bar chart, stat cards, week-over-week, interruption breakdown, task progress (zero AI calls)
- ~~Sound + notification polish~~ ✅ spec 005 · ~~PWA install~~ ✅ spec 005
- ~~Custom cycle lengths / settings UI (volume, toggles) — its own spec after dogfooding~~ ✅ spec 012 — settings & custom cycle lengths
- Mobile (React Native or responsive PWA)
- ✅ Service worker + offline shell + SW-held completion cues (spec 007 — implemented, pending manual offline/suspend validation)
- ✅ Interruption logging — distraction-aware coach (spec 008 — validated 2026-07-31)
- ✅ Auto-pause on idle/away (spec 009 — validated 2026-07-31)
- ✅ End-of-day recap (spec 010)
- ✅ Ambient soundscapes — synthesized, zero-asset (spec 011 — validated 2026-07-31; D3 amended → live-switch; palette reworked to lofi chord pads per UAT; dock cleanup moved controls to timer screen)
- ✅ Settings & custom cycle lengths (spec 012 — focus/break/long durations, long-break frequency, auto-pause toggle, live soundscape volume — implemented, tests 149/149 + build green; pending Christian UAT)

## Replan rule (SDD Step 5)

After **every** validated feature: update statuses here *before* writing the next spec,
and revisit mission.md / tech-stack.md if the feature changed what we believe.

*Change history: v1 initial draft. 2026-07-30 · M0 scaffold + M1 timer validated (spec 001, incl. UI redesign "quiet instrument") → statuses flipped to ✅. Mission/tech-stack unchanged — nothing we believed shifted. 2026-07-30 · M2 AI task breakdown validated (spec 002, V1–V7 incl. live DeepSeek round-trips) → 🏁 **MVP COMPLETE**. Tech-stack updated during the milestone: official `@ai-sdk/deepseek` provider replaces openai-compatible (DeepSeek has no json_schema outputs). Mission unchanged. 2026-07-30 · M3 AI focus coach validated (spec 003, V1–V7: honesty gate zero-call, hand-verified stats, live insights citing real numbers, cache render; Christian rated an insight genuinely worth trying). Mission/tech-stack unchanged. 2026-07-30 · M4 conversational planner validated (spec 004, V1–V5 live: turn-1 proposal, pushback → revised card, wholesale apply, plan persistence w/ memory-only transcript, zero-call reload; V8 Christian UAT: real JW-meetings plan negotiated → applied → attached → focus session run; post-spec polish: de-stacked dock UX, keyframe animations, 1Hz-render memo fix, exit-fill flicker fix). All three mission pillars now shipped. Mission/tech-stack unchanged. 2026-07-30 · Spec 005 validated (V1–V4): completion chime (Web Audio two-note, gesture-unlocked), once-per-session notification permission + granted-only completion cues, installable PWA shell (manifest + generated ring icons, themeColor; no service worker). Polishes two backlog items. Mission/tech-stack unchanged. 2026-07-31 · Specs 008 (interruption logging — distraction-aware coach), 009 (auto-pause on idle/away), and 011 (ambient soundscapes, reworked to lofi chord pads w/ live-switch) all validated by Christian; dock cleanup shipped — header is navigation-only, theme + soundscape moved to timer-screen utility cluster, "new goal" reset into plan tab. 2026-07-31 · Spec 012 settings & custom cycle lengths implemented — gear popover in timer-screen utility cluster: focus/break/long duration steppers (1–180 / 1–60 / 1–90 min), long-break frequency 2–6, auto-pause toggle (no idle-permission prompt when off), live soundscape volume slider; URL overrides (?focus/break/long=…) still win over prefs; all durations apply next interval. Automated validation green (149 tests, production build clean). Mission/tech-stack unchanged. 2026-07-31 · Spec 013 stats & insights dashboard validated — fourth dock tab ("stats"), 7/14/30-day window selector, CSS bar chart of focus minutes/day (peak highlighted), stat cards (sessions, focus minutes, active days, streak, best 3h window), week-over-week delta, in-window interruption breakdown with per-session ratio, and task progress aggregates — all pure local math (zero AI calls, honesty gate when the window is empty). Automated validation: 168 tests + production build clean; browser-verified live (window switching, data-rich chart/stat rendering, interruption `withinFocus` gate). Mission/tech-stack unchanged.*
