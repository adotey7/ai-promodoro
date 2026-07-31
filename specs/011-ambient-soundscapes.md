# Spec 011 — Ambient soundscapes (synthesized, zero-asset)

**Status:** Draft · **Roadmap:** post-MVP · **Date:** 2026-07-31
**Traces:** spec 005 (F1 chime, `cue.ts` shared AudioContext) · mission.md (G2 — quiet, non-intrusive UI)

## User story

> As someone who focuses better with a consistent audio bed,
> I want subtle, looping ambient sound while I focus,
> so background noise stops being my excuse to break focus — without me shipping a single audio file.

## Context

- `src/lib/cue.ts` already owns a single module-level `AudioContext` created on the first start gesture (`unlockAudio`) and reuses it for the completion chime. **Ambient soundscapes are the natural second client of that same context** — no new audio stack, no assets, no licensing.
- Sound is synthesized in code (Web Audio `AudioBufferSourceNode` loops / noise buffers), so the feature is **zero bytes in the bundle beyond the module that makes it** — matches the repo's "no external assets beyond generated icons" habit (spec 005 N1, gen-icons.mjs).
- The design must not violate G2 — the soundscape is opt-in and only ever plays during *focus*.

## Functional requirements

- **F1 · Three soundscapes, all synthesized, all looped:** `coffee` (warm Cmaj7 → Am7 chord-pad vamp), `dusk` (darker F–E–D–C descent), `study` (brighter ii–V–I–vi). Each is a slow chord pad + faint vinyl crackle + gentle tape-wow, rendered as one seamless loop with no audible seam. **No audio asset files** — buffer(s) generated once and cached.
- **F2 · Shared audio engine.** Refactor `cue.ts`: extract a `getAudioContext()` (module-level, lazy, created on start gesture — reuse the existing `unlockAudio`) and a `soundscape/` module owning the loop graph (one `AudioBufferSourceNode` per sound, stop/start handles, gain node per loop). `chime()` continues to work; the soundscape coexists with it (a completion chime plays *over* the still-active soundscape).
- **F3 · Prefs + opt-in.** New `ai-pomodoro:prefs` key (seam: `loadPrefs`/`savePrefs`) storing `soundscape: "coffee" | "dusk" | "study" | null`. Toggle lives in the dock (a small sound icon or menu row) and applies to *next focus start*. `null` (default) = silent, exactly like today.
- **F4 · Focus-only, with fade.** Soundscape plays **only while a focus interval is running and the tab is focused**; it fades out (≈600ms gain ramp) at phase transitions, on pause, and on `visibilitychange → hidden` (respects spec 005 F5). It resumes (re-fades in) on next focus start — the loop restarts at its beginning, never mid-seam.
- **F5 · Level discipline.** The loop runs at a low, fixed level (e.g., peak −16 dBFS relative) beneath the chime (chime gain unchanged); no per-scape volume slider in this spec (keep it minimal, see out of scope). Mute is instant: `prefs` toggle or global stop kills the graph in one call.

## Non-functional

- **NF1 · Zero new dependencies, zero audio assets** — pure Web Audio + the existing shared context.
- **NF2 · Autoplay-safe:** nothing sounds until the user starts a timer (a start gesture has already unlocked audio via spec 005 F1). No `play()` before gesture.
- **NF3 · Context reuse:** at most one `AudioContext` in the app, ever (shared with chime); browsers cap contexts and memory — a single context keeps the page cheap.
- **NF4 · Fail-safe:** any Web Audio error is caught and logged; the timer, chime, and notifications are unaffected (sound is a layer, not a dependency).

## Decision log — defaults taken, veto any

- **D1 — Synthesized loops over shipped files.** Zero assets, zero licensing, tiny payload — and the browser generates them at request time so nothing downloads. Cost: less "real" than recorded audio — accepted; this is a focus *bed*, not a production. **Amended 2026-07-31 (v4):** the first palette (noise beds: rain/deep/air) was rejected in UAT as too distracting; reworked to a **lofi synth palette** (slow chord pads + vinyl crackle + tape-wow). Still zero assets, still fully synthesized.
- **D2 — Shared `AudioContext` over a separate one.** The browser limits concurrent contexts; one context is the honest budget. The refactor is a straight extraction of what `cue.ts` already owns.
- **D3 — ~~Apply-on-next-start~~ Live-switch (amended 2026-07-31 after UAT).** Original: changing the scape mid-interval is a gimmick. UAT pushed back: users expect a sound toggle to react now. Live-switch adds no timer-logic complexity — `savePrefs` broadcasts via `onPrefsChange` and the hook re-evaluates the bed (idempotent, still 600ms ramps).
- **D4 — No per-scape volume slider (F5).** One fixed low level; volume knobs belong to a settings milestone, and the focus-only contract (G2) argues for fewer controls, not more.

## Validation — acceptance criteria

- **V1 (selection):** set `coffee` in prefs → next focus start → loop audible; `null` → silent; each of the three scapes produces distinct, looping audio with no seam.
- **V2 (boundaries):** scape stops (fade ≤ 600ms) at phase transition, on pause, on manual mute, and on tab-hide; resumes only on next focus start — never during a break.
- **V3 (coexistence):** completion chime sounds *over* an active soundscape; both use the single shared context (`performance`/`ctx.state === "running"`).
- **V4 (no assets, no deps):** `bun run build` succeeds; git diff shows no new asset files and no package.json changes.
- **V5 (regression):** `cue.test.ts` green; existing chime + notification tests untouched and passing.

## Explicitly out of scope

- Per-scape volume / EQ / fade-time settings (a settings milestone)
- Recording/uploading custom soundscapes
- Soundscapes during breaks
- Mobile background-audio playback

## Test list (drives implementation)

1. Prefs: `loadPrefs`/`savePrefs` round-trip; junk restore → defaults (`null`); key `ai-pomodoro:prefs` isolated
2. Engine: `getAudioContext()` is the *same* context instance used by `chime()`; `startScape`/`stopScape` create & release buffers; stop is idempotent
3. Fade: gain envelope ramps to 0 in ≤ 600ms and back up on start; no clicks/no audible seam on loop wrap
4. State machine: scape is tied to `phase === "focus" && running && !hidden` in the hook's derived render (pure predicate tested)
5. Regression: `cue.test.ts`, machine suite green

## Change history

- 2026-07-31 · Draft v1.
- 2026-07-31 · Implemented + validated (v2): `engine.ts` (pure `shouldScapePlay`/`generateScapeSamples` + guarded `startScape`/`stopScape`, single bed cache, 600ms fades, −16 dBFS level); `cue.ts` extracts shared `getAudioContext()`; `storage.ts` gains `Prefs`/`loadPrefs`/`savePrefs`; `usePomodoro.ts` drives the scape from `state × isHidden` (D3 — reads prefs at next focus start, no live-switch); PlanDock header toggle cycles silent → rain → deep → air → silent. Tests 109 → 121 green; build green; prod server serving spec-011 build (GET / 200). Pending manual audio validation.
- 2026-07-31 · D3 amended (v3) after UAT: the toggle now switches the sound **live**, even mid-interval. `storage.ts` adds `onPrefsChange` (savePrefs broadcasts); the hook subscribes and re-evaluates the bed on change. Tests 121 → 122 green; build + prod server re-validated.
- 2026-07-31 · Palette reworked (v4) after UAT rejected the noise beds as too distracting (Spotify/YouTube integration declined as anti-local-first): `SoundscapeId` → `coffee | dusk | study`; `generateScapeSamples` now renders a lofi bed — phase-locked chord pads (coffee Cmaj7/Am7, dusk F–E–D–C, study ii–V–I–vi), sparse vinyl crackle (50ms seam-faded), slow tape-wow LFO on `src.detune`. `scapeLoopSeconds(id)` replaces the fixed 4s loop (per-bed tempo/bar counts). Wiring unchanged (fades, 0.62 stop, idempotency, live-switch). Tests 122 → 123 green; build + prod server re-validated (GET / 200). Pending manual audio validation of the lofi beds.
