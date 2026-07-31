// Day-stats tests — spec 010 test list #1–#5. Fixed "now" so day math is
// deterministic; same posture as coach/stats.test.ts.
import { describe, expect, it } from "vitest";
import { computeDayStats, dayKey, type DayStats } from "./stats";
import type { CompletedInterval } from "@/lib/timer/machine";

const NOW = new Date(2026, 6, 30, 12, 0, 0); // Thu Jul 30 2026, noon local
const DAY = 86_400_000;

function focus(daysAgo: number, hour: number, plannedMin = 25): CompletedInterval {
  const start = new Date(2026, 6, 30 - daysAgo, hour, 0, 0);
  return {
    type: "focus",
    startedAt: start.getTime(),
    plannedMin,
    completedAt: start.getTime() + plannedMin * 60_000,
  };
}

// A break entry: same shape, type "break", optional completion gap so it can
// simulate one started before/after a focus completed.
function brk(daysAgo: number, hour: number, plannedMin = 5): CompletedInterval {
  const start = new Date(2026, 6, 30 - daysAgo, hour, 0, 0);
  return { type: "break", startedAt: start.getTime(), plannedMin, completedAt: start.getTime() + plannedMin * 60_000 };
}

describe("computeDayStats — empty state (test #1)", () => {
  it("empty log → zeros, no best window, honest tasksCompleted null", () => {
    const s = computeDayStats([], NOW);
    expect(s.date).toBe(dayKey(NOW.getTime()));
    expect(s.completedIntervals).toBe(0);
    expect(s.focusMinutesTotal).toBe(0);
    expect(s.breakMinutesTotal).toBe(0);
    expect(s.completedPomodoros).toBe(0);
    expect(s.longestFocus).toBe(0);
    expect(s.bestWindowStart).toBeNull();
    expect(s.tasksCompleted).toBeNull();
  });
});

describe("computeDayStats — seeded day (test #2)", () => {
  it("aggregates all focus fields from today's completed intervals", () => {
    const log = [focus(0, 9, 25), focus(0, 10, 50)];
    const s = computeDayStats(log, NOW);
    expect(s.completedIntervals).toBe(2);
    expect(s.focusMinutesTotal).toBe(75);
    expect(s.completedPomodoros).toBe(3); // 75/25
    expect(s.longestFocus).toBe(50);
    expect(s.bestWindowStart).toBe(9); // bucket 9–11 holds both
  });

  it("yesterday's focus never leaks into today", () => {
    const s = computeDayStats([focus(1, 9), focus(2, 9)], NOW);
    expect(s.completedIntervals).toBe(0);
    expect(s.focusMinutesTotal).toBe(0);
    expect(s.completedPomodoros).toBe(0);
    expect(s.bestWindowStart).toBeNull();
  });
});

describe("computeDayStats — honest breaks (test #3)", () => {
  it("break after today's focus counts", () => {
    const log = [focus(0, 9, 25), brk(0, 10, 5)];
    const s = computeDayStats(log, NOW);
    expect(s.breakMinutesTotal).toBe(5);
  });

  it("stray break at the top of the day (yesterday's focus) is excluded", () => {
    // yesterday focus completes 08:25; today's break at 09:00 has no *today*
    // focus before it — the only completed focus was yesterday.
    const log = [focus(1, 8, 25), brk(0, 9, 5)];
    const s = computeDayStats(log, NOW);
    expect(s.completedIntervals).toBe(0);
    expect(s.breakMinutesTotal).toBe(0);
  });
});

describe("computeDayStats — best window (test #4)", () => {
  it("picks the 3h bucket with the focus cluster", () => {
    const log = [focus(0, 9), focus(0, 10), focus(0, 11)];
    expect(computeDayStats(log, NOW).bestWindowStart).toBe(9);
  });

  it("ties resolve to the earliest bucket", () => {
    const log = [focus(0, 1), focus(0, 14)]; // buckets 0 and 12, one each
    expect(computeDayStats(log, NOW).bestWindowStart).toBe(0);
  });
});

describe("computeDayStats — midnight boundary (test #5)", () => {
  it("a session spanning midnight attributes to the day it STARTED", () => {
    // yesterday 23:55 → today 00:25. Start-attributed: counts for yesterday,
    // so today is empty.
    const start = new Date(2026, 6, 29, 23, 55, 0).getTime();
    const e: CompletedInterval = {
      type: "focus",
      startedAt: start,
      plannedMin: 30,
      completedAt: start + 30 * 60_000,
    };
    const s = computeDayStats([e], NOW);
    expect(s.completedIntervals).toBe(0);
    expect(s.focusMinutesTotal).toBe(0);
  });
});
