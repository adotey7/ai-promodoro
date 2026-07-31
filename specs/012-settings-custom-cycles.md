# Spec 012 — Settings & custom cycle lengths

**Status:** Draft · **Roadmap:** post-MVP · **Date:** 2026-07-31
**Traces:** spec 001 (durations, F1–F7) · spec 009 (auto-pause) · spec 011 (soundscape volume, D4 deferral) · mission.md (G1 daily driver, G3 no-signup local-first)

## User story

> As someone whose focus rhythm isn't 25/5,
> I want to set my own cycle lengths, turn auto-pause on or off, and dial the ambient sound to my ear,
> so the timer adapts to *my* day instead of me adapting to a fixed guess.

## Context

- The timer durations are **hard-coded** in `machine.ts` (`DEFAULT_DURATIONS` 25/5/15 + `LONG_BREAK_EVERY = 4`). `page.tsx` parses `?focus=&break=&long=` URL overrides (spec 001 D4, a dev/test tool) into a full `Durations` object and passes it down as a prop to `usePomodoro`.
- Prefs (`src/lib/storage.ts`) already exist with a **live-switch broadcast** (`onPrefsChange` — spec 011 D3): `savePrefs` notifies subscribers so the soundscape toggle applies instantly. That same seam is the natural home for cycle + behavior settings.
- Spec 009 auto-pause constants (`HIDDEN_GRACE_MS`, `IDLE_PAUSE_MS`) are module-level and always active; there is **no user-facing off switch**.
- The soundscape plays at a **fixed level** (`SCAPE_LEVEL = 0.15` ≈ −16 dBFS). Spec 011 D4 explicitly deferred a volume knob to "a settings milestone". **This is that milestone.**
- Spec 011's out-of-scope list names this spec: "Per-scape volume / EQ / fade-time settings (a settings milestone)".
- The dock header is now navigation-only (recent cleanup); app-level controls (theme, soundscape) live in the timer screen's top-right utility cluster — the settings entry belongs there too, not in the dock.

## Functional requirements

- **F1 · Settings entry in the utility cluster.** A gear button joins ThemeToggle + soundscape in the timer screen's top-right cluster. It opens a small panel (popover anchored under the cluster) with sections: **cycle**, **behavior**, **sound**. Close on click-outside, `Escape`, or a ✕ button. No dock changes (the dock stays navigation-only).
- **F2 · Custom cycle durations.** Panel sets **focus** (1–180 min), **short break** (1–60 min), **long break** (1–90 min) via `−`/`+` steppers and a numeric readout. Persisted in prefs (`durations`, stored as ms to match `machine.Durations`). Changes apply to the **next interval** — a running interval's `endsAt` is never mutated. A queued/idle phase re-renders with the new planned duration immediately (derived from `remainingMs`).
- **F3 · Long-break frequency.** Panel sets **long break every N** (2–6, default 4). `machine.phaseAfter`/`complete`/`restore` gain an optional `longBreakEvery` parameter defaulting to `LONG_BREAK_EVERY`, so existing callers and tests are untouched.
- **F4 · Auto-pause toggle (spec 009).** New pref `autoPause` (default `true`). When **off**: the hidden-tab grace pause and the idle-detection pause are both disabled, and Idle Detection is never requested. Toggle applies live.
- **F5 · Soundscape volume.** New pref `scapeVolume` (0–1, default 1 = today's level). Slider in the panel (0–100%). `engine.setScapeVolume(v)` ramps the *playing* bed's gain (≤ 300ms) live and sets the level used by the next `startScape` (0 = silent, while keeping the selection). Chime gain is untouched (spec 005 F1).
- **F6 · Precedence.** URL dev overrides win over prefs; prefs win over defaults: `defaults ⊕ prefs.durations ⊕ url`. `page.tsx` passes a `Partial<Durations>` built **only from params actually present in the URL**, so a bare `?focus=30s` doesn't stomp prefs' break setting.

## Non-functional

- **NF1 · Zero new dependencies.** No shadcn dialog/popover/slider — one small owned panel component (the repo's copy-in convention, e.g. `ui/button.tsx`). The volume slider is a native `<input type="range">`.
- **NF2 · State machine contract intact (spec 001 NF1).** `complete`/`phaseAfter`/`restore` only gain *optional* parameters with today's defaults; the machine's pure model and its existing tests are unchanged.
- **NF3 · G2 quiet instrument.** The panel is small, muted, closes predictably; no toast, no banner, no animation beyond a fade. Settings are dense and boring by design.
- **NF4 · storage.ts stays the only persistence seam.** Prefs are extended defensively: unknown fields dropped, junk/invalid values → defaults. No feature touches `localStorage` directly.
- **NF5 · Fail-safe audio.** `setScapeVolume` never throws; a bad stored value falls back to 1; 0 volume is silent, not an error. Volume changes never affect the timer or chime.

## Decision log — defaults taken, veto any

- **D1 — Utility-cluster gear over a dock tab or separate page.** The dock is navigation-only by design (recent cleanup); settings are app-level and must be reachable with the dock closed. A popover keeps the change footprint tiny.
- **D2 — Owned popover over adding dialog/popover deps.** One control doesn't justify a dependency; a 40-line panel with click-outside/Escape matches the repo's copy-in habit.
- **D3 — Durations apply at the next interval boundary, never mid-run.** A running interval's `endsAt` is frozen (the honest clock, spec 001 NF1); mutating it mid-focus would corrupt the countdown contract. Volume and auto-pause *are* live (D3/D5 of spec 011 and 009 precedent).
- **D4 — `scapeVolume` as a 0–1 multiplier over `SCAPE_LEVEL` (default 1), not absolute dB.** Keeps the tuned −16 dBFS level as the ceiling; adds exactly one live-rampable gain.
- **D5 — URL overrides remain authoritative.** They are the dev/test/validation tool (spec 001 D4); prefs must never silently defeat `?focus=30s` in CI or a demo.

## Validation — acceptance criteria

- **V1 (cycle lengths):** set focus 50m / break 10m / long 30m → idle focus shows `50:00`; complete a focus → `10:00` break; every 4th → `30:00` long break; reload → values persist.
- **V2 (long-break every):** set every = 3 → the 3rd completed focus queues a long break; revert to default 4 → the 4th does.
- **V3 (auto-pause):** toggle **off** → hide the tab 10s during a running focus → **no** pause; toggle **on** → pause after the 5s grace. With off, no idle-detection permission prompt is ever requested.
- **V4 (volume):** 100% sounds like today; 50% audibly quieter; 0% silent; changing the slider while a bed plays changes volume **live** (no restart, no seam); the completion chime is unchanged.
- **V5 (precedence):** with prefs at 50m, `?focus=30s` runs a 00:30 focus; the panel still displays the pref value (URL is a test override, not the source of truth).
- **V6 (regression):** machine/away/cue/storage/engine suites green (135+ tests); `bun run build` green; prod server serving (GET / 200).

## Explicitly out of scope

- Per-phase chime volume, EQ, fade-time, per-scape mixing (still a later milestone if ever)
- Cycle presets / named theme sets
- Mutating a running interval's duration mid-focus
- Recording/importing soundscapes
- Per-task durations or per-day schedules

## Test list (drives implementation)

1. Settings merge (`src/lib/timer/settings.ts`): `defaults ⊕ prefs ⊕ url` precedence; minute→ms conversion; bounds clamping; long-break-every default + clamp
2. Machine: `phaseAfter`/`complete`/`restore` honor a custom `longBreakEvery`; defaults unchanged (existing machine suite passes untouched)
3. Storage: prefs round-trip with `durations`/`longBreakEvery`/`autoPause`/`scapeVolume`; junk → defaults; unknown fields dropped; `ai-pomodoro:prefs` isolated
4. Engine: `setScapeVolume` ramps the playing gain ≤ 300ms; applies to next `startScape`; 0 = silent; no-op/idempotent when nothing plays
5. Auto-pause gate: `autoPause: false` disables both the hidden-grace and idle paths (pure predicate tested); `true` (default) preserves spec 009 behavior
6. Regression: full suite green; build green; prod server GET / 200

## Change history

- 2026-07-31 · Draft v1.
