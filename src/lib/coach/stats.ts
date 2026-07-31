// Coach stats (spec 003 F2/F3, NF1) — pure module: everything computed from the
// session log + current task list, nothing touches DOM, storage, or network.
// Only these aggregates ever leave the browser (D2).

import { z } from "zod";
import type { CompletedInterval } from "@/lib/timer/machine";
import type { TaskListState } from "@/lib/tasks/model";
import {
  INTERRUPTION_TYPES,
  withinFocus,
  type Interruption,
  type InterruptionType,
} from "@/lib/interruptions/model";

/** D3: below this many completed focus sessions, no AI insight is honest. */
export const MIN_SESSIONS_FOR_COACH = 5;

/** Spec 008 F6: below this many interruptions, no distraction advice is honest. */
export const MIN_INTERRUPTIONS_FOR_COACH = 3;

export interface CoachStats {
  focusSessions7d: number;
  focusMinutes7d: number;
  activeDays7d: number;
  sessionsPerActiveDay: number; // 7d, 0 when no activity
  dayStreak: number;
  bestWindowStart: number | null; // hour 0–21, best 3h bucket over all focus starts
  allTimeFocusSessions: number;
  tasksCreated: number;
  tasksCompleted: number;
  pomodorosTicked: number;
  pomodorosEstimated: number;
  // Spec 008 F5 — distraction aggregates over completed focus sessions.
  interruptions7d: number; // logged inside completed focus sessions, last 7d
  interruptionsPerFocusSession: number; // 7d, 0 when no focus sessions
  topInterruptionType: InterruptionType | null; // 7d, ties → first-seen type
}

/** Wire shape for POST /api/coach — reused by the route for the 400 gate. */
export const coachStatsSchema = z.object({
  focusSessions7d: z.number().int().min(0),
  focusMinutes7d: z.number().min(0),
  activeDays7d: z.number().int().min(0),
  sessionsPerActiveDay: z.number().min(0),
  dayStreak: z.number().int().min(0),
  bestWindowStart: z.number().int().min(0).max(21).nullable(),
  allTimeFocusSessions: z.number().int().min(0),
  tasksCreated: z.number().int().min(0),
  tasksCompleted: z.number().int().min(0),
  pomodorosTicked: z.number().int().min(0),
  pomodorosEstimated: z.number().int().min(0),
  interruptions7d: z.number().int().min(0),
  interruptionsPerFocusSession: z.number().min(0),
  topInterruptionType: z.string().nullable(),
});

const DAY_MS = 86_400_000;
const WINDOW_DAYS = 7;

/** Local day key — sessions attribute to their START day (test #2). */
function startDayKey(epochMs: number): string {
  const d = new Date(epochMs);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

export function enoughData(log: CompletedInterval[]): boolean {
  return log.filter((e) => e.type === "focus").length >= MIN_SESSIONS_FOR_COACH;
}

/** Spec 008 F6: distraction advice needs enough focus sessions AND enough
 * interruptions (orphans excluded — D4). */
export function enoughInterruptionData(log: CompletedInterval[], interruptions: Interruption[]): boolean {
  return enoughData(log) && withinFocus(interruptions, log).length >= MIN_INTERRUPTIONS_FOR_COACH;
}

export function computeStats(
  log: CompletedInterval[],
  tasks: TaskListState,
  interruptions: Interruption[],
  now: Date = new Date(),
): CoachStats {
  const focus = log.filter((e) => e.type === "focus");
  const cutoff = now.getTime() - WINDOW_DAYS * DAY_MS;
  const recent = focus.filter((e) => e.startedAt >= cutoff);

  // Spec 008 F4/D4: only interruptions inside completed focus sessions count.
  // Orphans (reset/abandoned intervals) never reach the coach.
  const joined = withinFocus(interruptions, log);
  const recentInterruptions = joined.filter((i) => i.atMs >= cutoff);
  const interruptionsPerFocusSession =
    recent.length > 0 ? recentInterruptions.length / recent.length : 0;

  const focusMinutes7d = recent.reduce((s, e) => s + e.plannedMin, 0);
  const activeDays7d = new Set(recent.map((e) => startDayKey(e.startedAt))).size;

  // Streak: consecutive days with ≥1 focus going back from today (today may be
  // empty and the streak still counts — yesterday is the latest it can start).
  const focusDays = new Set(focus.map((e) => startDayKey(e.startedAt)));
  let dayStreak = 0;
  for (let back = 0; back < 10_000; back++) {
    const key = startDayKey(now.getTime() - back * DAY_MS);
    if (focusDays.has(key)) dayStreak++;
    else if (back > 0) break; // a gap after today ends the streak
  }

  // D5: best fixed 3-hour bucket (00–02, 03–05, …) over completed focus starts.
  // Ties resolve to the earliest bucket; no focus sessions → null.
  const buckets = new Array(8).fill(0) as number[];
  for (const e of focus) buckets[Math.floor(new Date(e.startedAt).getHours() / 3)]++;
  let bestWindowStart: number | null = null;
  let bestCount = 0;
  for (let b = 0; b < buckets.length; b++) {
    if (buckets[b] > bestCount) {
      bestCount = buckets[b];
      bestWindowStart = b * 3;
    }
  }

  // Spec 008 F5: most common type over the 7d window; ties → the type seen
  // first (earliest atMs). No interruptions → null.
  const counts = new Map<InterruptionType, number>();
  const firstSeen = new Map<InterruptionType, number>();
  for (const i of recentInterruptions) {
    counts.set(i.type, (counts.get(i.type) ?? 0) + 1);
    const seen = firstSeen.get(i.type);
    if (seen === undefined || i.atMs < seen) firstSeen.set(i.type, i.atMs);
  }
  let topInterruptionType: InterruptionType | null = null;
  let topCount = 0;
  let topFirst = Infinity;
  for (const type of INTERRUPTION_TYPES) {
    const c = counts.get(type) ?? 0;
    if (c > topCount || (c === topCount && c > 0 && (firstSeen.get(type) ?? Infinity) < topFirst)) {
      topInterruptionType = type;
      topCount = c;
      topFirst = firstSeen.get(type) ?? Infinity;
    }
  }

  return {
    focusSessions7d: recent.length,
    focusMinutes7d,
    activeDays7d,
    sessionsPerActiveDay: activeDays7d > 0 ? recent.length / activeDays7d : 0,
    dayStreak,
    bestWindowStart,
    allTimeFocusSessions: focus.length,
    tasksCreated: tasks.tasks.length,
    tasksCompleted: tasks.tasks.filter((t) => t.done).length,
    pomodorosTicked: tasks.tasks.reduce((s, t) => s + t.donePomodoros, 0),
    pomodorosEstimated: tasks.tasks.reduce((s, t) => s + t.estPomodoros, 0),
    interruptions7d: recentInterruptions.length,
    interruptionsPerFocusSession,
    topInterruptionType,
  };
}
