# Spec 007 — Offline shell & SW-held completion cues

**Status:** Draft · **Roadmap:** post-MVP (reverses spec 005 D3) · **Date:** 2026-07-31
**Traces:** mission.md (G3 — local-first; "network needed only for AI calls") · spec 005 (D3: "no service worker… revisit only if offline becomes a goal") · spec 006 (public deploy → SW now matters)

## User story

> As someone running a focus session in a backgrounded or suspended tab,
> I want the completion cue to still reach me,
> and as someone on a flaky connection I want the whole app — not just the timer — to keep working offline,
> so the pomodoro loop never depends on me watching the tab or on the network.

## Context

- Spec 005 shipped manifest + icons but deliberately **no service worker** (D3: "revisit only if offline becomes a goal"). Spec 006 then deployed the app publicly — visitors now load the shell over a network, and an offline reload fails entirely.
- Completion cues today are in-page only: a Web Audio chime + `Notification` fired from the open tab (spec 005). Both die when the browser **suspends** the tab (mobile energy saver, desktop tab discarding, intensive throttling clamps hidden-tab timers to ~1/min — the machine survives via derived-from-`now`, but the *cue* is lost until the tab is revived).
- The timer state machine + storage are localStorage-first and already work offline (spec 001 F7 restore, spec 005 F5); **only the app shell needs caching**.
- Next.js 16 PWA guidance registers `/sw.js` at scope `/` from the client — a static file in `public/`, no extra deps.

## Functional requirements

- **F1 · Service worker registration.** A hand-rolled SW at `public/sw.js` (scope `/`, `updateViaCache: "none"`), registered once from a tiny client component on load (idempotent; registration needs no gesture).
- **F2 · Offline app-shell cache.** The SW precaches the build's assets (hashed `/_next/static/*`, `/manifest.webmanifest`, icons, fonts). Navigation → **network-first**, falling back to the cached shell; static assets → cache-first with background refresh. Versioned cache name — a deploy bumps it and stale shells are dropped cleanly.
- **F3 · SW-held completion timer.** When an interval starts (or the page hydrates a running interval), the page posts `{ action: "schedule", endsAt, phase }` to the SW. The SW keeps the schedule in memory and sets a `setTimeout` for `endsAt − now`; on fire it shows `showNotification(title, { body, tag: "ai-pomodoro-cue" })` using the existing spec 005 `cueText` copy.
- **F4 · No double notifications (de-dup).** The in-page path stays the *primary* cue; the SW is the *fallback* for suspended tabs. Protocol: the page posts `{ action: "cancel", endsAt }` the moment it handles a completion in-page (before firing its own notification). The SW also suppresses its notification if any client is focused/visible (`clients.matchAll`). At most one notification per interval completion.
- **F5 · Timer state untouched.** The machine, `storage.ts`, chime, and in-page notification code are unchanged. The SW adds *delivery*, never behavior. Task pomodoro catch-up after a suspended completion still happens on hydrate/restore (spec 001 F7) — the SW only cues.
- **F6 · Graceful absence.** No SW support / SW error / lost schedule → exactly today's behavior (in-page cues when visible, restore-on-reload). Never a broken UX.

## Non-functional

- **N1 · Zero new dependencies.** Hand-rolled SW in `public/`; no `next-pwa`, no push libraries (matches spec 005 N1).
- **N2 · No server round-trips.** All notification delivery is local (SW timer + `showNotification`). No push subscription, no VAPID keys, no backend. The only thing that leaves the machine remains an aggregated, anonymous AI call (mission G3 preserved).
- **N3 · Cache correctness.** `updateViaCache: "none"` + network-first navigation means a stale shell never locks users out of an update (this is a *local-first data app*, not a content site).
- **N4 · Failure is silent.** SW errors are caught and logged only; nothing throws into the UI.

## Decision log — defaults taken, veto any

- **D1 — SW-held local timer over server-side Web Push.** A *local* timer's completion cue must not depend on a backend. Web Push is server-initiated: it would require a push-relay server plus the timer's `endsAt` leaving the machine — both contradict mission G3 ("network needed only for AI calls", "nothing leaves your machine except an AI call"). A SW `setTimeout` + `showNotification` delivers the cue offline with zero infra. **Door re-opens if cloud sync ever lands.**
- **D2 — Cancel-on-complete de-dup over visibility polling.** The page cancels the SW timer when it handles completion itself; deterministic, no race window for a visible-tab double-fire.
- **D3 — Network-first navigation.** Offline is a fallback, never a stale lock; freshness beats offline-only for a tool whose data is local anyway.
- **D4 — SW schedule is memory-only; the page re-posts on every start/hydrate.** The SW is stateless by design (no IndexedDB needed); the page is the source of truth via `loadState().endsAt`.

## Validation — acceptance criteria

- **V1 (offline shell):** build + serve → load once → DevTools *Offline* → reload → the app renders; a timer starts and completes correctly offline; AI features show their configured error states (expected — network is AI-only).
- **V2 (suspended-tab cue):** quick-durations URL → start focus → suspend/background the tab (or throttle via DevTools) → the SW notification appears at end-time; **no duplicate** when the tab is revived and the in-page path catches up.
- **V3 (de-dup):** normal backgrounded tab → exactly one notification (in-page path wins; SW cancelled).
- **V4 (regression):** spec 005 cues behave identically in a focused tab; full suite green; `bun run build` passes.

## Explicitly out of scope

- Server-side Web Push (VAPID, subscription, push relay) — D1
- Offline AI (impossible client-side honestly — the models don't ship with the app)
- Task pomodoro catch-up inside the SW — happens on next hydrate/restore (spec 001)
- Background sync, cache-first-for-everything, app-shell version UI

## Test list (drives implementation)

1. SW: precache list covers hashed static assets + manifest + icons; navigation fallback returns the cached shell HTML
2. SW message protocol: schedule/cancel handlers; cancel clears the timer by `endsAt`; a fired timer shows a notification with `cueText` copy and the `ai-pomodoro-cue` tag
3. De-dup: focused/visible client suppresses the SW notification; cancel-on-complete suppresses an in-page double
4. Client: registers once, `updateViaCache: "none"`, no-op when `navigator.serviceWorker` is absent
5. Regression: `cue.test.ts`, machine, and storage suites green untouched

## Change history

- 2026-07-31 · Draft v1 (scoped to offline shell + SW-held cues; server push rejected in D1 — see decision log).
