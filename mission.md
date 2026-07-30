# Mission — AI Pomodoro

**Status:** ✅ Approved v1 · **Date:** 2026-07-30

---

## Why this project exists

Every Pomodoro timer on the internet is the same dumb clock: 25 minutes on, 5 minutes off,
for everyone, forever. It doesn't know what you're working on, when you focus best, or how
to help you when a task feels too big to start.

**Mission: turn the Pomodoro technique from a static timer into an AI focus companion that
plans with you, shrinks big scary tasks, and learns how *you* focus — so you spend willpower
on the work, not on getting started.**

## The problem

1. **Starting is the hard part.** Big tasks are paralyzing; people stall before the timer even starts.
2. **Fixed cycles ignore biology.** 25/5 is a guess. Your best session length is personal.
3. **Planning eats willpower.** Deciding what to do is itself work, done at the worst time.

## Target users

- Primary: developers, students, and knowledge workers who struggle to start and sustain focus.
- v1 is built for exactly one user: **Christian** (learning SDD by building). If it delights him, we widen.

## The three AI pillars (priority order — sequencing lives in roadmap.md)

| # | Pillar | What it does |
|---|--------|--------------|
| 1 | **AI task breakdown** | Paste a big goal → AI returns Pomodoro-sized tasks you can start *now*. |
| 2 | **AI focus coach** | Reads your session history → suggests session lengths, best focus times, break habits. |
| 3 | **Conversational planner** | Chat to plan your day; the plan drives your task list and timer automatically. |

## Goals (how we know the mission is working)

- **G1** — Christian uses the app as his real daily driver for focus sessions.
- **G2** — AI task breakdown produces a usable task list ≥ 80% of the time (human-judged).
- **G3** — The full MVP works with no sign-up and no backend; network needed only for AI calls.

## Non-goals for v1 (drift prevention — read before adding anything)

- ❌ No accounts, no cloud sync, no backend database
- ❌ No mobile app, no team/collaboration features
- ❌ No calendar integrations, no gamification/streaks/leaderboards
- ❌ No "just one more timer app" — if a feature doesn't need AI or the timer loop, it's out

*Change history: v1 initial draft.*
