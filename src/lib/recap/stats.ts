// Day stats for the end-of-day recap (spec 010 F2, NF3) — pure module, the
// single-day sibling of coach/stats.ts. Everything is computed from the session
// log + now; nothing touches DOM, storage, or network. Only these aggregates
// ever leave the browser (NF2).

import { z } from "zod";
import type { CompletedInterval } from "@/lib/timer/machine";

export interface DayStats {
  /** Local day key ("YYYY-M-D", same convention as coach/stats.ts). */
  date: string;
  /** Completed focus intervals that started today. */
  completedIntervals: number;
  /** Sum of planned focus minutes today. */
  focusMinutesTotal: number;
  /** Break minutes today, only after a completed focus (honest accounting). */
  breakMinutesTotal: number;
  /** 25m-equivalents — focusMinutesTotal / 25, rounded. */
  completedPomodoros: number;
  /** Longest single focus today, in minutes (0 when none). */
  longestFocus: number;
  /** Best fixed 3-hour bucket over today's focus starts (hour 0–21), null when none. */
  bestWindowStart: number | null;
  /** Task completions *today*. The task model has no completion-event log, so
   *  this is always null for now (spec F2: "from task model events if present,
   *  else omitted"). Honest null over a stale count. */
  tasksCompleted: number | null;
}

/** Wire shape for POST /api/recap — reused by the route for the 400 gate. */
export const dayStatsSchema = z.object({
  date: z.string().min(1),
  completedIntervals: z.number().int().min(0),
  focusMinutesTotal: z.number().min(0),
  breakMinutesTotal: z.number().min(0),
  completedPomodoros: z.number().int().min(0),
  longestFocus: z.number().min(0),
  bestWindowStart: z.number().int().min(0).max(21).nullable(),
  tasksCompleted: z.number().int().min(0).nullable(),
});

const POMODORO_MIN = 25;

/** Local day key — intervals attribute to their START day (mirrors coach). */
export function dayKey(epochMs: number): string {
  const d = new Date(epochMs);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

export function computeDayStats(log: CompletedInterval[], now: Date = new Date()): DayStats {
  const today = dayKey(now.getTime());

  const todayFocus = log.filter((e) => e.type === "focus" && dayKey(e.startedAt) === today);

  // Breaks only count when a focus completed *today* before they started — a
  // stray break at the top of the day (one caused by yesterday's focus) is not
  // today's honest accounting.
  const completedFocusBefore = (ts: number) =>
    todayFocus.some((e) => e.completedAt <= ts);

  const todayBreaks = log.filter(
    (e) => e.type !== "focus" && dayKey(e.startedAt) === today && completedFocusBefore(e.startedAt),
  );

  const focusMinutesTotal = todayFocus.reduce((s, e) => s + e.plannedMin, 0);
  const breakMinutesTotal = todayBreaks.reduce((s, e) => s + e.plannedMin, 0);
  const longestFocus = todayFocus.reduce((m, e) => Math.max(m, e.plannedMin), 0);

  // D5-style: best fixed 3-hour bucket over today's focus starts. Ties resolve
  // to the earliest bucket; no focus today → null.
  const buckets = new Array(8).fill(0) as number[];
  for (const e of todayFocus) buckets[Math.floor(new Date(e.startedAt).getHours() / 3)]++;
  let bestWindowStart: number | null = null;
  let bestCount = 0;
  for (let b = 0; b < buckets.length; b++) {
    if (buckets[b] > bestCount) {
      bestCount = buckets[b];
      bestWindowStart = b * 3;
    }
  }

  return {
    date: today,
    completedIntervals: todayFocus.length,
    focusMinutesTotal,
    breakMinutesTotal,
    completedPomodoros: Math.round(focusMinutesTotal / POMODORO_MIN),
    longestFocus,
    bestWindowStart,
    tasksCompleted: null, // no task-completion events in the model yet
  };
}
