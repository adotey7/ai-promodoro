import { describe, expect, it } from "vitest";
import {
  complete,
  DEFAULT_DURATIONS,
  formatMMSS,
  initialState,
  parseOverrides,
  parseUrlDurations,
  pause,
  phaseAfter,
  remainingMs,
  reset,
  restore,
  skip,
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

  it("2b (spec 012 F3): custom longBreakEvery is honored; default stays 4", () => {
    expect(phaseAfter("focus", 3, 3)).toBe("long-break");
    expect(phaseAfter("focus", 2, 3)).toBe("break");
    expect(phaseAfter("focus", 6, 6)).toBe("long-break");
    expect(phaseAfter("focus", 4, 4)).toBe("long-break"); // default path unchanged
  });

  it("3: reset returns to a fresh idle focus, zeroing the cycle, without producing a log entry", () => {
    let s = start(initialState(), T0, D);
    s = reset();
    expect(s).toEqual(initialState());
    expect(s.status).toBe("idle");
    expect(s.endsAt).toBeNull();

    let p = pause(start(initialState(), T0, D), T0 + 5_000);
    p = reset();
    expect(p.status).toBe("idle");
    expect(p.remainingMsWhenPaused).toBeNull();

    // reset from a queued/running break gets back to a fresh focus (restart)
    const broke = complete(start(initialState(), T0, D), T0 + D.focusMs + 1, D)!;
    expect(broke.state.phase).toBe("break");
    const restarted = reset();
    expect(restarted.phase).toBe("focus");
    expect(restarted.focusCount).toBe(0);

    // complete() is the only entry producer; reset never returns one (D3)
    expect(complete(reset(), T0 + D.focusMs + 1, D)).toBeNull();
  });

  it("4: skip advances past the current phase without logging (break → focus, focus → break)", () => {
    // queued break after one completed focus
    const broke = complete(start(initialState(), T0, D), T0 + D.focusMs + 1, D)!.state;
    expect(broke.phase).toBe("break");
    expect(broke.focusCount).toBe(1);

    const skipped = skip(broke);
    expect(skipped.phase).toBe("focus");
    expect(skipped.status).toBe("idle");
    expect(skipped.focusCount).toBe(1); // cycle progress kept
    expect(skipped.endsAt).toBeNull();

    // long-break → focus too
    const long = complete(start({ ...initialState(), focusCount: 3 }, T0, D), T0 + D.focusMs + 1, D)!.state;
    expect(long.phase).toBe("long-break");
    expect(skip(long).phase).toBe("focus");

    // skip during a running break abandons it and queues focus
    const running = start(broke, T0, D);
    const midSkip = skip(running);
    expect(midSkip.status).toBe("idle");
    expect(midSkip.phase).toBe("focus");

    // skipping a focus queues a short break without counting it
    const focusSkip = skip(initialState());
    expect(focusSkip.phase).toBe("break");
    expect(focusSkip.focusCount).toBe(0);

    // D3: skip never produces a log entry
    expect(complete(skip(broke), T0 + D.breakMs + 1, D)).toBeNull();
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

  it("parseUrlDurations (spec 012 F6): only present params → Partial; absent keys omitted", () => {
    expect(parseUrlDurations("?focus=30s")).toEqual({ focusMs: 30_000 });
    expect(parseUrlDurations("?focus=5m&long=2m")).toEqual({ focusMs: 300_000, longBreakMs: 120_000 });
    expect(parseUrlDurations("?focus=banana")).toEqual({}); // garbage → nothing
    expect(parseUrlDurations("")).toEqual({});
  });

  it("restore: running interval that ended while away auto-completes into next phase", () => {
    const running = start(initialState(), T0, D);
    const { state, entry } = restore(running, T0 + D.focusMs + 5_000, D);
    expect(state.phase).toBe("break");
    expect(state.status).toBe("idle");
    expect(entry?.type).toBe("focus");
  });

  it("complete/restore honor a custom longBreakEvery (spec 012 F3)", () => {
    // 3rd focus with every=3 → long break
    const third = start({ ...initialState(), focusCount: 2 }, T0, D);
    const done = complete(third, T0 + D.focusMs + 1, D, 3);
    expect(done?.state.phase).toBe("long-break");
    // same input, default every=4 → short break (defaults unchanged)
    const dflt = complete(third, T0 + D.focusMs + 1, D);
    expect(dflt?.state.phase).toBe("break");

    // restore with a custom every auto-completes into the right next phase
    const running = start({ ...initialState(), focusCount: 2 }, T0, D);
    const { state } = restore(running, T0 + D.focusMs + 5_000, D, 3);
    expect(state.phase).toBe("long-break");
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
