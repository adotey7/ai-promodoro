// Dashboard stats tests — spec 013 test list #1–#5. Fixed "now" so day/week
// math is deterministic; same posture as coach/stats.test.ts and recap/stats.test.ts.
import { describe, expect, it } from "vitest";
import { computeDashboard, DASHBOARD_WINDOWS, type DashboardStats } from "./dashboard";
import { computeStats } from "@/lib/coach/stats";
import { computeDayStats, dayKey } from "@/lib/recap/stats";
import { emptyTaskList, type TaskListState } from "@/lib/tasks/model";
import type { CompletedInterval } from "@/lib/timer/machine";
import type { Interruption } from "@/lib/interruptions/model";

// Wed Jul 29 2026, noon local — a Wednesday, so the Monday-start week split is
// deterministic and testable.
const NOW = new Date(2026, 6, 29, 12, 0, 0);
const DAY = 86_400_000;

function focus(daysAgo: number, hour: number, plannedMin = 25): CompletedInterval {
  const start = new Date(2026, 6, 29 - daysAgo, hour, 0, 0);
  return { type: "focus", startedAt: start.getTime(), plannedMin, completedAt: start.getTime() + plannedMin * 60_000 };
}

function interruption(type: Interruption["type"], daysAgo: number, hour: number, focusStart: number): Interruption {
  return { id: crypto.randomUUID(), type, focusStartedAt: focusStart, atMs: new Date(2026, 6, 29 - daysAgo, hour, 0, 0).getTime() };
}

const tasks = (t: TaskListState["tasks"]): TaskListState => ({ goal: "g", tasks: t, activeTaskId: null });

describe("computeDashboard — window bucketing (test #1)", () => {
  it("always returns windowDays consecutive local-day buckets ending today", () => {
    const s = computeDashboard([], [], emptyTaskList, NOW, 7);
    expect(s.days).toHaveLength(7);
    expect(s.days[0].key).toBe(dayKey(NOW.getTime() - 6 * DAY));
    expect(s.days[6].key).toBe(dayKey(NOW.getTime()));
  });

  it("days with no focus are zero buckets, not missing", () => {
    // focus 4 days ago only (Jul 25 → bucket index 2 of 7)
    const log = [focus(4, 9)];
    const s = computeDashboard(log, [], emptyTaskList, NOW, 7);
    expect(s.days.map((d) => d.focusMinutes)).toEqual([0, 0, 25, 0, 0, 0, 0]);
  });

  it("sessions attribute to their START day (midnight-spanning case)", () => {
    // starts yesterday 23:55, ends today 00:25 — attributes to yesterday
    const start = new Date(2026, 6, 28, 23, 55, 0).getTime();
    const e: CompletedInterval = { type: "focus", startedAt: start, plannedMin: 30, completedAt: start + 30 * 60_000 };
    const s = computeDashboard([e], [], emptyTaskList, NOW, 7);
    expect(s.days[5].focusMinutes).toBe(30); // day 5 = 1 day ago
    expect(s.days[6].focusMinutes).toBe(0); // today stays empty
  });

  it("a session outside the window is excluded", () => {
    const s = computeDashboard([focus(8, 9)], [], emptyTaskList, NOW, 7);
    expect(s.focusSessions).toBe(0);
    expect(s.focusMinutes).toBe(0);
  });

  it("14d and 30d windows expand the bucket count", () => {
    for (const w of DASHBOARD_WINDOWS) {
      const s = computeDashboard([], [], emptyTaskList, NOW, w);
      expect(s.days).toHaveLength(w);
      expect(s.windowDays).toBe(w);
    }
  });
});

describe("computeDashboard — aggregation parity with coach (test #2)", () => {
  it("7d totals match computeStats for the same inputs", () => {
    const log = [focus(0, 9), focus(0, 10, 50), focus(1, 14), focus(3, 9)];
    const s = computeDashboard(log, [], emptyTaskList, NOW, 7);
    const c = computeStats(log, emptyTaskList, [], NOW);
    expect(s.focusSessions).toBe(c.focusSessions7d);
    expect(s.focusMinutes).toBe(c.focusMinutes7d);
    expect(s.activeDays).toBe(c.activeDays7d);
    expect(s.sessionsPerActiveDay).toBeCloseTo(c.sessionsPerActiveDay, 10);
    expect(s.dayStreak).toBe(c.dayStreak);
    expect(s.bestWindowStart).toBe(c.bestWindowStart);
  });

  it("today's recap numbers agree with the last bucket", () => {
    const log = [focus(0, 9, 25), focus(0, 10, 50)];
    const s = computeDashboard(log, [], emptyTaskList, NOW, 7);
    const d = computeDayStats(log, NOW);
    expect(s.days[6].focusMinutes).toBe(d.focusMinutesTotal);
    expect(s.days[6].focusSessions).toBe(d.completedIntervals);
  });
});

describe("computeDashboard — week-over-week (test #2 continued)", () => {
  it("null when last week has no focus", () => {
    expect(computeDashboard([focus(1, 9)], [], emptyTaskList, NOW, 7).weekDelta).toBeNull();
    expect(computeDashboard([focus(2, 9)], [], emptyTaskList, NOW, 7).weekDelta).toBeNull();
  });

  it("compares calendar weeks (Monday start)", () => {
    // NOW = Wed Jul 29. This week starts Mon Jul 27; last week Mon Jul 20.
    // focus(1)=Tue Jul 28 (this week), focus(6)=Wed Jul 22 (last week), focus(8)=Mon Jul 20 (last week).
    const log = [focus(1, 9, 25), focus(6, 9, 50), focus(8, 9, 25)];
    const s = computeDashboard(log, [], emptyTaskList, NOW, 14);
    expect(s.weekDelta).toEqual({ thisWeekMinutes: 25, lastWeekMinutes: 75, deltaPct: -67 });
  });

  it("handles a zero current week honestly", () => {
    const s = computeDashboard([focus(6, 9, 100)], [], emptyTaskList, NOW, 14);
    expect(s.weekDelta).toEqual({ thisWeekMinutes: 0, lastWeekMinutes: 100, deltaPct: -100 });
  });
});

describe("computeDashboard — interruption breakdown (test #3)", () => {
  const withLog = [focus(0, 9, 25)]; // completed focus, started today 09:00
  const focusStart = withLog[0].startedAt;

  it("counts only interruptions inside completed focus sessions", () => {
    const orphans: Interruption[] = [interruption("noise", 0, 9, focusStart + 999_999_999)];
    const joined: Interruption[] = [interruption("social", 0, 10, focusStart), interruption("noise", 0, 11, focusStart)];
    const s = computeDashboard(withLog, [...orphans, ...joined], emptyTaskList, NOW, 7);
    expect(s.interruptions).toEqual([
      { type: "social", count: 1 },
      { type: "noise", count: 1 },
    ]);
    expect(s.interruptionsPerFocusSession).toBe(2);
  });

  it("omits types with zero occurrences", () => {
    const s = computeDashboard([], [], emptyTaskList, NOW, 7);
    expect(s.interruptions).toEqual([]);
    expect(s.interruptionsPerFocusSession).toBe(0);
  });

  it("sorts by count descending and excludes out-of-window entries", () => {
    const old = interruption("hunger", 9, 9, focus(9, 9).startedAt);
    const both = [interruption("people", 0, 9, focusStart), interruption("people", 0, 10, focusStart), interruption("hunger", 0, 11, focusStart)];
    const s = computeDashboard(withLog, [old, ...both], emptyTaskList, NOW, 7);
    expect(s.interruptions).toEqual([
      { type: "people", count: 2 },
      { type: "hunger", count: 1 },
    ]);
  });

  it("ratio matches the coach formula for the same window", () => {
    const joined = [interruption("social", 0, 10, focusStart), interruption("social", 0, 11, focusStart)];
    const s = computeDashboard(withLog, joined, emptyTaskList, NOW, 7);
    const c = computeStats(withLog, emptyTaskList, joined, NOW);
    expect(s.interruptionsPerFocusSession).toBeCloseTo(c.interruptionsPerFocusSession, 10);
  });
});

describe("computeDashboard — task aggregates (test #4)", () => {
  it("sums created/completed tasks and pomodoro counts", () => {
    const list = tasks([
      { id: "a", title: "A", estPomodoros: 3, donePomodoros: 3, done: true },
      { id: "b", title: "B", estPomodoros: 2, donePomodoros: 1, done: false },
    ]);
    const s = computeDashboard([], [], list, NOW, 7);
    expect(s.tasksCreated).toBe(2);
    expect(s.tasksCompleted).toBe(1);
    expect(s.pomodorosTicked).toBe(4);
    expect(s.pomodorosEstimated).toBe(5);
  });
});

describe("computeDashboard — edge cases (test #5)", () => {
  it("empty log → zero everything, no best window", () => {
    const s = computeDashboard([], [], emptyTaskList, NOW, 7);
    expect(s.focusSessions).toBe(0);
    expect(s.focusMinutes).toBe(0);
    expect(s.activeDays).toBe(0);
    expect(s.sessionsPerActiveDay).toBe(0);
    expect(s.dayStreak).toBe(0);
    expect(s.bestWindowStart).toBeNull();
    expect(s.weekDelta).toBeNull();
  });

  it("breaks-only log counts nothing (no focus sessions)", () => {
    const brk: CompletedInterval = {
      type: "break",
      startedAt: new Date(2026, 6, 29, 9, 0, 0).getTime(),
      plannedMin: 5,
      completedAt: new Date(2026, 6, 29, 9, 5, 0).getTime(),
    };
    const s = computeDashboard([brk], [], emptyTaskList, NOW, 7);
    expect(s.focusSessions).toBe(0);
    expect(s.focusMinutes).toBe(0);
  });

  it("future-dated entries are ignored by the window", () => {
    const future: CompletedInterval = {
      type: "focus",
      startedAt: NOW.getTime() + DAY,
      plannedMin: 25,
      completedAt: NOW.getTime() + DAY + 25 * 60_000,
    };
    const s = computeDashboard([future], [], emptyTaskList, NOW, 7);
    expect(s.focusSessions).toBe(0);
  });

  it("junk entries (missing fields) are skipped by bucketing", () => {
    const junk = [{ type: "focus", startedAt: undefined, plannedMin: 25 }] as unknown as CompletedInterval[];
    const s = computeDashboard([...junk, focus(1, 9)], [], emptyTaskList, NOW, 7);
    expect(s.focusSessions).toBe(1);
  });
});
