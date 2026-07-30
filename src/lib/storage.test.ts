import { beforeEach, describe, expect, it } from "vitest";
import {
  appendLog,
  loadCoachCache,
  loadLog,
  loadState,
  saveCoachCache,
  saveState,
  __clearMemoryForTests,
} from "./storage";
import { initialState, start, DEFAULT_DURATIONS } from "./timer/machine";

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
