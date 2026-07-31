// Spec 012 test list #1 — settings merge + bounds. Pure helpers, no DOM.

import { describe, expect, it } from "vitest";
import { DEFAULT_DURATIONS, LONG_BREAK_EVERY } from "./machine";
import {
  clampDurationMs,
  DURATION_LIMITS,
  effectiveDurations,
  effectiveLongBreakEvery,
  LONG_BREAK_EVERY_MAX,
  LONG_BREAK_EVERY_MIN,
  minutesToMs,
  msToMinutes,
} from "./settings";
import type { Prefs } from "@/lib/storage";

const basePrefs: Prefs = {
  soundscape: null,
  durations: {},
  longBreakEvery: LONG_BREAK_EVERY,
  autoPause: true,
  scapeVolume: 1,
};

describe("settings — spec 012 test list #1", () => {
  it("minute→ms conversion is exact; ms→minute rounds", () => {
    expect(minutesToMs(50)).toBe(50 * 60_000);
    expect(minutesToMs(0)).toBe(0);
    expect(msToMinutes(30 * 60_000)).toBe(30);
    expect(msToMinutes(30 * 60_000 + 30_000)).toBe(31); // rounds to nearest
  });

  it("clampDurationMs respects each key's bounds", () => {
    expect(clampDurationMs(25 * 60_000, "focusMs")).toBe(25 * 60_000);
    expect(clampDurationMs(1, "focusMs")).toBe(DURATION_LIMITS.focusMs.min * 60_000);
    expect(clampDurationMs(999 * 60_000, "focusMs")).toBe(DURATION_LIMITS.focusMs.max * 60_000);
    expect(clampDurationMs(5 * 60_000, "breakMs")).toBe(5 * 60_000);
    expect(clampDurationMs(-1000, "breakMs")).toBe(DURATION_LIMITS.breakMs.min * 60_000);
    expect(clampDurationMs(1_000_000 * 60_000, "longBreakMs")).toBe(DURATION_LIMITS.longBreakMs.max * 60_000);
  });

  it("effectiveDurations: defaults ⊕ prefs ⊕ url (URL wins, F6)", () => {
    // no prefs, no url → defaults
    expect(effectiveDurations(basePrefs, {})).toEqual(DEFAULT_DURATIONS);

    // prefs win over defaults
    const prefs = { ...basePrefs, durations: { focusMs: 50 * 60_000, breakMs: 10 * 60_000, longBreakMs: 30 * 60_000 } };
    expect(effectiveDurations(prefs, {})).toEqual({
      focusMs: 50 * 60_000,
      breakMs: 10 * 60_000,
      longBreakMs: 30 * 60_000,
    });

    // URL wins over prefs
    expect(effectiveDurations(prefs, { focusMs: 30_000 })).toEqual({
      focusMs: 30_000,
      breakMs: 10 * 60_000,
      longBreakMs: 30 * 60_000,
    });

    // partial prefs → only present keys override defaults
    const partial = { ...basePrefs, durations: { focusMs: 50 * 60_000 } };
    expect(effectiveDurations(partial, {})).toEqual({
      focusMs: 50 * 60_000,
      breakMs: DEFAULT_DURATIONS.breakMs,
      longBreakMs: DEFAULT_DURATIONS.longBreakMs,
    });
  });

  it("effectiveLongBreakEvery: default 4, clamped to 2–6", () => {
    expect(effectiveLongBreakEvery(basePrefs)).toBe(LONG_BREAK_EVERY);
    expect(effectiveLongBreakEvery({ ...basePrefs, longBreakEvery: 3 })).toBe(3);
    expect(effectiveLongBreakEvery({ ...basePrefs, longBreakEvery: 1 })).toBe(LONG_BREAK_EVERY_MIN);
    expect(effectiveLongBreakEvery({ ...basePrefs, longBreakEvery: 99 })).toBe(LONG_BREAK_EVERY_MAX);
    expect(effectiveLongBreakEvery({ ...basePrefs, longBreakEvery: 4.6 })).toBe(5); // rounds
  });
});
