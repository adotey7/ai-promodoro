// Stats tests — spec 003 test list #1–#6. Fixed "now" so day math is deterministic.
import { describe, expect, it } from "vitest";
import { computeStats, enoughData, MIN_SESSIONS_FOR_COACH } from "./stats";
import { emptyTaskList, type TaskListState } from "@/lib/tasks/model";
import type { CompletedInterval } from "@/lib/timer/machine";
// Spec 008 — interruption aggregates (test list #2/#3). Same fixed NOW; a
// helper builds an interruption tied to a completed focus session.
import { enoughInterruptionData, MIN_INTERRUPTIONS_FOR_COACH } from "./stats";
import type { Interruption } from "@/lib/interruptions/model";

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

describe("computeStats — empty state (test #1)", () => {
  it("empty log → all zeros, no best window, honesty gate closed", () => {
    const s = computeStats([], emptyTaskList, [], NOW);
    expect(s.focusSessions7d).toBe(0);
    expect(s.focusMinutes7d).toBe(0);
    expect(s.activeDays7d).toBe(0);
    expect(s.sessionsPerActiveDay).toBe(0);
    expect(s.dayStreak).toBe(0);
    expect(s.bestWindowStart).toBeNull();
    expect(s.allTimeFocusSessions).toBe(0);
    expect(enoughData([])).toBe(false);
  });
});

describe("computeStats — start-day attribution (test #2)", () => {
  it("the 7d window filters by start time, not completion time", () => {
    const start = NOW.getTime() - 7 * DAY - 20 * 60_000; // 20 min before the cutoff
    const e: CompletedInterval = {
      type: "focus",
      startedAt: start,
      plannedMin: 30, // completes AFTER the cutoff — still excluded
      completedAt: start + 30 * 60_000,
    };
    expect(computeStats([e], emptyTaskList, [], NOW).focusSessions7d).toBe(0);
  });

  it("a session spanning midnight counts toward the day/hour it STARTED", () => {
    // yesterday 23:55 → today 00:25: bucket 21 (hour 23) if start-attributed,
    // bucket 0 (hour 0) if completion-attributed.
    const start = new Date(2026, 6, 29, 23, 55, 0).getTime();
    const e: CompletedInterval = {
      type: "focus",
      startedAt: start,
      plannedMin: 30,
      completedAt: start + 30 * 60_000,
    };
    const s = computeStats([e], emptyTaskList, [], NOW);
    expect(s.bestWindowStart).toBe(21);
    expect(s.dayStreak).toBe(1); // back-filled from yesterday, not "today"
  });
});

describe("computeStats — best window (test #3)", () => {
  it("picks the fixed 3h bucket containing the focus cluster", () => {
    const log = [focus(0, 9), focus(1, 10), focus(2, 11)];
    expect(computeStats(log, emptyTaskList, [], NOW).bestWindowStart).toBe(9);
  });

  it("ties resolve to the earliest bucket", () => {
    const log = [focus(0, 1), focus(0, 14)]; // buckets 0 and 12, one each
    expect(computeStats(log, emptyTaskList, [], NOW).bestWindowStart).toBe(0);
  });
});

describe("computeStats — streak (test #4)", () => {
  it("today-only log → streak 1", () => {
    expect(computeStats([focus(0, 9)], emptyTaskList, [], NOW).dayStreak).toBe(1);
  });

  it("empty today still counts backward from yesterday", () => {
    const log = [focus(1, 9), focus(2, 9), focus(3, 9)];
    expect(computeStats(log, emptyTaskList, [], NOW).dayStreak).toBe(3);
  });

  it("a gap day breaks the streak", () => {
    const log = [focus(0, 9), focus(2, 9)];
    expect(computeStats(log, emptyTaskList, [], NOW).dayStreak).toBe(1);
  });
});

describe("computeStats — window + task aggregates (tests #2/#5 coverage)", () => {
  it("7d window excludes older sessions; break entries never count", () => {
    const log = [
      focus(0, 9),
      focus(6, 9),
      focus(8, 9), // outside window
      { ...focus(0, 10), type: "break" as const },
    ];
    const s = computeStats(log, emptyTaskList, [], NOW);
    expect(s.focusSessions7d).toBe(2);
    expect(s.allTimeFocusSessions).toBe(3);
    expect(s.activeDays7d).toBe(2);
    expect(s.sessionsPerActiveDay).toBe(1);
    expect(s.focusMinutes7d).toBe(50);
  });

  it("task aggregates respect done/tick/estimate (test #5)", () => {
    const l: TaskListState = {
      goal: "g",
      activeTaskId: null,
      tasks: [
        { id: "a", title: "a", estPomodoros: 2, donePomodoros: 2, done: true },
        { id: "b", title: "b", estPomodoros: 3, donePomodoros: 1, done: false },
      ],
    };
    const s = computeStats([], l, [], NOW);
    expect(s.tasksCreated).toBe(2);
    expect(s.tasksCompleted).toBe(1);
    expect(s.pomodorosTicked).toBe(3);
    expect(s.pomodorosEstimated).toBe(5);
  });
});

describe("enoughData — honesty gate (test #6)", () => {
  it(`closed at ${MIN_SESSIONS_FOR_COACH - 1} focus sessions, open at ${MIN_SESSIONS_FOR_COACH}`, () => {
    const four = [focus(0, 8), focus(0, 9), focus(1, 8), focus(1, 9)];
    const five = [...four, focus(2, 8)];
    expect(enoughData(four)).toBe(false);
    expect(enoughData(five)).toBe(true);
  });
});

// Spec 008 — interruption aggregates (test list #2/#3). Same fixed NOW; a
// helper builds an interruption tied to a completed focus session.
function interruption(focusStartedAt: number, type: Interruption["type"], atMs: number): Interruption {
  return { id: `i-${type}-${atMs}`, focusStartedAt, type, atMs };
}

describe("computeStats — interruption aggregates (spec 008 test #2)", () => {
  it("empty interruptions → zeros and null top type", () => {
    const s = computeStats([focus(0, 9)], emptyTaskList, [], NOW);
    expect(s.interruptions7d).toBe(0);
    expect(s.interruptionsPerFocusSession).toBe(0);
    expect(s.topInterruptionType).toBeNull();
  });

  it("counts interruptions inside completed focus sessions in the 7d window", () => {
    const log = [focus(0, 9), focus(1, 10), focus(1, 11)];
    const interruptions = [
      interruption(log[0].startedAt, "social", log[0].startedAt + 1),
      interruption(log[0].startedAt, "noise", log[0].startedAt + 2),
      interruption(log[1].startedAt, "social", log[1].startedAt + 1),
      interruption(log[1].startedAt, "social", log[1].startedAt + 2),
    ];
    const s = computeStats(log, emptyTaskList, interruptions, NOW);
    expect(s.interruptions7d).toBe(4);
    expect(s.interruptionsPerFocusSession).toBeCloseTo(4 / 3);
    expect(s.topInterruptionType).toBe("social");
  });

  it("orphans (reset intervals) are excluded from every aggregate", () => {
    const log = [focus(0, 9)];
    const orphans = [
      interruption(123_456, "people", 123_456 + 1), // no completed session with this start
      interruption(999_999, "noise", 999_999 + 1),
    ];
    const s = computeStats(log, emptyTaskList, orphans, NOW);
    expect(s.interruptions7d).toBe(0);
    expect(s.interruptionsPerFocusSession).toBe(0);
    expect(s.topInterruptionType).toBeNull();
  });

  it("ties resolve to the first-seen type, not insertion order", () => {
    const log = [focus(0, 9), focus(1, 10)];
    // noise seen first (earlier atMs), social seen later — both appear twice.
    const interruptions = [
      interruption(log[1].startedAt, "noise", log[1].startedAt + 1),
      interruption(log[1].startedAt, "social", log[1].startedAt + 2),
      interruption(log[0].startedAt, "noise", log[0].startedAt + 1),
      interruption(log[0].startedAt, "social", log[0].startedAt + 2),
    ];
    const s = computeStats(log, emptyTaskList, interruptions, NOW);
    expect(s.topInterruptionType).toBe("noise");
  });

  it("interruptions outside the 7d window are excluded", () => {
    const old = focus(8, 9); // outside the 7d window
    const now = focus(0, 9);
    const log = [now, old];
    const s = computeStats(
      log,
      emptyTaskList,
      [interruption(old.startedAt, "hunger", old.startedAt + 1)],
      NOW,
    );
    expect(s.interruptions7d).toBe(0);
    expect(s.topInterruptionType).toBeNull();
  });
});

describe("enoughInterruptionData — distraction honesty gate (spec 008 test #3)", () => {
  const fiveSessions = [focus(0, 8), focus(0, 9), focus(1, 8), focus(1, 9), focus(2, 8)];
  const fourSessions = fiveSessions.slice(0, 4);

  it("4 focus + 9 interruptions → no distraction advice", () => {
    const interruptions = Array.from({ length: 9 }, (_, i) =>
      interruption(fourSessions[i % fourSessions.length].startedAt, "social", 1 + i),
    );
    expect(enoughInterruptionData(fourSessions, interruptions)).toBe(false);
  });

  it(`5 focus + ${MIN_INTERRUPTIONS_FOR_COACH - 1} interruptions → none`, () => {
    const interruptions = Array.from({ length: MIN_INTERRUPTIONS_FOR_COACH - 1 }, (_, i) =>
      interruption(fiveSessions[i % fiveSessions.length].startedAt, "social", 1 + i),
    );
    expect(enoughInterruptionData(fiveSessions, interruptions)).toBe(false);
  });

  it(`5 focus + ${MIN_INTERRUPTIONS_FOR_COACH} interruptions → allowed`, () => {
    const interruptions = Array.from({ length: MIN_INTERRUPTIONS_FOR_COACH }, (_, i) =>
      interruption(fiveSessions[i % fiveSessions.length].startedAt, "social", 1 + i),
    );
    expect(enoughInterruptionData(fiveSessions, interruptions)).toBe(true);
  });
});
