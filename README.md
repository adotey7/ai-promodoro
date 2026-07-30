<div align="center">

# AI Pomodoro

**An AI focus companion that plans with you, shrinks big tasks, and learns how _you_ focus — not a dumb 25-minute clock.**

[![Next.js](https://img.shields.io/badge/Next.js_16-black?logo=next.js)](https://nextjs.org)
[![React 19](https://img.shields.io/badge/React_19-149eca?logo=react)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript_5-3178c6?logo=typescript)](https://www.typescriptlang.org)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_v4-06b6d4?logo=tailwindcss)](https://tailwindcss.com)
[![DeepSeek](https://img.shields.io/badge/AI-DeepSeek-4d6bfe)](https://deepseek.com)
[![Bun](https://img.shields.io/badge/Bun-1.3-000?logo=bun)](https://bun.sh)
[![Vitest](https://img.shields.io/badge/tested_with-Vitest-6e9f18?logo=vitest)](https://vitest.dev)

![Timer in a focus session](screenshots/timer-focus.png)

</div>

---

Every Pomodoro timer is the same dumb clock: 25 on, 5 off, for everyone, forever. **AI Pomodoro** turns the technique into an AI focus companion that plans with you, breaks big scary tasks into startable ones, and learns how you focus — so you spend willpower on the work, not on getting started.

Local-first and sign-up-free: your session history and task list live in your browser. The only thing that ever leaves your machine is an aggregated, anonymous call to the AI.

## ✨ Features

### A quiet, typographic timer

A black, full-bleed single screen. The **color changes with the phase** (focus = rose, break = emerald, long break = sky) — the chrome never does. A hairline progress ring, a 4-dot cycle indicator, and a tabular-nums countdown that also syncs to the document title so it stays visible on a backgrounded tab. Pause, resume, reset; refresh mid-session and lose nothing.

| Focus — in progress | Break phase |
| :---: | :---: |
| ![Focus session in progress, ring filling with a rose accent](screenshots/timer-focus-running.png) | ![Break phase in emerald](screenshots/timer-break.png) |

### 🧠 AI task breakdown

Paste a big goal; if it's too vague the AI asks up to three short questions, otherwise it returns **4–8 tasks you can start in the next minute** — each with a pomodoro estimate (1–4). Hit **focus** on a task and completed focus sessions tick its count and auto-advance to the next open task. _Momentum beats completeness._

### 🗣️ Conversational planner

A floating dock that's also a chat. Describe your day in natural language; the AI proposes a pomodoro plan (goal + tasks + estimates) as a card you can **apply** in one click. Push back on an estimate ("that's bigger") and it revises honestly. The applied list then drives your timer.

### 🧭 AI focus coach

The longer you use it, the more it _knows_ you. The coach aggregates your session history (focus time, streak, best focus window, task completion) and turns it into **2–3 concrete, personal suggestions that cite your actual numbers.** No data, no advice — a built-in honesty gate stays silent until there's enough to say something true.

| Conversational planner | AI focus coach |
| :---: | :---: |
| ![Conversational planner with an applied AI task list](screenshots/planner.png) | ![AI focus coach citing real session stats](screenshots/coach.png) |

### 🔔 Session cues + installable PWA

A gesture-unlocked completion chime (Web Audio, two notes), once-per-session notification permission, and an installable PWA shell so it lives on your desktop or dock.

## 🚀 Quick start

> Requires **Node.js 20+** and **[Bun](https://bun.sh)**.

```bash
git clone <your-repo-url> ai-promodoro
cd ai-promodoro
bun install
```

Copy the env example and add a [DeepSeek](https://platform.deepseek.com) API key:

```bash
cp .env.local.example .env.local
# then edit .env.local: DEEPSEEK_API_KEY=sk-...
```

```bash
bun run dev      # http://localhost:3000
bun run test     # Vitest
bun run build    # production build
bun run start    # serve the build
```

> 💡 The **core timer works fully offline** — the API key is only needed for the three AI features.

## 🧱 How it works

- **A pure, unit-tested state machine** (`src/lib/timer/machine.ts`) — no `setInterval`, no DOM. Every tick derives from an explicit `now`, so it stays correct when a tab is backgrounded or the laptop sleeps, and a refresh resumes exactly where you left off.
- **One persistence seam** (`src/lib/storage.ts`) — the _only_ module that touches `localStorage`. Features never call it directly; when cloud sync lands, only this file changes.
- **AI via Next.js route handlers** (`/api/breakdown`, `/api/coach`, `/api/chat`) — your DeepSeek key never reaches the client. Output is **double-gated**: the Vercel AI SDK schema validates shape, then a second server-side `parse*` step (the same pure parser the client contract is tested against) normalizes and clamps it.
- **Graceful AI failure** — a missing key, a timeout, and an off-contract reply each map to a recoverable error code; the timer is never affected.

## 🗂️ Project structure

```
src/
├─ app/                # Next.js App Router
│  ├─ api/             # /breakdown · /coach · /chat — AI route handlers
│  ├─ page.tsx         # the timer screen
│  └─ layout.tsx
├─ components/
│  ├─ PlanDock.tsx     # the floating planner + coach
│  └─ ui/              # shadcn/ui primitives
└─ lib/
   ├─ timer/           # state machine + usePomodoro hook  (+ tests)
   ├─ tasks/           # pure task-list operations          (+ tests)
   ├─ ai/              # output parser + thread helpers     (+ tests)
   ├─ coach/           # pure stat aggregation + schema
   ├─ cue.ts           # chime + notifications               (+ tests)
   ├─ storage.ts       # the persistence seam                (+ tests)
   └─ utils.ts
specs/                  # feature specs (001–005)
mission.md · tech-stack.md · roadmap.md   # the "constitution"
```

## 🧪 Testing

Pure logic is fully unit-tested with **Vitest + React Testing Library** — the timer state machine, the AI output parsers (good / bad / truncated JSON), storage round-trips, and cue behavior.

```bash
bun run test
```

## 🗺️ Roadmap & status

Built via **Spec-Driven Development** — every feature starts as an approved spec in `specs/`, is implemented, then validated against acceptance criteria before its roadmap status flips to ✅.

| # | Milestone | Status |
|---|------------|:------:|
| M1 | Core Pomodoro timer (no AI) | ✅ |
| M2 | AI task breakdown — **MVP complete** | ✅ |
| M3 | AI focus coach | ✅ |
| M4 | Conversational planner | ✅ |
| M5 | Session cues + installable PWA | ✅ |

All three mission pillars are shipped. See `roadmap.md` for the post-MVP backlog (cloud sync + accounts, settings UI, mobile).

## 📐 Spec-Driven Development

This project is built SDD-style. The constitution — `mission.md` (why), `tech-stack.md` (how), `roadmap.md` (when) — and the per-feature specs in `specs/` are the source of truth that keep the codebase from drifting. Read them; they say more than this README can.

## 📄 License

MIT