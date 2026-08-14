"use client";

// TimerScreen (spec 001) — the quiet, full-bleed timer. Moved out of page.tsx
// so the page can stay a Server Component: durations arrive as props (parsed
// server-side from searchParams) instead of via useSearchParams, and PlanDock
// is code-split so its chat/coach/Turnstile code never ships in the initial
// route bundle.

import { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { AudioLines, ListChecks, Pause, Play, RotateCcw, SkipForward } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/ThemeToggle";
import { SettingsPanel } from "@/components/SettingsPanel";
import {
  durationFor,
  formatMMSS,
  type CompletedInterval,
  type Durations,
  type Phase,
} from "@/lib/timer/machine";
import { effectiveDurations, effectiveLongBreakEvery } from "@/lib/timer/settings";
import { usePomodoro } from "@/lib/timer/usePomodoro";
import { useTasks } from "@/lib/tasks/useTasks";
import { chime, notifyCompletion, requestNotifyPermission, unlockAudio } from "@/lib/cue";
import { InterruptionPicker } from "@/components/InterruptionPicker";
import { loadPrefs, onPrefsChange, savePrefs, type Prefs } from "@/lib/storage";
import { SOUNDSCAPE_IDS, type SoundscapeId } from "@/lib/soundscape/engine";

// PlanDock is heavy (chat thread, coach stats, Turnstile) and starts closed —
// load it as a separate chunk. The loading fallback mirrors the closed pill so
// there's no visible gap while the chunk arrives.
const PlanDock = dynamic(() => import("@/components/PlanDock").then((m) => m.PlanDock), {
  loading: () => (
    <div className="fixed inset-x-0 bottom-5 z-30 flex flex-col items-center gap-3">
      <div className="flex items-center gap-2 rounded-full border border-border bg-background/90 px-4 py-2 font-timer text-[11px] uppercase tracking-[0.25em] text-muted-foreground backdrop-blur">
        <ListChecks className="size-3.5" /> plan
      </div>
    </div>
  ),
});

// Typographic identity + phase accent (F5/V6): the color changes, chrome never does.
const PHASE_UI: Record<Phase, { word: string; text: string; ring: string; dot: string; glow: string }> = {
  focus: { word: "focus", text: "text-accent-focus", ring: "text-accent-focus-bright", dot: "bg-accent-focus-bright", glow: "bg-accent-focus-bright/10" },
  break: { word: "break", text: "text-accent-break", ring: "text-accent-break-bright", dot: "bg-accent-break-bright", glow: "bg-accent-break-bright/10" },
  "long-break": { word: "long break", text: "text-accent-long", ring: "text-accent-long-bright", dot: "bg-accent-long-bright", glow: "bg-accent-long-bright/10" },
};

const RING_R = 150;
const RING_C = 2 * Math.PI * RING_R;

export function TimerScreen({ urlDurations }: { urlDurations: Partial<Durations> }) {
  const tasks = useTasks();
  const { tickActive } = tasks;

  // Spec 012 — settings live in prefs and are merged with URL dev overrides
  // (F6: defaults ⊕ prefs.durations ⊕ url). Subscribing to onPrefsChange makes
  // every panel edit apply instantly: durations re-derive for the next
  // interval (D3), and volume/auto-pause/long-break-every flow to the hook.
  const [prefs, setPrefs] = useState<Prefs>(() => loadPrefs());
  useEffect(() => onPrefsChange(setPrefs), []);

  // Stable across renders unless prefs or the URL actually change — the timer
  // hook's tick interval depends on this identity, so don't recreate it each render.
  const durations = useMemo(() => effectiveDurations(prefs, urlDurations), [prefs, urlDurations]);
  const longBreakEvery = effectiveLongBreakEvery(prefs);
  const scape = prefs.soundscape;

  // Finding 3 — reuse the `prefs` already in scope instead of re-reading
  // localStorage on every save (the old `loadPrefs()` also never saw updates).
  const savePrefsPatch = useCallback((patch: Partial<Prefs>) => {
    savePrefs({ ...prefs, ...patch });
  }, [prefs]);

  function cycleScape() {
    const idx = scape === null ? -1 : SOUNDSCAPE_IDS.indexOf(scape);
    const next: SoundscapeId | null = SOUNDSCAPE_IDS[idx + 1] ?? null; // null → coffee → dusk → study → null
    savePrefsPatch({ soundscape: next });
  }

  // F6: only logged **focus** intervals tick the attached task (breaks don't count).
  const onLogged = useCallback(
    (entry: CompletedInterval) => {
      if (entry.type === "focus") tickActive();
      chime();
      notifyCompletion(entry.type);
    },
    [tickActive],
  );
  const { state, remaining, startNow, pauseNow, resetNow, skipNow, awayPaused } = usePomodoro(
    durations,
    onLogged,
    { longBreakEvery, autoPause: prefs.autoPause },
  );

  // Spec 005 D2: the start/resume click is the user gesture that unlocks the
  // AudioContext and (once per session) asks for notification permission.
  const startWithCues = useCallback(() => {
    unlockAudio();
    requestNotifyPermission();
    startNow();
  }, [startNow]);

  const time = formatMMSS(remaining);
  const planned = durationFor(state.phase, durations);
  const progress = Math.min(1, Math.max(0, 1 - remaining / planned));
  const inCycle = state.focusCount % 4 === 0 && state.focusCount > 0 ? 4 : state.focusCount % 4;
  const p = PHASE_UI[state.phase];

  // F8
  useEffect(() => {
    document.title = `${time} · ${state.phase} · AI Pomodoro`;
    return () => {
      document.title = "AI Pomodoro";
    };
  }, [time, state.phase]);

  return (
    <main className="relative min-h-screen overflow-hidden bg-background text-foreground">
      {/* App-level utilities (theme, soundscape) live outside the dock so they're
          reachable even with it closed — and the dock header stays navigation-only. */}
      <div className="fixed right-5 top-5 z-30 flex items-center gap-3">
        <ThemeToggle />
        <button
          aria-label={scape === null ? "Enable ambient soundscape" : `Ambient soundscape: ${scape}`}
          onClick={cycleScape}
          className={`transition-colors ${scape === null ? "text-muted-foreground hover:text-foreground" : "text-foreground"}`}
        >
          <AudioLines className="size-3.5" />
        </button>
        {/* Spec 012 F1 — settings entry stays in the cluster (dock is nav-only). */}
        <SettingsPanel prefs={prefs} onSave={savePrefsPatch} />
      </div>

      <div
        className={`relative flex min-h-screen flex-col items-center justify-center gap-8 px-6 transition-opacity duration-500 ${
          state.status === "paused" ? "opacity-50" : ""
        }`}
      >
        <h1 className={`font-timer text-sm uppercase tracking-[0.3em] transition-colors duration-700 ${p.text}`}>
          {p.word}
        </h1>

        {/* F6: the attached task rides along, but the timer never needs it (F8) */}
        <p className={`h-4 max-w-xs truncate text-center font-timer text-[11px] uppercase tracking-[0.25em] transition-colors duration-700 ${
          tasks.active ? p.text : "text-muted-foreground"
        }`}>
          {tasks.active
            ? `${tasks.active.donePomodoros}/${tasks.active.estPomodoros} · ${tasks.active.title}`
            : tasks.list.tasks.length > 0
              ? "no task attached — pick one from plan"
              : ""}
        </p>

        <div>
          <div className="relative grid size-[320px] place-items-center md:size-[400px]">
            <div
              className={`absolute -inset-10 rounded-full blur-3xl transition-colors duration-1000 ${p.glow}`}
              aria-hidden="true"
            />
            <svg viewBox="0 0 340 340" className="absolute inset-0 size-full -rotate-90 text-foreground/10">
              <circle
                cx="170" cy="170" r={RING_R} fill="none"
                stroke="currentColor" strokeWidth="1"
              />
              <circle
                cx="170" cy="170" r={RING_R} fill="none"
                className={`${p.ring} transition-[stroke-dashoffset,color] duration-300 ease-linear`}
                stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"
                strokeDasharray={RING_C}
                strokeDashoffset={RING_C * (1 - progress)}
              />
            </svg>

            <div className="flex flex-col items-center gap-4">
              <span
                className="font-timer text-7xl font-medium tabular-nums text-foreground md:text-8xl"
                aria-live="polite"
              >
                {time}
              </span>
              <div className="flex gap-2" aria-label={`${inCycle} of 4 pomodoros done`}>
                {[0, 1, 2, 3].map((i) => (
                  <span
                    key={i}
                    className={`size-1 rounded-full transition-colors duration-700 ${i < inCycle ? p.dot : "bg-foreground/15"}`}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>

        <p className="h-4 font-timer text-[11px] uppercase tracking-[0.3em] text-muted-foreground">
          {state.status === "paused"
            ? awayPaused
              ? "paused while you were away"
              : "paused"
            : ""}
        </p>

        <div className="flex items-center gap-6">
          {state.status === "idle" ? (
            <Button
              variant="outline"
              aria-label={`Start ${state.phase}`}
              onClick={startWithCues}
              className="size-16 rounded-full border border-border bg-transparent text-foreground hover:border-muted-foreground hover:bg-muted"
            >
              <Play className="size-6 translate-x-0.5" />
            </Button>
          ) : (
            <Button
              variant="outline"
              aria-label={state.status === "running" ? "Pause" : "Resume"}
              onClick={state.status === "running" ? pauseNow : startWithCues}
              className="size-16 rounded-full border border-border bg-transparent text-foreground hover:border-muted-foreground hover:bg-muted"
            >
              {state.status === "running" ? <Pause className="size-6" /> : <Play className="size-6 translate-x-0.5" />}
            </Button>
          )}
          {/* reset + skip are always reachable once a session has started, so a
              queued/running break can be abandoned or skipped without exhausting it */}
          {(state.status !== "idle" || state.phase !== "focus" || state.focusCount > 0) && (
            <>
              {state.phase !== "focus" && (
                <Button
                  variant="ghost"
                  aria-label="Skip to next phase"
                  onClick={skipNow}
                  className="text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <SkipForward className="mr-2 size-4" /> skip
                </Button>
              )}
              <Button
                variant="ghost"
                aria-label="Reset interval"
                onClick={resetNow}
                className="text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <RotateCcw className="mr-2 size-4" /> reset
              </Button>
            </>
          )}

          {/* Spec 008 F1: quiet ghost control, only while a focus interval runs.
              NF4: no count, no badge — one icon, tap to log, picker closes. */}
          {state.phase === "focus" && state.intervalStartedAt !== null && (
            <InterruptionPicker focusStartedAt={state.intervalStartedAt} />
          )}
        </div>
      </div>

      <PlanDock
        goal={tasks.list.goal}
        tasksHavingList={tasks.list.tasks}
        activeTaskId={tasks.list.activeTaskId}
        focusMinutes={Math.max(1, Math.round(durations.focusMs / 60_000))}
        onReplace={tasks.replace}
        onToggle={tasks.toggle}
        onAttach={tasks.attach}
      />
    </main>
  );
}
