// Coach stats (spec 003 F2/F3, NF1) — pure module: everything computed from the
// session log + current task list, nothing touches DOM, storage, or network.
// Only these aggregates ever leave the browser (D2).

import { z } from "zod";
import type { CompletedInterval } from "@/lib/timer/machine";
import type { TaskListState } from "@/lib/tasks/model";

/** D3: below this many completed focus sessions, no AI insight is honest. */
export const MIN_SESSIONS_FOR_COACH = 5;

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

export function computeStats(
  log: CompletedInterval[],
  tasks: TaskListState,
  now: Date = new Date(),
): CoachStats {
  const focus = log.filter((e) => e.type === "focus");
  const cutoff = now.getTime() - WINDOW_DAYS * DAY_MS;
  const recent = focus.filter((e) => e.startedAt >= cutoff);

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
  };
}
