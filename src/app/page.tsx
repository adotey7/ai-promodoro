"use client";

import { Suspense, useCallback, useEffect, useMemo } from "react";
import { useSearchParams } from "next/navigation";
import { Pause, Play, RotateCcw } from "lucide-react";
import { PlanDock } from "@/components/PlanDock";
import { Button } from "@/components/ui/button";
import {
  durationFor,
  formatMMSS,
  parseOverrides,
  type CompletedInterval,
  type Phase,
} from "@/lib/timer/machine";
import { usePomodoro } from "@/lib/timer/usePomodoro";
import { useTasks } from "@/lib/tasks/useTasks";

// Purely typographic identity (F5/V6): the phase word changes, chrome never does.
const WORD: Record<Phase, string> = {
  focus: "focus",
  break: "break",
  "long-break": "long break",
};

const RING_R = 150;
const RING_C = 2 * Math.PI * RING_R;

function TimerScreen() {
  const searchParams = useSearchParams();
  const durations = useMemo(() => parseOverrides(searchParams.toString()), [searchParams]);
  const tasks = useTasks();
  // F6: only logged **focus** intervals tick the attached task (breaks don't count).
  const onLogged = useCallback(
    (entry: CompletedInterval) => {
      if (entry.type === "focus") tasks.tickActive();
    },
    [tasks.tickActive],
  );
  const { state, remaining, startNow, pauseNow, resetNow } = usePomodoro(durations, onLogged);

  const time = formatMMSS(remaining);
  const planned = durationFor(state.phase, durations);
  const progress = Math.min(1, Math.max(0, 1 - remaining / planned));
  const inCycle = state.focusCount % 4 === 0 && state.focusCount > 0 ? 4 : state.focusCount % 4;

  // F8
  useEffect(() => {
    document.title = `${time} · ${state.phase} · AI Pomodoro`;
    return () => {
      document.title = "AI Pomodoro";
    };
  }, [time, state.phase]);

  return (
    <main className="relative min-h-screen overflow-hidden bg-black text-neutral-50">
      <div
        className={`relative flex min-h-screen flex-col items-center justify-center gap-8 px-6 transition-opacity duration-500 ${
          state.status === "paused" ? "opacity-50" : ""
        }`}
      >
        <h1 className="font-timer text-sm uppercase tracking-[0.3em] text-neutral-400">
          {WORD[state.phase]}
        </h1>

        {/* F6: the attached task rides along, but the timer never needs it (F8) */}
        <p className="h-4 max-w-xs truncate text-center font-timer text-[11px] uppercase tracking-[0.25em] text-neutral-500">
          {tasks.active ? `${tasks.active.donePomodoros}/${tasks.active.estPomodoros} · ${tasks.active.title}` : ""}
        </p>

        <div>
          <div className="relative grid size-[320px] place-items-center md:size-[400px]">
            <svg viewBox="0 0 340 340" className="absolute inset-0 size-full -rotate-90 text-neutral-800">
              <circle
                cx="170" cy="170" r={RING_R} fill="none"
                stroke="currentColor" strokeWidth="1"
              />
              <circle
                cx="170" cy="170" r={RING_R} fill="none"
                className="text-white transition-[stroke-dashoffset] duration-300 ease-linear"
                stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"
                strokeDasharray={RING_C}
                strokeDashoffset={RING_C * (1 - progress)}
              />
            </svg>

            <div className="flex flex-col items-center gap-4">
              <span
                className="font-timer text-7xl font-medium tabular-nums text-white md:text-8xl"
                aria-live="polite"
              >
                {time}
              </span>
              <div className="flex gap-2" aria-label={`${inCycle} of 4 pomodoros done`}>
                {[0, 1, 2, 3].map((i) => (
                  <span
                    key={i}
                    className={`size-1 rounded-full ${i < inCycle ? "bg-white" : "bg-neutral-700"}`}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>

        <p className="h-4 font-timer text-[11px] uppercase tracking-[0.3em] text-neutral-500">
          {state.status === "paused" ? "paused" : ""}
        </p>

        <div className="flex items-center gap-6">
          {state.status === "idle" && (
            <Button
              variant="outline"
              aria-label={`Start ${state.phase}`}
              onClick={startNow}
              className="size-16 rounded-full border border-neutral-700 bg-transparent text-white hover:border-neutral-400 hover:bg-neutral-900"
            >
              <Play className="size-6 translate-x-0.5" />
            </Button>
          )}
          {state.status === "running" && (
            <>
              <Button
                variant="outline"
                aria-label="Pause"
                onClick={pauseNow}
                className="size-16 rounded-full border border-neutral-700 bg-transparent text-white hover:border-neutral-400 hover:bg-neutral-900"
              >
                <Pause className="size-6" />
              </Button>
              <Button
                variant="ghost"
                aria-label="Reset interval"
                onClick={resetNow}
                className="text-neutral-400 hover:text-white"
              >
                <RotateCcw className="mr-2 size-4" /> reset
              </Button>
            </>
          )}
          {state.status === "paused" && (
            <>
              <Button
                variant="outline"
                aria-label="Resume"
                onClick={startNow}
                className="size-16 rounded-full border border-neutral-700 bg-transparent text-white hover:border-neutral-400 hover:bg-neutral-900"
              >
                <Play className="size-6 translate-x-0.5" />
              </Button>
              <Button
                variant="ghost"
                aria-label="Reset interval"
                onClick={resetNow}
                className="text-neutral-400 hover:text-white"
              >
                <RotateCcw className="mr-2 size-4" /> reset
              </Button>
            </>
          )}
        </div>
      </div>

      <PlanDock
        goal={tasks.list.goal}
        tasksHavingList={tasks.list.tasks}
        activeTaskId={tasks.list.activeTaskId}
        onReplace={tasks.replace}
        onToggle={tasks.toggle}
        onAttach={tasks.attach}
      />
    </main>
  );
}

export default function Page() {
  return (
    <Suspense>
      <TimerScreen />
    </Suspense>
  );
}
