// Dashboard stats (spec 013 F3–F7, NF4) — pure module, the windowed visual
// sibling of coach/stats.ts (7d/all-time) and recap/stats.ts (single day).
// Everything computed from the session log + interruption log + task list +
// an injected `now`; nothing touches DOM, storage, or network.

import type { CompletedInterval } from "@/lib/timer/machine";
import type { TaskListState } from "@/lib/tasks/model";
import { dayKey } from "@/lib/recap/stats";
import {
  INTERRUPTION_TYPES,
  withinFocus,
  type Interruption,
  type InterruptionType,
} from "@/lib/interruptions/model";

export type DashboardWindow = 7 | 14 | 30;
export const DASHBOARD_WINDOWS: DashboardWindow[] = [7, 14, 30];

export interface DayBucket {
  /** dayKey() of this calendar day (local time). */
  key: string;
  /** Short weekday label for the chart, e.g. "Mon". */
  label: string;
  /** Sum of planned focus minutes that started this day. */
  focusMinutes: number;
  /** Completed focus intervals that started this day. */
  focusSessions: number;
}

export interface InterruptionCount {
  type: InterruptionType;
  count: number;
}

export interface WeekDelta {
  thisWeekMinutes: number;
  lastWeekMinutes: number;
  /** round((this − last) / last × 100); present only when both weeks have data. */
  deltaPct: number;
}

export interface DashboardStats {
  windowDays: DashboardWindow;
  /** Always `windowDays` entries, oldest → today. Days with no focus are zero buckets. */
  days: DayBucket[];
  focusSessions: number;
  focusMinutes: number;
  activeDays: number;
  sessionsPerActiveDay: number;
  /** Week-over-week (calendar weeks, Mon start); null when last week had no focus. */
  weekDelta: WeekDelta | null;
  /** In-window interruptions inside completed focus sessions, per type, count-desc. */
  interruptions: InterruptionCount[];
  interruptionsPerFocusSession: number;
  /** All-time (mirrors coach/stats.ts semantics). */
  dayStreak: number;
  /** All-time best fixed 3h bucket (hour 0–21), null when no focus. */
  bestWindowStart: number | null;
  tasksCreated: number;
  tasksCompleted: number;
  pomodorosTicked: number;
  pomodorosEstimated: number;
}

const DAY_MS = 86_400_000;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Monday-start calendar week (local time), as epoch ms at 00:00. */
function startOfWeek(epochMs: number): number {
  const d = new Date(epochMs);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}

export function computeDashboard(
  log: CompletedInterval[],
  interruptions: Interruption[],
  tasks: TaskListState,
  now: Date = new Date(),
  windowDays: DashboardWindow = 7,
): DashboardStats {
  const focus = log.filter((e) => e.type === "focus");

  // Window buckets: `windowDays` consecutive local days ending today, each
  // attributed by START day (same convention as recap dayKey / coach streak).
  const days: DayBucket[] = [];
  for (let back = windowDays - 1; back >= 0; back--) {
    const d = new Date(now.getTime() - back * DAY_MS);
    days.push({ key: dayKey(d.getTime()), label: WEEKDAYS[d.getDay()], focusMinutes: 0, focusSessions: 0 });
  }
  const dayIndex = new Map(days.map((d, i) => [d.key, i]));
  for (const e of focus) {
    const i = dayIndex.get(dayKey(e.startedAt));
    if (i !== undefined) {
      days[i].focusMinutes += e.plannedMin;
      days[i].focusSessions += 1;
    }
  }

  const focusSessions = days.reduce((s, d) => s + d.focusSessions, 0);
  const focusMinutes = days.reduce((s, d) => s + d.focusMinutes, 0);
  const activeDays = days.filter((d) => d.focusSessions > 0).length;

  // Week-over-week (F5): calendar weeks starting Monday. Raw per-week sums —
  // a partial current week reads lower and that is the truth (spec 013 D5).
  // Shown only when BOTH weeks have focus data.
  const thisWeekStart = startOfWeek(now.getTime());
  const lastWeekStart = thisWeekStart - 7 * DAY_MS;
  let thisWeekMinutes = 0;
  let lastWeekMinutes = 0;
  for (const e of focus) {
    if (e.startedAt >= thisWeekStart) thisWeekMinutes += e.plannedMin;
    else if (e.startedAt >= lastWeekStart) lastWeekMinutes += e.plannedMin;
  }
  const weekDelta: WeekDelta | null =
    lastWeekMinutes > 0
      ? {
          thisWeekMinutes,
          lastWeekMinutes,
          deltaPct: Math.round(((thisWeekMinutes - lastWeekMinutes) / lastWeekMinutes) * 100),
        }
      : null;

  // Interruptions (F6): only those inside completed focus sessions (spec 008
  // D4 via withinFocus), filtered to the window by log time.
  const joined = withinFocus(interruptions, log);
  const cutoff = now.getTime() - windowDays * DAY_MS;
  const windowInterruptions = joined.filter((i) => i.atMs >= cutoff);
  const counts = new Map<InterruptionType, number>();
  for (const i of windowInterruptions) counts.set(i.type, (counts.get(i.type) ?? 0) + 1);
  const interruptionRows: InterruptionCount[] = INTERRUPTION_TYPES.map((type) => ({
    type,
    count: counts.get(type) ?? 0,
  }))
    .filter((r) => r.count > 0)
    .sort((a, b) => b.count - a.count);

  // All-time streak: consecutive days with ≥1 focus going back from today
  // (today may be empty and the streak still counts) — mirrors coach/stats.ts.
  const focusDays = new Set(focus.map((e) => dayKey(e.startedAt)));
  let dayStreak = 0;
  for (let back = 0; back < 10_000; back++) {
    const key = dayKey(now.getTime() - back * DAY_MS);
    if (focusDays.has(key)) dayStreak++;
    else if (back > 0) break;
  }

  // All-time best 3h bucket over completed focus starts; ties → earliest.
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
    windowDays,
    days,
    focusSessions,
    focusMinutes,
    activeDays,
    sessionsPerActiveDay: activeDays > 0 ? focusSessions / activeDays : 0,
    weekDelta,
    interruptions: interruptionRows,
    interruptionsPerFocusSession: focusSessions > 0 ? windowInterruptions.length / focusSessions : 0,
    dayStreak,
    bestWindowStart,
    tasksCreated: tasks.tasks.length,
    tasksCompleted: tasks.tasks.filter((t) => t.done).length,
    pomodorosTicked: tasks.tasks.reduce((s, t) => s + t.donePomodoros, 0),
    pomodorosEstimated: tasks.tasks.reduce((s, t) => s + t.estPomodoros, 0),
  };
}
