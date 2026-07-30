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
  const hydrated = useRef(false);
  const onEntryRef = useRef(onEntry);
  onEntryRef.current = onEntry;
  // Side effects read the committed state, never a setState updater — React
  // StrictMode (dev) double-invokes updaters, which fired log+tick twice.
  const stateRef = useRef(state);
  stateRef.current = state;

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
      setNow(t);
      const done = complete(stateRef.current, t, overrides);
      if (done) {
        appendLog(done.entry); // D3: only natural completions are logged
        onEntryRef.current?.(done.entry);
        setState(done.state);
      }
    }, TICK_MS);
    return () => clearInterval(id);
  }, [overrides]);

  const startNow = useCallback(
    () => setState((s) => start(s, Date.now(), overrides)),
    [overrides],
  );
  const pauseNow = useCallback(() => setState((s) => pause(s, Date.now())), []);
  const resetNow = useCallback(() => setState((s) => reset(s)), []);

  return { state, remaining: remainingMs(state, now, overrides), startNow, pauseNow, resetNow };
}
