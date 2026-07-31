"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { appendLog, loadState, saveState } from "@/lib/storage";
import {
  complete,
  DEFAULT_DURATIONS,
  initialState,
  pause,
  remainingMs,
  reset,
  restore,
  skip,
  start,
  type CompletedInterval,
  type Durations,
  type TimerState,
} from "./machine";

const TICK_MS = 250;

export function usePomodoro(
  overrides: Durations = DEFAULT_DURATIONS,
  onEntry?: (entry: CompletedInterval) => void, // spec 002 F6: tasks tick on logged focus
) {
  const [state, setState] = useState<TimerState>(initialState);
  const [now, setNow] = useState(() => Date.now());
  // The last *displayed* whole second of remaining time. The interval keeps a
  // 250ms completion check, but re-renders only happen when the number the user
  // sees actually flips (1 Hz instead of 4 Hz).
  const lastShownSec = useRef<number | null>(null);
  const hydrated = useRef(false);
  const onEntryRef = useRef(onEntry);
  // Refs are written in effects (never during render) so the interval always
  // reads the committed state — React StrictMode (dev) double-invokes updaters,
  // which fired log+tick twice.
  useEffect(() => {
    onEntryRef.current = onEntry;
  }, [onEntry]);
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  // F7/D5: restore persisted state after mount (server render always shows `initial`).
  useEffect(() => {
    if (hydrated.current) return; // StrictMode replays this effect in dev
    const { state: restored, entry } = restore(loadState(), Date.now(), overrides);
    if (entry) {
      appendLog(entry); // interval completed while the page was closed
      onEntryRef.current?.(entry);
    }
    hydrated.current = true;
    setState(restored);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (hydrated.current) saveState(state);
  }, [state]);

  // Tick: recompute from the clock (NF1 — never trust a counter), auto-complete at endsAt.
  useEffect(() => {
    const id = setInterval(() => {
      const t = Date.now();
      const s = stateRef.current;
      // Only re-render when the displayed remaining second flips. Aligned to
      // endsAt (not the wall clock) so the countdown never visibly lags.
      const shown = s.status === "running" && s.endsAt != null ? Math.floor(Math.max(0, s.endsAt - t) / 1000) : -1;
      if (shown !== lastShownSec.current) {
        lastShownSec.current = shown;
        setNow(t);
      }
      const done = complete(s, t, overrides);
      if (done) {
        appendLog(done.entry); // D3: only natural completions are logged
        onEntryRef.current?.(done.entry);
        setState(done.state);
      }
    }, TICK_MS);
    return () => clearInterval(id);
  }, [overrides]);

  const startNow = useCallback(() => {
    // Use one fresh clock sample for both endsAt and the render `now`, so the
    // first running frame shows `remaining = planned` exactly (no stale-now
    // overshoot → no 25:01 flicker on play/resume).
    const t = Date.now();
    setNow(t);
    setState((s) => start(s, t, overrides));
  }, [overrides]);
  const pauseNow = useCallback(() => setState((s) => pause(s, Date.now())), []);
  const resetNow = useCallback(() => setState(() => reset()), []);
  const skipNow = useCallback(() => setState((s) => skip(s)), []);

  return { state, remaining: remainingMs(state, now, overrides), startNow, pauseNow, resetNow, skipNow };
}
