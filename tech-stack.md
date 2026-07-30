# Tech Stack

**Status:** ✅ Approved v1 (AI provider amended to DeepSeek; package manager = Bun) · **Date:** 2026-07-30

> Every row is a *decision*, not a default. "Revisit when" is our anti-drift mechanism:
> you don't change tools because you're bored — you change when the trigger condition fires.

| Area | Decision | Why | Revisit when… |
|------|----------|-----|----------------|
| Framework | **Next.js (App Router)** | Christian knows React; API routes host AI calls with zero extra backend | Never for MVP |
| Language | **TypeScript (strict)** | Specs become types; compiler catches drift between spec and code | — |
| Styling | **Tailwind CSS + shadcn/ui** | Fast iteration, accessible components we own (copy-in, not a black box) | If component wrestling slows feature velocity |
| State | **React hooks + Context** | Simplest thing that works; no library until pain proves the need | When timer state is needed in 4+ unrelated components → adopt Zustand |
| Persistence | **`localStorage` behind a `storage.ts` interface** | Local-first MVP (constitution decision). Features never touch `localStorage` directly — only the interface. Swapping in Supabase later = rewrite one file | When accounts/cloud sync enter the roadmap (post-MVP pillar) |
| AI | **Vercel AI SDK + DeepSeek** (OpenAI-compatible endpoint, `deepseek-chat` for v1) | Christian already has API access; very low cost; strong at structured output (ideal for task breakdown); SDK keeps the provider swappable | If structured-output quality, rate limits, or outages bite — swapping provider = config change + new key |
| Testing | **Vitest + React Testing Library** | Fast unit tests on the pure logic (timer state machine, AI-output parsing) — these power the SDD Validate step | When we need browser-level e2e → add Playwright |
| Package manager & runtime | **Bun** | Christian's preference; very fast installs + dev server; fully compatible with Next.js and Vitest | If a required tool breaks under Bun → fall back to npm |

## Environment

- Node.js 20+
- `DEEPSEEK_API_KEY` in `.env.local` (never committed — key lives at platform.deepseek.com)
- DeepSeek base URL: `https://api.deepseek.com` (OpenAI-compatible — used by the AI SDK provider config)

*Change history: v1 initial draft.*
