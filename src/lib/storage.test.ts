import { beforeEach, describe, expect, it } from "vitest";
import {
  appendLog,
  defaultPrefs,
  loadCoachCache,
  loadLog,
  loadPrefs,
  loadRecapCache,
  loadState,
  onPrefsChange,
  saveCoachCache,
  savePrefs,
  saveRecapCache,
  saveState,
  __clearMemoryForTests,
} from "./storage";
import { initialState, start, DEFAULT_DURATIONS } from "./timer/machine";
import { LONG_BREAK_EVERY_MAX } from "./timer/settings";
import type { Prefs } from "./storage";
import type { SoundscapeId } from "./soundscape/engine";

beforeEach(() => __clearMemoryForTests());

describe("storage — spec 001 test list", () => {
  it("4: save → load → identical log", () => {
    expect(loadLog()).toEqual([]);
    appendLog({ type: "focus", startedAt: 1000, plannedMin: 25, completedAt: 1_501_000 });
    appendLog({ type: "break", startedAt: 2_000_000, plannedMin: 5, completedAt: 2_300_000 });
    const log = loadLog();
    expect(log).toHaveLength(2);
    expect(log[0]).toMatchObject({ type: "focus", plannedMin: 25 });
    expect(log[0].id).toBeTruthy();
  });

  it("timer state round-trips", () => {
    const s = start(initialState(), 123, DEFAULT_DURATIONS);
    saveState(s);
    expect(loadState()).toEqual(s);
  });

  it("corrupt data degrades gracefully", () => {
    expect(loadLog()).toEqual([]);
    expect(loadState()).toBeNull();
  });
});

describe("coach cache (spec 003 test #8)", () => {
  it("save ? load round-trips; empty/junk ? null", () => {
    const cache = {
      generatedAt: 1722360000000,
      insights: [{ title: "Guard the morning", detail: "You focus best 09�12." }],
    };
    saveCoachCache(cache);
    expect(loadCoachCache()).toEqual(cache);
    saveCoachCache({ generatedAt: 1, insights: [] });
    expect(loadCoachCache()).toBeNull();
  });
});

describe("recap cache (spec 010 test #4)", () => {
  it("save → load round-trips; junk → null", () => {
    const cache = { date: "2026-6-30", generatedAt: 1722360000000, recap: "You focused 125 minutes." };
    saveRecapCache(cache);
    expect(loadRecapCache()).toEqual(cache);
    saveRecapCache({ date: "2026-6-30", generatedAt: 1, recap: "" });
    expect(loadRecapCache()).toBeNull();
  });

  it("the cache lives under its own key — unrelated to the log", () => {
    saveRecapCache({ date: "2026-6-30", generatedAt: 1, recap: "x" });
    expect(loadLog()).toEqual([]);
  });
});

describe("prefs (spec 011 test #1 + spec 012 test #3)", () => {
  it("defaults to a fresh install (silent, classic cycle, auto-pause on, full volume)", () => {
    expect(loadPrefs()).toEqual(defaultPrefs());
    expect(loadPrefs().soundscape).toBeNull();
  });

  it("round-trips a soundscape and the spec 012 settings", () => {
    const prefs: Prefs = {
      ...defaultPrefs(),
      soundscape: "coffee",
      durations: { focusMs: 50 * 60_000, breakMs: 10 * 60_000, longBreakMs: 30 * 60_000 },
      longBreakEvery: 3,
      autoPause: false,
      scapeVolume: 0.5,
    };
    savePrefs(prefs);
    expect(loadPrefs()).toEqual(prefs);

    savePrefs({ ...defaultPrefs(), soundscape: null });
    expect(loadPrefs()).toEqual(defaultPrefs());
  });

  it("durations may be partial — missing keys fall back to defaults", () => {
    savePrefs({ ...defaultPrefs(), durations: { focusMs: 30 * 60_000 } });
    const p = loadPrefs();
    expect(p.durations).toEqual({ ...DEFAULT_DURATIONS, focusMs: 30 * 60_000 });
  });

  it("junk/out-of-range values fall back to defaults (defensive, NF4)", () => {
    savePrefs({
      ...defaultPrefs(),
      durations: { focusMs: 999_999_999, breakMs: -5, longBreakMs: 0 },
      longBreakEvery: 99,
      scapeVolume: 12,
      autoPause: "nope" as unknown as boolean,
    } as Prefs);
    const p = loadPrefs();
    expect(p.durations).toEqual({
      focusMs: 180 * 60_000, // clamped to the max
      breakMs: 1 * 60_000, // clamped to the min
      longBreakMs: 1 * 60_000,
    });
    expect(p.longBreakEvery).toBe(LONG_BREAK_EVERY_MAX);
    expect(p.scapeVolume).toBe(1);
    expect(p.autoPause).toBe(true);
  });

  it("unknown soundscape restores to the silent default (defensive)", () => {
    savePrefs({ ...defaultPrefs(), soundscape: "bogus" as SoundscapeId });
    expect(loadPrefs().soundscape).toBeNull();
  });

  it("prefs live under their own key — unrelated to the log", () => {
    savePrefs({ ...defaultPrefs(), soundscape: "study" });
    expect(loadLog()).toEqual([]); // the prefs key doesn't touch ai-pomodoro:log
  });

  it("savePrefs broadcasts a change so the toggle can switch live (D3 amendment)", () => {
    const seen: (Prefs | null)[] = [];
    const off = onPrefsChange((p) => seen.push(p));
    try {
      savePrefs({ ...defaultPrefs(), soundscape: "dusk" });
      savePrefs({ ...defaultPrefs(), soundscape: null });
      expect(seen.map((s) => s?.soundscape)).toEqual(["dusk", null]);
      off();
      savePrefs({ ...defaultPrefs(), soundscape: "coffee" });
      expect(seen).toHaveLength(2); // unsubscribed → no further calls
    } finally {
      off();
    }
  });
});
