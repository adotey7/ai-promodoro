// Spec 012 — user settings for the timer cycle + soundscape. Pure helpers so the
// settings panel (UI) and tests share one source of truth. Precedence (F6):
// `defaults ⊕ prefs.durations ⊕ url` — URL dev overrides always win (spec 001 D4).

import { DEFAULT_DURATIONS, LONG_BREAK_EVERY, type Durations } from "./machine";
import type { Prefs } from "@/lib/storage";

/** User-tunable duration ranges, in minutes (F2). */
export const DURATION_LIMITS: Record<keyof Durations, { min: number; max: number }> = {
  focusMs: { min: 1, max: 180 },
  breakMs: { min: 1, max: 60 },
  longBreakMs: { min: 1, max: 90 },
};

/** F3 — long-break frequency bounds (2–6, default 4). */
export const LONG_BREAK_EVERY_MIN = 2;
export const LONG_BREAK_EVERY_MAX = 6;

export function minutesToMs(min: number): number {
  return Math.max(0, Math.round(min)) * 60_000;
}

export function msToMinutes(ms: number): number {
  return Math.round(ms / 60_000);
}

/** F2 — clamp a duration (ms) into its allowed range (ms). */
export function clampDurationMs(ms: number, key: keyof Durations): number {
  const { min, max } = DURATION_LIMITS[key];
  return Math.min(max * 60_000, Math.max(min * 60_000, Math.round(ms)));
}

/** F6 — resolve the durations that should actually drive the timer. */
export function effectiveDurations(prefs: Prefs, url: Partial<Durations>): Durations {
  const p = prefs.durations ?? {};
  return {
    focusMs: url.focusMs ?? p.focusMs ?? DEFAULT_DURATIONS.focusMs,
    breakMs: url.breakMs ?? p.breakMs ?? DEFAULT_DURATIONS.breakMs,
    longBreakMs: url.longBreakMs ?? p.longBreakMs ?? DEFAULT_DURATIONS.longBreakMs,
  };
}

/** F3 — resolve the long-break-every count (clamped to bounds). */
export function effectiveLongBreakEvery(prefs: Prefs): number {
  const v = prefs.longBreakEvery ?? LONG_BREAK_EVERY;
  return Math.min(LONG_BREAK_EVERY_MAX, Math.max(LONG_BREAK_EVERY_MIN, Math.round(v)));
}
