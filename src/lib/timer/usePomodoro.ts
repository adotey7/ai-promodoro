"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { appendLog, loadPrefs, loadState, onPrefsChange, saveState } from "@/lib/storage";
import { swCancelCue, swScheduleCue } from "@/lib/sw";
import { shouldScapePlay, setScapeVolume, startScape, stopScape } from "@/lib/soundscape/engine";
import {
  autoPauseEnabled,
  IDLE_PAUSE_MS,
  setupIdleDetection,
  shouldPauseHidden,
  type IdleEnv,
} from "./away";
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

// Finding 2 — stable snapshots for useSyncExternalStore. The server snapshot is
// the idle default (localStorage is client-only); the client snapshot reads the
// persisted state exactly once and caches it, so no per-render localStorage I/O.
const EMPTY_SUBSCRIBE = () => () => {};
const SERVER_TIMER_STATE = initialState();

export function usePomodoro(
  overrides: Durations = DEFAULT_DURATIONS,
  onEntry?: (entry: CompletedInterval) => void, // spec 002 F6: tasks tick on logged focus
  opts: { longBreakEvery?: number; autoPause?: boolean } = {},
) {
  const { longBreakEvery, autoPause } = opts;
  const [now, setNow] = useState(() => Date.now());
  // The last *displayed* whole second of remaining time. The interval keeps a
  // 250ms completion check, but re-renders only happen when the number the user
  // sees actually flips (1 Hz instead of 4 Hz).
  const lastShownSec = useRef<number | null>(null);
  const hydrated = useRef(false);

  // Finding 2: hydration-safe single read. useSyncExternalStore renders the
  // idle default on the server and the persisted value on the client's very
  // first commit (no idle→restored flash, no hydration mismatch). Local actions
  // then take over via `localState`.
  const restoreCacheRef = useRef<{ state: TimerState; entry: CompletedInterval | null } | null>(null);
  const hydratedState = useSyncExternalStore(
    EMPTY_SUBSCRIBE,
    () => {
      if (restoreCacheRef.current === null) {
        const { state: restored, entry } = restore(loadState(), Date.now(), overrides, longBreakEvery);
        restoreCacheRef.current = { state: restored, entry };
      }
      return restoreCacheRef.current.state;
    },
    () => SERVER_TIMER_STATE,
  );
  const [localState, setLocalState] = useState<TimerState | null>(null);
  const state = localState ?? hydratedState;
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

  // Resolves functional updates against the committed state and promotes the
  // store to local state on the first user action. `stateRef` (a ref) supplies
  // the committed value so the updater never sees a null local override.
  const setState = useCallback((update: TimerState | ((prev: TimerState) => TimerState)) => {
    setLocalState((cur) => {
      const prev = cur ?? stateRef.current;
      return typeof update === "function" ? update(prev) : update;
    });
  }, []);

  // Spec 009 F1/F2 — the away-pause state machine. `hiddenAt` is checked on
  // each 250ms tick (no setTimeout, no extra scheduling) and the pause uses the
  // same `pause` action as the manual button. The machine is untouched (NF1).
  const hiddenAtRef = useRef<number | null>(null);
  const idleHandleRef = useRef<{ stop: () => void } | null>(null);
  // F3: surfaced to the UI so a hidden/idle pause is explainable, never silent.
  const [awayPaused, setAwayPaused] = useState(false);

  // Spec 011 F4 — the soundscape may only sound on visible running focus. The
  // visibility listener feeds this so a tab-hide fades the bed out instantly.
  const [isHidden, setIsHidden] = useState(() => typeof document !== "undefined" && document.hidden);

  // F1: record when the tab goes hidden; clear on return. Initializes from the
  // current state too, so a page that mounts in a backgrounded tab still starts
  // its grace timer.
  useEffect(() => {
    if (typeof document === "undefined") return;
    const onVis = () => {
      const hidden = document.visibilityState === "hidden";
      hiddenAtRef.current = hidden ? Date.now() : null;
      setIsHidden(hidden);
    };
    onVis();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      idleHandleRef.current?.stop();
    };
  }, []);

  // Spec 011 F4/D3 — the ambient bed tracks focus+running+visible. Subscribing
  // to prefs changes (not just reading once) makes the dock toggle switch the
  // sound *live*, even mid-interval; the version bump re-runs this effect.
  const [prefsVersion, setPrefsVersion] = useState(0);
  useEffect(() => onPrefsChange(() => setPrefsVersion((v) => v + 1)), []);

  useEffect(() => {
    // Spec 012 F5 — apply the stored volume live on any prefs change, then
    // re-evaluate the bed (the volume effect and the play/stop effect share
    // this one version-bump trigger). No `hydrated` guard: state is restored
    // during render (useSyncExternalStore), so this must run on the first
    // commit to auto-resume a reloaded running focus.
    const prefs = loadPrefs();
    setScapeVolume(prefs.scapeVolume ?? 1);
    if (shouldScapePlay(state, isHidden)) {
      startScape(prefs.soundscape);
    } else {
      stopScape();
    }
  }, [state, isHidden, prefsVersion]);

  // F7/D5: the interval that completed while the page was closed is logged and
  // ticked once on mount. The state itself is already restored by
  // useSyncExternalStore above; only the side effect lives here.
  useEffect(() => {
    if (hydrated.current) return; // StrictMode replays this effect in dev
    hydrated.current = true;
    const entry = restoreCacheRef.current?.entry ?? null;
    if (entry) {
      appendLog(entry); // interval completed while the page was closed
      onEntryRef.current?.(entry);
    }
  }, []);

  useEffect(() => {
    if (hydrated.current) saveState(state);
  }, [state]);

  // spec 007 F3/D4: keep the SW fallback cue in sync with the running interval.
  // Observation only — the machine is untouched (F5). Schedule when running
  // (covers start *and* a hydrated running interval); cancel otherwise.
  useEffect(() => {
    if (!hydrated.current) return;
    if (state.status === "running" && state.endsAt != null) {
      swScheduleCue(state.phase, state.endsAt);
    } else {
      swCancelCue();
    }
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
      const done = complete(s, t, overrides, longBreakEvery);
      if (done) {
        swCancelCue(done.entry.completedAt); // F4: de-dup before the in-page cue fires
        appendLog(done.entry); // D3: only natural completions are logged
        onEntryRef.current?.(done.entry);
        setState(done.state);
        return; // completed intervals don't also pause
      }

      // Spec 009 F1/F2: grace already elapsed while hidden → honest pause.
      // Monotonic (D4): pause only fires on `running` focus; once paused this
      // predicate is false forever. No auto-resume (D2). Spec 012 F4: the
      // whole feature can be disabled via prefs (autoPause: false).
      if (autoPauseEnabled(autoPause) && shouldPauseHidden(s, t, hiddenAtRef.current)) {
        hiddenAtRef.current = null;
        setState((cur) => pause(cur, t));
        setAwayPaused(true);
      }
    }, TICK_MS);
    return () => clearInterval(id);
  }, [overrides, longBreakEvery, autoPause, setState]);

  const startNow = useCallback(() => {
    // Use one fresh clock sample for both endsAt and the render `now`, so the
    // first running frame shows `remaining = planned` exactly (no stale-now
    // overshoot → no 25:01 flicker on play/resume).
    const t = Date.now();
    setNow(t);
    setAwayPaused(false); // F3: any user resume clears the away hint
    setState((s) => start(s, t, overrides));

    // F4: request Idle Detection from the user start gesture (spec 005 F3
    // pattern). Lazy + one-shot: already wired → leave it alone. Spec 012 F4:
    // never requested when auto-pause is off.
    if (autoPauseEnabled(autoPause) && !idleHandleRef.current) {
      void setupIdleDetection(globalThis as IdleEnv, IDLE_PAUSE_MS, (userState) => {
        // Pause only on *visible* inactivity (F4) — a hidden tab is the F1
        // path, and once paused the status guard keeps this monotonic (D4).
        if (
          autoPauseEnabled(autoPause) &&
          userState === "idle" &&
          (typeof document === "undefined" || document.visibilityState === "visible") &&
          stateRef.current.status === "running" &&
          stateRef.current.phase === "focus"
        ) {
          setState((cur) => pause(cur, Date.now()));
          setAwayPaused(true);
        }
      }).then((handle) => {
        if (handle) idleHandleRef.current = handle;
      });
    }
  }, [overrides, autoPause, setState]);

  // Spec 012 F4 — toggling auto-pause off live must also stop an already-wired
  // Idle Detector (and vice-versa, the start gesture re-requests it).
  useEffect(() => {
    if (!autoPauseEnabled(autoPause)) {
      idleHandleRef.current?.stop();
      idleHandleRef.current = null;
    }
  }, [autoPause]);
  const pauseNow = useCallback(() => setState((s) => pause(s, Date.now())), [setState]);
  const resetNow = useCallback(() => {
    setAwayPaused(false);
    setState(() => reset());
  }, [setState]);
  const skipNow = useCallback(() => setState((s) => skip(s)), [setState]);

  return { state, remaining: remainingMs(state, now, overrides), startNow, pauseNow, resetNow, skipNow, awayPaused };
}
