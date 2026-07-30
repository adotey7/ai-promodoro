# Spec 005 — Session cues & installability (polish pass)

**Status:** ✅ Validated 2026-07-30 (V1–V4) · **Roadmap:** post-MVP polish · **Date:** 2026-07-30

## User story

> As someone deep in a focus block,
> I want the app to tell me an interval ended — even when the tab is backgrounded —
> and to install the app like a real one,
> so the pomodoro loop works without me watching the tab.

## Experience

Christian starts a focus session and switches to his study material, tab in the background. When the 25 minutes end, a soft chime plays and (if he allowed it) a small notification says what's next. The tab updates its title as always. On his desktop the app can be installed and launches standalone, black, chromeless.

## Functional requirements

- **F1 · completion chime.** When an interval completes (any phase), play a short two-note sine chime (~350ms total, gentle decay). Web Audio, synthesized at runtime — **no audio asset files**. Volume modest (~0.15 gain).
- **F2 · autoplay-safe audio.** The AudioContext is created/resumed on a user gesture (the start button). If the gesture never happened or AudioContext is unavailable, `chime()` silently no-ops. Timer is never blocked by audio.
- **F3 · completion notification.** When an interval completes and Notification permission is granted, fire a notification naming the finished phase and what's next ("focus done — break time" / "break over — back to it" / "long break over — fresh cycle"). Clicking it focuses the tab (default browser behavior; no custom click handler required).
- **F4 · lazy permission request.** Notification permission is requested once, from the start-button gesture, and only when `Notification.permission === "default"`. Denied/granted states are respected silently; when the API is absent (non-secure context, rare browsers) everything no-ops.
- **F5 · installable PWA.** Web app manifest (name "AI Pomodoro", standalone display, black theme/background) + 192 & 512 PNG icons. Icons are generated artifacts (brand ring: black field, white ring), produced by `scripts/gen-icons.mjs`, checked into `public/`. No service worker; offline is out of scope.

## Non-functional

- **N1 · zero new dependencies.** Web Audio + Notification APIs are platform features; manifest via Next `app/manifest.ts`; icons via a Node/Bun script using only `zlib`.
- **N2 · SSR-safe.** All browser APIs behind `typeof window/document` guards; module import time does no I/O.
- **N3 · regression-free timer.** Cue wiring rides the existing interval-completion edge (`onLogged` in `page.tsx`); the machine itself is untouched.

## Decision log

- **D1 — synthesized chime over asset files:** keeps the repo binary-light, volume/waveform tunable in code, and dodges cache/PWA asset headaches.
- **D2 — permission asked from the start gesture, not at page load:** load-time prompts are the #1 most-denied pattern; a start click is a natural gesture with intent.
- **D3 — no service worker:** modern Chrome installability needs manifest + icons + served-over-http(s); a SW adds cache-invalidation risk for localStorage-first app with zero offline requirement. Revisit only if offline becomes a goal.
- **D4 — icon generator over hand-drawn:** deterministic, rerunnable, matches the brand ring motif exactly (same as the timer ring geometry).

## Validation

1. Unit: cue text mapping (finished phase → title/body); chime/notify no-op cleanly in jsdom (no AudioContext/Notification defined).
2. Live (quick durations URL on a canvas test page, real page left untouched): arm spies → interval completes → chime invoked once, notification attempted. Notification permission flow: allowed → real notification appears.
3. Live: manifest served at `/manifest.webmanifest`; icons fetch 200; installability criteria pass (manifest name/icons/display parsed by Chrome).
4. Christian UAT: one full focus→break handoff with the tab backgrounded — hears the chime.

## Out of scope

- Settings UI (volume, notification toggle, cycle lengths) — backlog F-adjacent, needs its own spec after dogfooding
- Service worker / offline caching (D3)
- Sound for pause/resume/reset or task completion — interval ends only
- Mobile PWA quirks beyond install (splash screens, orientation lock)

## Test list

1. `cueText` maps completed focus → "break time" style copy, break → "back to it" style copy
2. `chime()` no-ops without AudioContext; `notifyCompletion()` no-ops without Notification or when permission !== "granted"
3. Permission request fires at most once per session and only from the start gesture
4. Regression: existing timer/machine/task suites green untouched

## Change history

- **V1 (suite):** 55/55 green — 5 new cue tests (copy per phase, node-env no-ops, denied/default never notify, granted → tagged notification, permission asked ≤ once). Existing 50 untouched and green.
- **V2 (live quick-durations page, real page untouched):** focus 4s → break 2s cycled with cues wired in `onLogged`; no console errors; phase/title transition confirmed via canvas read.
- **V3 (installability):** `/manifest.webmanifest` 200 with correct name/theme/icons; `/icon-192.png` and `/icon-512.png` 200. No service worker per D3.
- **V4 (Christian UAT):** start gesture → permission prompt → completion chime + notification confirmed working; install prompt available.
