import { describe, expect, it } from "vitest";
import {
  complete,
  DEFAULT_DURATIONS,
  formatMMSS,
  initialState,
  parseOverrides,
  pause,
  phaseAfter,
  remainingMs,
  reset,
  restore,
  start,
} from "./machine";

const D = DEFAULT_DURATIONS;
const T0 = 1_700_000_000_000;

describe("state machine — spec 001 test list", () => {
  it("1: idle → running → paused → running → completes → idle(next=break)", () => {
    let s = initialState();
    s = start(s, T0, D);
    expect(s.status).toBe("running");
    expect(s.endsAt).toBe(T0 + D.focusMs);

    s = pause(s, T0 + 10_000);
    expect(s.status).toBe("paused");
    expect(s.remainingMsWhenPaused).toBe(D.focusMs - 10_000);

    s = start(s, T0 + 20_000, D); // resume
    expect(s.endsAt).toBe(T0 + 20_000 + D.focusMs - 10_000);

    const done = complete(s, s.endsAt! + 1, D);
    expect(done).not.toBeNull();
    expect(done!.state.status).toBe("idle");
    expect(done!.state.phase).toBe("break");
    expect(done!.state.focusCount).toBe(1);
    expect(done!.entry.type).toBe("focus");
    expect(done!.entry.startedAt).toBe(T0);
    expect(done!.entry.plannedMin).toBe(25);
  });

  it("2: 4th focus completion queues long break, not short break", () => {
    expect(phaseAfter("focus", 1)).toBe("break");
    expect(phaseAfter("focus", 2)).toBe("break");
    expect(phaseAfter("focus", 3)).toBe("break");
    expect(phaseAfter("focus", 4)).toBe("long-break");
    expect(phaseAfter("break", 4)).toBe("focus");
  });

  it("3: reset from running and paused clears without producing a log entry", () => {
    let s = start(initialState(), T0, D);
    s = reset(s);
    expect(s.status).toBe("idle");
    expect(s.endsAt).toBeNull();

    let p = pause(start(initialState(), T0, D), T0 + 5_000);
    p = reset(p);
    expect(p.status).toBe("idle");
    expect(p.remainingMsWhenPaused).toBeNull();

    // complete() is the only entry producer; reset never returns one (D3)
    expect(complete(reset(start(initialState(), T0, D)), T0 + D.focusMs + 1, D)).toBeNull();
  });

  it("5: endsAt math — remaining derived from clock, clamps at 0", () => {
    const s = start(initialState(), T0, D);
    expect(remainingMs(s, T0 + 1_000, D)).toBe(D.focusMs - 1_000);
    expect(remainingMs(s, T0 + D.focusMs + 999_999, D)).toBe(0);
  });

  it("parseOverrides: 30s → 30_000, 5m → 300_000, garbage falls back to defaults", () => {
    expect(parseOverrides("?focus=30s&break=10s&long=20s")).toEqual({
      focusMs: 30_000,
      breakMs: 10_000,
      longBreakMs: 20_000,
    });
    expect(parseOverrides("?focus=5m")).toMatchObject({ focusMs: 300_000 });
    expect(parseOverrides("?focus=banana")).toEqual(DEFAULT_DURATIONS);
  });

  it("restore: running interval that ended while away auto-completes into next phase", () => {
    const running = start(initialState(), T0, D);
    const { state, entry } = restore(running, T0 + D.focusMs + 5_000, D);
    expect(state.phase).toBe("break");
    expect(state.status).toBe("idle");
    expect(entry?.type).toBe("focus");
  });

  it("restore: malformed persisted data falls back to initial state", () => {
    expect(restore({ nonsense: true }, T0, D).state).toEqual(initialState());
    expect(restore(null, T0, D).state).toEqual(initialState());
  });

  it("formatMMSS pads correctly", () => {
    expect(formatMMSS(25 * 60_000)).toBe("25:00");
    expect(formatMMSS(61_500)).toBe("01:02"); // ceil
    expect(formatMMSS(0)).toBe("00:00");
  });
});
