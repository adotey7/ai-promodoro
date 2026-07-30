# Spec 002 — AI Task Breakdown

**Status:** ✅ Validated V1–V7 (24/24 unit tests, live DeepSeek round-trips, Christian UAT) · **Roadmap:** M2 · **Date:** 2026-07-30
**Traces:** mission.md (pillar 1, goals G2) · roadmap.md M2 · tech-stack.md (Vercel AI SDK + DeepSeek)

---

## User story

> As a knowledge worker staring at a big vague goal,
> I want the AI to ask me a couple of sharp questions and then hand me tasks I can start *right now*,
> so that "where do I even begin" stops being a decision.

## The conversation flow

```
goal input ──► AI asks clarifying questions ──► user answers ──► AI returns task list
    │                    ▲                                                  │
    └──── "skip questions" (D2) ────────────────────────────────────────────┘
```

A single exchange like spec covers; multi-round interviewing is M4 territory.

## Requirements — functional

| # | Requirement |
|---|-------------|
| F1 | Goal input: free-text field, submits on Enter or button |
| F2 | Clarifying round: route handler returns **either** 1–3 questions **or**, when the goal is already specific, goes straight to tasks (AI's call) |
| F3 | Each round renders as a short chat exchange (user bubble / AI bubble); input persists across the exchange |
| F4 | Final breakdown: 4–8 tasks, each `{ id, title, estPomodoros }`; title is one startable action, estimates clamped 1–4 (parser enforces, prompt requests) |
| F5 | Task list UI: checkbox per task; completed state persists; "Focus on this" per task attaches it as the timer's active task |
| F6 | Active task shows its name on the timer screen; each naturally-completed focus interval ticks its done-count (`done/est` display) |
| F7 | All task state persists via `storage.ts` (new key `ai-pomodoro:tasks`) — refresh loses nothing |
| F8 | The spec-001 timer keeps working untouched when no task is attached (AI failure must never block the loop — traces NF2) |

## Requirements — non-functional

| # | Requirement |
|---|-------------|
| NF1 | `DEEPSEEK_API_KEY` lives server-side only (route handler); never bundled to the client |
| NF2 | AI features degrade gracefully: no key / network error / malformed JSON → inline error card + Retry, timer unaffected |
| NF3 | Structured output enforced with zod schema via Vercel AI SDK; parser rejects or sanitizes anything off-contract *before* it reaches React state |
| NF4 | Route handler times out at 30 s; UI shows pending state during |
| NF5 | Breakdown parser is a pure module — unit-testable with fixture JSON, no network |

## Decision log — defaults taken, veto any

| # | Decision | Alternative | Why this default |
|---|----------|-------------|------------------|
| D1 | Max **one** clarifying round, then tasks no matter what | Loop until AI is satisfied | Momentum beats completeness; a mediocre task list you start today > a perfect plan tomorrow |
| D2 | "Skip questions" affordance always visible | Force the interview | Vague goals *need* questions; concrete goals don't — the user knows which they have |
| D3 | Estimates clamped to 1–4 🍅; AI instructed to split anything bigger | Trust AI output raw | 5-estimate tasks are unactionable; clamping is the honesty rule applied to numbers |
| D4 | Conversation thread is ephemeral; only the final task list persists | Persist full chat | Conversation is scaffolding, the list is the artifact; avoids growing storage into M4's job |
| D5 | One active goal/task-list at a time; a new breakdown replaces the old | Multi-list management | Ruthless MVP; session log (spec 001) already keeps history |
| D6 | Model: `deepseek-chat` direct, no streaming for v1 | Stream tokens | Structured-JSON output makes streaming awkward; total latency is short |

## Validation — acceptance criteria

- [ ] V1 — Paste a *vague* goal ("write my thesis chapter") → AI asks sensible questions → answer → 4–8 tasks, ≥ 80% feel startable *right now* (human judgment)
- [ ] V2 — Paste a *specific* goal, hit "skip" → tasks arrive with no interview
- [ ] V3 — Remove `DEEPSEEK_API_KEY` → clean error card; restore key → Retry works
- [ ] V4 — Feed parser fixtures: valid / missing fields / `estPomodoros: 9` / truncated JSON → first two accepted-or-repaired, last two rejected with error state, never a crash
- [ ] V5 — Attach a task, complete a focus interval → its count ticks; refresh → count survives
- [ ] V6 — `bun refresh; bun run test` green; `bun run build` clean
- [ ] V7 — Disconnect Wi-Fi entirely: timer cycle (spec 001) still completes and logs

## Explicitly out of scope (inherit roadmap M2)

Streaming · multi-round chat · AI-assisted task editing · multiple lists · cloud sync

## Test list (drives implementation)

1. Parser: valid AI JSON → typed task list
2. Parser: `estPomodoros: 9` / `0.7` → clamped/rounded into 1–4 or rejected
3. Parser: truncated / non-JSON response → Throws typed error, no partial state
4. Storage: task list save → reload → identical
5. Attach flow: focus completion increments active task; unattached completion still logs (spec 001 intact)

## Changes since approval

- **2026-07-30 � F6 extended:** a tick that reaches the estimate now marks the task done and auto-attaches the next open task (ticks capped at the estimate; done tasks never double-count). Live validation showed the raw increment was invisible at completion.
- **2026-07-30 � timer side-effects moved out of React state updaters** (StrictMode double-invokes them in dev, which double-logged every completion and double-ticked the attached task): completion effects now read a committed-state ref; restore effect is idempotent.
- **2026-07-30 � 'new goal' now clears the saved plan:** startOver previously reset only dock-local UI state, so the old goal/tasks/active attachment persisted on screen and in storage (F5/F7 violated). It now calls onReplace('', []) (empty goal, no tasks, no attachment). Also: the dock mounts before task hydration, so reopening with a saved plan could show the goal stage; opening now prefers the tasks view when tasks exist and the goal draft is untouched.
