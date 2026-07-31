// Interruption model tests (spec 008 test list #1/#4). Uses the in-memory
// backend behind the storage seam (Node has no localStorage), cleared per test.
import { beforeEach, describe, expect, it } from "vitest";
import { __clearMemoryForTests } from "@/lib/storage";
import type { CompletedInterval } from "@/lib/timer/machine";
import {
  INTERRUPTION_TYPES,
  loadInterruptionList,
  recordInterruption,
  restoreInterruptions,
  withinFocus,
  type Interruption,
} from "./model";

beforeEach(() => __clearMemoryForTests());

function entry(startedAt: number, type: "focus" | "break" = "focus"): CompletedInterval {
  return { type, startedAt, plannedMin: 25, completedAt: startedAt + 25 * 60_000 };
}

describe("recordInterruption / loadInterruptionList (test #1, #4)", () => {
  it("records a typed interruption and reads it back with the same fields", () => {
    const i = recordInterruption("noise", 1000, 1001);
    expect(i.type).toBe("noise");
    expect(i.focusStartedAt).toBe(1000);
    expect(i.atMs).toBe(1001);
    expect(typeof i.id).toBe("string");

    const list = loadInterruptionList();
    expect(list).toHaveLength(1);
    expect(list[0]).toEqual(i);
  });

  it("appends without clobbering earlier records", () => {
    recordInterruption("social", 1000, 1001);
    recordInterruption("hunger", 2000, 2002);
    expect(loadInterruptionList()).toHaveLength(2);
  });

  it("round-trips through the storage seam (crash-safe, nothing lost)", () => {
    recordInterruption("people", 1000, 1001);
    recordInterruption("notifications", 1000, 1002);
    const again = loadInterruptionList();
    expect(again.map((i) => i.type)).toEqual(["people", "notifications"]);
  });
});

describe("restoreInterruptions — defensive restore (NF3, test #1)", () => {
  it("junk JSON → empty list", () => {
    expect(restoreInterruptions(null)).toEqual([]);
    expect(restoreInterruptions(undefined)).toEqual([]);
    expect(restoreInterruptions("not an array")).toEqual([]);
    expect(restoreInterruptions({})).toEqual([]);
    expect(restoreInterruptions(42)).toEqual([]);
  });

  it("drops malformed entries, keeps valid ones", () => {
    const raw = [
      { id: "ok", focusStartedAt: 1000, type: "noise", atMs: 1001 },
      { id: "no-type", focusStartedAt: 1000, atMs: 1001 }, // missing type
      { id: "no-at", focusStartedAt: 1000, type: "noise" }, // missing atMs
      { id: "bad-type", focusStartedAt: 1000, type: "spyware", atMs: 1001 }, // invented type
      { id: 7, focusStartedAt: 1000, type: "noise", atMs: 1001 }, // non-string id
    ];
    expect(restoreInterruptions(raw)).toEqual([{ id: "ok", focusStartedAt: 1000, type: "noise", atMs: 1001 }]);
  });

  it("accepts exactly the six fixed types (D2)", () => {
    const ok = INTERRUPTION_TYPES.map((type, idx) => ({ id: `t${idx}`, focusStartedAt: 1, type, atMs: idx }));
    expect(restoreInterruptions(ok)).toHaveLength(INTERRUPTION_TYPES.length);
  });
});

describe("withinFocus — join by startedAt (test #1, F4/D4)", () => {
  it("matches interruptions to completed focus sessions only", () => {
    const log = [entry(1000), entry(2000), entry(3000, "break")];
    const interruptions: Interruption[] = [
      { id: "a", focusStartedAt: 1000, type: "social", atMs: 1050 },
      { id: "b", focusStartedAt: 2000, type: "noise", atMs: 2050 },
      // break session start must not match
      { id: "c", focusStartedAt: 3000, type: "people", atMs: 3050 },
    ];
    expect(withinFocus(interruptions, log).map((i) => i.id)).toEqual(["a", "b"]);
  });

  it("orphans (abandoned/reset intervals) are ignored, never deleted", () => {
    const log = [entry(1000)];
    const orphans: Interruption[] = [
      { id: "orphan-1", focusStartedAt: 999, type: "other", atMs: 999 },
      { id: "orphan-2", focusStartedAt: 1001, type: "hunger", atMs: 1001 },
    ];
    expect(withinFocus(orphans, log)).toEqual([]);
  });

  it("empty log matches nothing", () => {
    const interruptions: Interruption[] = [
      { id: "a", focusStartedAt: 1000, type: "social", atMs: 1050 },
    ];
    expect(withinFocus(interruptions, [])).toEqual([]);
  });
});
