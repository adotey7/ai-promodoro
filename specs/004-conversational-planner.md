# Spec 004 — Conversational Planner

**Status:** ✅ Validated (V1–V5 live incl. real DeepSeek round-trips + V8 Christian UAT; V6/V7 share the proven spec 002/003 error-ladder code path) · **Roadmap:** M4 (pillar 3, "conversational planner") · **Date:** 2026-07-30
**Traces:** mission.md pillar 3 · roadmap.md M4 · tech-stack.md (Vercel AI SDK + DeepSeek) · supersedes spec 002's Q&A interview stages **inside the plan tab** (the task model, timer tick, persistence, and `/api/breakdown`'s parser discipline all stay)

---

## User story

> As a planner who thinks out loud,
> I want to chat my goal into a plan — pushing back, adjusting, refining —
> so the final task list reflects what I actually meant, including how long things take.

## The experience

1. Christian opens the plan tab. Instead of two rigid stages (goal → interview), it's a **chat thread** with a composer at the bottom.
2. He types a goal ("ship the landing page rewrite this weekend") and sends.
3. The AI replies conversationally. If the goal is fuzzy it asks (one message, 1–3 short questions). When ready — possibly immediately for a clear goal — it posts a **proposal card**: 4–8 tasks, each with `estPomodoros` rendered as time (**"2🍅 ≈50m"** using his current focus duration), plus a one-line summary of total effort.
4. He can **push back in natural language**: "task 2 is bigger than that", "merge the last two", "actually only launch day matters". Each message gets a reply — either conversation or a **revised proposal card** with adjusted estimates.
5. When satisfied, he taps **apply plan** on the latest proposal card → the task list replaces wholesale (spec 002 D5), the chat greys out that card's button, and he's back to the timer.
6. Applied or not, the chat persists for the session so he can keep refining the same goal later.

## Functional requirements

- **F1 · chat thread.** The plan tab renders a message list (user right/muted, AI left) above a single-line composer. Enter sends; Shift+Enter is a newline. While a reply is in flight the composer is disabled and a "thinking" indicator shows.
- **F2 · full context.** Every request sends the whole transcript (user + AI messages, plus the current applied task list). The AI never sees session logs, insights, or anything outside this conversation (consistent with spec 003 D2).
- **F3 · two AI reply shapes.** Each AI turn is either `message` (conversational text, incl. clarifying questions) or `proposal` (short text + tasks with integer `estPomodoros`, 1–4 each, 4–8 tasks). Wire schema is a zod discriminated union; anything off-contract → 422, surfaced as a retryable error bubble (never silently dropped).
- **F4 · proposal cards.** A `proposal` renders as a card in the thread: numbered tasks, per-task `estPomodoros` shown as **🍅 count + computed minutes** (`est × focus duration`), and a total line. Minors respond to duration config changes (re-render, not re-fetch).
- **F5 · apply.** Each proposal card has **apply plan**. Applying replaces the task list wholesale and marks older cards' buttons as superseded; only the latest proposal is applicable at any time. After apply, an AI confirmation line names the applied goal.
- **F6 · estimates live-update in chat.** Because proposals flow through the conversation, "make task 2 bigger" naturally re-proposes with new numbers — no separate editing UI inside cards.
- **F7 · session-scoped transcript.** The chat lives in component state (and re-renders on tab re-open within the session); it is NOT persisted to storage. The applied task list persists exactly as today (spec 002 F7 unchanged).
- **F8 · timer independence.** Chat/planner never touches the running timer. Offline or key-less: composer sends still fail gracefully with the spec-002 error ladder (503 offline-style bubble).

## Non-functional requirements

- **NF1** First token of an AI reply perceived fast; worst case aborts at 30 s (`AbortSignal.timeout`), route cap `maxDuration = 45`.
- **NF2** Transcript grows unboundedly by user, but requests cap at the last 20 messages (older context dropped; plan state always sent).
- **NF3** No new persistence keys, no dependencies beyond what's installed.
- **NF4** Pure logic (parse chat reply, estimate→minutes, supersede calculation) in pure modules with unit tests; React only wires.
- **NF5** Coach view in the dock is untouched; switcher gains nothing new.

## Decision log (default choices — override me)

- **D1 · chat REPLACES interview stages.** Confirmed by Christian: the plan tab *is* the chat. No remaining goal/interview/answers stage machinery.
- **D2 · estimates display = time.** Per task: "2🍅 ≈50m". Minutes computed from `useDurations()` focus value at render, not stored. (Christian's pick: live estPomodoros adjustment + time reflection.)
- **D3 · one applicable proposal.** Only the newest card has a live apply button; avoids "which list am I on" ambiguity.
- **D4 · AI may estimate without being asked.** If the goal is clear, turn 1 can already be a proposal — asking permission to plan was the interview flow's flaw.
- **D5 · transcript in memory only.** Reviewing old hacks isn't planning; applied plans are the durable artifact. Revisit if "resume yesterday's negotiation" ever matters.
- **D6 · system prompt carries the house rules:** think in pomodoros, estimates 1–4, 4–8 tasks, prefer proposing over interrogating once the goal is clear, reply as json per the schema.

## Validation (checklist before marking done)

1. Chat: type goal → AI responds; clear goal yields a proposal card on turn 1 or 2
2. Proposal card shows per-task "🍅 + ≈ minutes" matching `est × focus duration`, plus a total
3. Pushback ("task 2 is bigger") yields a revised card with adjusted numbers, old card superseded
4. **apply plan** on latest card replaces the task list; timer attaches/ticks as in spec 002
5. Apply requires zero extra AI calls; reload proves only the task list persisted (transcript gone)
6. Key-less run: sending shows a graceful error bubble identical in tone to spec 002's; timer unaffected
7. `.env` key-out mid-session → 503 bubble, no crash; key-back → chat works
8. Christian has one real "push back and adjust" conversation ending in a plan he'd actually work on

## Out of scope

- Editing tasks inside a card (chat handles it, F6)
- Persisting transcripts (D5)
- AI-initiated plan changes to completed work (nothing retroactive)
- Voice input, attachments, multi-goal sessions

## Test list (pure logic first)

1. parseChatReply: valid message / valid proposal / 5 off-contract shapes → typed errors
2. Estimates in proposals: 0 / 2.7 / 99 → 1 / 3 / 4 (reuse D3 clamp semantics)
3. `estimateMinutes(est, durations)` math incl. non-25m focus durations
4. Supersede: given N proposals, only latest is applicable
5. Transcript trimming: input with >20 messages sends exactly the last 20 + plan state
6. Prompt assembly: system + transcript order + current plan snapshot appended
7. storage test list unchanged (no new keys)
8. Apply path reuses spec 002 replaceList semantics wholesale (regression: ticking works)

## Change history

- **2026-07-30 · Validated.** V1 (turn-1 proposal for a clear goal, D4), V2 (per-task `N🍅 ≈Xm` + total line at 25m focus), V3 (pushback "main body is bigger, 3-part essay" → revised 7-task card; old card superseded/dimmed, D3), V4 (apply → wholesale replace + `APPLIED ✓` + pinned list) and V5 (reload: plan persisted from storage, transcript gone per D5, zero AI calls) all verified live against the real DeepSeek API. API gates probed via curl: 400 zod gate + 200 happy path. V8 Christian UAT: planned JW meeting prep via chat, pushed back on estimates, applied, attached first task, ran a real focus session — approved.
- **Post-spec polish (same day, house UX pass):** applied/superseded proposal cards collapse to one-line receipts (the pinned list is the single source of truth — kills the "stacked wall" after apply); task rows single-line with inline 🍅 dots; `new goal` moved into header; duplicate "thinking" bar removed; dock open/close animated with compositor keyframes (tw-animate-css), timed unmount instead of transitionend; `memo(PlanDock)` stops 1 Hz timer re-renders; exit flicker fixed via `fill-mode-forwards` (measured: opacity 1→0.00→unmount, no flash-back).
