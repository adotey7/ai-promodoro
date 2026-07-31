// Pure Pomodoro state machine — spec 001 (F1–F7, NF1/NF3).
// No DOM, no timers: everything derives from explicit `now` arguments
// so it is unit-testable and correct under background tabs / CPU sleep.

export type Phase = "focus" | "break" | "long-break";
export type Status = "idle" | "running" | "paused";

export interface Durations {
  focusMs: number;
  breakMs: number;
  longBreakMs: number;
}

export const DEFAULT_DURATIONS: Durations = {
  focusMs: 25 * 60_000,
  breakMs: 5 * 60_000,
  longBreakMs: 15 * 60_000,
};

export const LONG_BREAK_EVERY = 4; // spec 001, D1

export interface TimerState {
  phase: Phase; // current (or queued, when idle) interval
  status: Status;
  endsAt: number | null; // epoch ms while running; null otherwise
  remainingMsWhenPaused: number | null;
  intervalStartedAt: number | null;
  focusCount: number; // completed focus intervals in the current cycle-of-4
}

export function initialState(): TimerState {
  return {
    phase: "focus",
    status: "idle",
    endsAt: null,
    remainingMsWhenPaused: null,
    intervalStartedAt: null,
    focusCount: 0,
  };
}

export function durationFor(phase: Phase, d: Durations): number {
  return phase === "focus" ? d.focusMs : phase === "break" ? d.breakMs : d.longBreakMs;
}

/** Phase queued after `phase` completes. For focus, pass the post-increment count.
 *  Spec 012 F3 — the cycle length is configurable, defaulting to the classic 4. */
export function phaseAfter(completed: Phase, focusCount: number, longBreakEvery: number = LONG_BREAK_EVERY): Phase {
  if (completed !== "focus") return "focus";
  return focusCount % longBreakEvery === 0 ? "long-break" : "break";
}

export function start(s: TimerState, now: number, d: Durations): TimerState {
  if (s.status === "running") return s;
  const resuming = s.status === "paused" && s.remainingMsWhenPaused != null;
  const remaining = resuming ? s.remainingMsWhenPaused! : durationFor(s.phase, d);
  return {
    ...s,
    status: "running",
    endsAt: now + remaining,
    remainingMsWhenPaused: null,
    intervalStartedAt: resuming && s.intervalStartedAt != null ? s.intervalStartedAt : now,
  };
}

export function pause(s: TimerState, now: number): TimerState {
  if (s.status !== "running" || s.endsAt == null) return s;
  return {
    ...s,
    status: "paused",
    remainingMsWhenPaused: Math.max(0, s.endsAt - now),
    endsAt: null,
  };
}

/** Restart the whole session (D3: nothing is logged): fresh, idle focus, cycle count zeroed. */
export function reset(): TimerState {
  return initialState();
}

/**
 * Skip past the current interval without logging it (D3) and queue the next
 * phase: break/long-break → focus, focus → short break. Cycle count intact.
 */
export function skip(s: TimerState): TimerState {
  return {
    phase: s.phase === "focus" ? "break" : "focus",
    status: "idle",
    endsAt: null,
    remainingMsWhenPaused: null,
    intervalStartedAt: null,
    focusCount: s.focusCount,
  };
}

export interface CompletedInterval {
  type: Phase;
  startedAt: number;
  plannedMin: number;
  completedAt: number;
}

/** Returns null unless the running interval has naturally reached its end. */
export function complete(
  s: TimerState,
  now: number,
  d: Durations,
  longBreakEvery: number = LONG_BREAK_EVERY,
): { state: TimerState; entry: CompletedInterval } | null {
  if (s.status !== "running" || s.endsAt == null || now < s.endsAt) return null;
  const focusCount = s.phase === "focus" ? s.focusCount + 1 : s.focusCount;
  const entry: CompletedInterval = {
    type: s.phase,
    startedAt: s.intervalStartedAt ?? s.endsAt - durationFor(s.phase, d),
    plannedMin: Math.round(durationFor(s.phase, d) / 60_000),
    completedAt: s.endsAt,
  };
  return {
    state: {
      phase: phaseAfter(s.phase, focusCount, longBreakEvery),
      status: "idle",
      endsAt: null,
      remainingMsWhenPaused: null,
      intervalStartedAt: null,
      focusCount,
    },
    entry,
  };
}

export function remainingMs(s: TimerState, now: number, d: Durations): number {
  if (s.status === "running" && s.endsAt != null) return Math.max(0, s.endsAt - now);
  if (s.status === "paused") return Math.max(0, s.remainingMsWhenPaused ?? 0);
  return durationFor(s.phase, d);
}

/** D4: dev/test duration overrides, e.g. `?focus=30s&break=10s&long=20s` (bare number = seconds). */
export function parseOverrides(search: string): Durations {
  return { ...DEFAULT_DURATIONS, ...parseUrlDurations(search) };
}

/**
 * Spec 012 F6 — parse only the params *actually present* into a `Partial<Durations>`
 * (same grammar as parseOverrides), so a bare `?focus=30s` never stomps the
 * break/long values the user set in settings. page.tsx feeds this to TimerScreen.
 */
export function parseUrlDurations(search: string): Partial<Durations> {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const parse = (raw: string | null): number | null => {
    if (!raw) return null;
    const m = /^(\d+)(s|m)?$/.exec(raw.trim());
    if (!m) return null;
    const n = Number(m[1]);
    return m[2] === "m" ? n * 60_000 : n * 1_000;
  };
  const out: Partial<Durations> = {};
  const focus = parse(params.get("focus"));
  if (focus !== null) out.focusMs = focus;
  const brk = parse(params.get("break"));
  if (brk !== null) out.breakMs = brk;
  const long = parse(params.get("long"));
  if (long !== null) out.longBreakMs = long;
  return out;
}

export function formatMMSS(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1_000));
  const mm = String(Math.floor(total / 60)).padStart(2, "0");
  const ss = String(total % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

/** D5/F7: rebuild state from persisted JSON; auto-completes an interval that ended while away. */
export function restore(
  raw: unknown,
  now: number,
  d: Durations,
  longBreakEvery: number = LONG_BREAK_EVERY,
): { state: TimerState; entry: CompletedInterval | null } {
  const s = raw as Partial<TimerState> | null;
  const valid =
    s != null &&
    (s.phase === "focus" || s.phase === "break" || s.phase === "long-break") &&
    (s.status === "idle" || s.status === "running" || s.status === "paused") &&
    typeof s.focusCount === "number";
  if (!valid) return { state: initialState(), entry: null };
  const state: TimerState = {
    phase: s.phase!,
    status: s.status!,
    endsAt: typeof s.endsAt === "number" ? s.endsAt : null,
    remainingMsWhenPaused:
      typeof s.remainingMsWhenPaused === "number" ? s.remainingMsWhenPaused : null,
    intervalStartedAt: typeof s.intervalStartedAt === "number" ? s.intervalStartedAt : null,
    focusCount: Math.max(0, Math.floor(s.focusCount!)),
  };
  if (state.status === "running") {
    const done = complete(state, now, d, longBreakEvery);
    if (done) return done; // interval ended while the page was closed
  }
  return { state, entry: null };
}
