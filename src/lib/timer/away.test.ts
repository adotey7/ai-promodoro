// Spec 009 — pure logic tests for src/lib/timer/away.ts. Machine-level behavior
// (pause integrity, restore-on-hydrate) is covered by machine.test.ts, which must
// stay untouched (NF1). Hook-level wiring (visibilitychange, tick) is validated
// manually per spec 009 V1–V5; this module's predicates are the decision core.

import { describe, expect, it, vi } from "vitest";
import { DEFAULT_DURATIONS, initialState, pause, start, type TimerState } from "./machine";
import {
  autoPauseEnabled,
  HIDDEN_GRACE_MS,
  IDLE_PAUSE_MS,
  setupIdleDetection,
  shouldPauseHidden,
  type IdleDetectorLike,
  type IdleEnv,
} from "./away";

const T0 = 1_000_000_000_000;

/** A running focus interval, as produced by the real machine. */
function runningFocus(overrides: Partial<TimerState> = {}): TimerState {
  return { ...start(initialState(), T0, DEFAULT_DURATIONS), ...overrides };
}

/** A running break interval. */
function runningBreak(): TimerState {
  return start({ ...initialState(), phase: "break" }, T0, DEFAULT_DURATIONS);
}

describe("shouldPauseHidden (F1 grace boundary)", () => {
  it("pauses only after the grace has fully elapsed on running focus", () => {
    const s = runningFocus();
    expect(shouldPauseHidden(s, T0 + HIDDEN_GRACE_MS - 1, T0)).toBe(false);
    expect(shouldPauseHidden(s, T0 + HIDDEN_GRACE_MS, T0)).toBe(true);
    expect(shouldPauseHidden(s, T0 + HIDDEN_GRACE_MS + 60_000, T0)).toBe(true);
  });

  it("never pauses when the tab was never hidden", () => {
    expect(shouldPauseHidden(runningFocus(), T0 + 60_000, null)).toBe(false);
  });

  it("never pauses when not running focus (paused, idle, break)", () => {
    const pausedFocus = pause(runningFocus(), T0);
    expect(shouldPauseHidden(pausedFocus, T0 + HIDDEN_GRACE_MS + 1, T0)).toBe(false);

    const idle = initialState();
    expect(shouldPauseHidden(idle, T0 + HIDDEN_GRACE_MS + 1, T0)).toBe(false);

    expect(shouldPauseHidden(runningBreak(), T0 + HIDDEN_GRACE_MS + 1, T0)).toBe(false);
  });

  it("is monotonic: once paused by this feature it stays paused (D4)", () => {
    // After the pause the machine status is `paused`; the predicate is false
    // forever, even with a (flicker-induced) fresh hiddenAt (D2: no auto-resume).
    const s = pause(runningFocus(), T0);
    expect(shouldPauseHidden(s, T0 + 10_000, T0)).toBe(false);
    expect(shouldPauseHidden(s, T0 + 10_000, T0 + 6_000)).toBe(false);
  });

  it("near end-time: while still running, pause wins before complete (V3)", () => {
    // endsAt is 2s away (now < endsAt) but hidden past grace → still pausable.
    const nearEnd = runningFocus({ endsAt: T0 + 2_000 });
    expect(shouldPauseHidden(nearEnd, T0 + HIDDEN_GRACE_MS + 1, T0)).toBe(true);
  });
});

describe("autoPauseEnabled (spec 012 F4 gate)", () => {
  it("defaults to on; only an explicit false disables", () => {
    expect(autoPauseEnabled(undefined)).toBe(true); // spec 009 era / fresh install
    expect(autoPauseEnabled(true)).toBe(true);
    expect(autoPauseEnabled(false)).toBe(false);
  });
});

describe("setupIdleDetection (F4 progressive enhancement)", () => {
  it("returns null when IdleDetector or permissions are absent", async () => {
    expect(await setupIdleDetection({}, IDLE_PAUSE_MS, vi.fn())).toBeNull();
    expect(
      await setupIdleDetection({ IdleDetector: class {} as unknown as IdleEnv["IdleDetector"] }, IDLE_PAUSE_MS, vi.fn()),
    ).toBeNull();
  });

  it("returns null when permission is denied or the query throws", async () => {
    const denied: IdleEnv = {
      IdleDetector: class {
        userState = "active";
        addEventListener() {}
        removeEventListener() {}
        start() {
          return Promise.resolve();
        }
      },
      permissions: {
        query: vi.fn().mockResolvedValue({ state: "denied" }),
      },
    };
    expect(await setupIdleDetection(denied, IDLE_PAUSE_MS, vi.fn())).toBeNull();

    const queryThrows: IdleEnv = {
      ...denied,
      permissions: { query: vi.fn().mockRejectedValue(new Error("nope")) },
    };
    expect(await setupIdleDetection(queryThrows, IDLE_PAUSE_MS, vi.fn())).toBeNull();
  });

  it("starts the detector and fires onChange with the detector's user state (granted)", async () => {
    const onChange = vi.fn();
    let changeListener: (() => void) | null = null;
    let created: FakeDetector | null = null;
    const startSpy = vi.fn().mockResolvedValue(undefined);
    class FakeDetector implements IdleDetectorLike {
      userState: "active" | "idle" | undefined = "active";
      constructor() {
        created = this;
      }
      addEventListener(_t: string, l: () => void) {
        changeListener = l;
      }
      removeEventListener(_t: string, l: () => void) {
        if (changeListener === l) changeListener = null;
      }
      start = startSpy;
    }
    const env: IdleEnv = {
      IdleDetector: FakeDetector,
      permissions: { query: vi.fn().mockResolvedValue({ state: "granted" }) },
    };

    const handle = await setupIdleDetection(env, 60_000, onChange);
    expect(handle).not.toBeNull();
    expect(startSpy).toHaveBeenCalledWith({ threshold: 60_000 });

    // Simulate 60s of inactivity → detector flips userState → onChange fires.
    created!.userState = "idle";
    (changeListener as unknown as { call: () => void }).call(null);
    expect(onChange).toHaveBeenCalledWith("idle");

    // stop() unregisters the listener.
    handle!.stop();
    expect(changeListener).toBeNull();
  });

  it("returns null silently when start() throws", async () => {
    const env: IdleEnv = {
      IdleDetector: class {
        userState = "active";
        addEventListener() {}
        removeEventListener() {}
        start() {
          return Promise.reject(new Error("SecurityError"));
        }
      },
      permissions: { query: vi.fn().mockResolvedValue({ state: "granted" }) },
    };
    expect(await setupIdleDetection(env, IDLE_PAUSE_MS, vi.fn())).toBeNull();
  });
});
