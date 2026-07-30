"use client";

import { Suspense, useCallback, useEffect, useMemo } from "react";
import { useSearchParams } from "next/navigation";
import { Pause, Play, RotateCcw } from "lucide-react";
import { BreakdownPanel } from "@/components/BreakdownPanel";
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

// F5/V6: interval identity readable from across the room —
// near-black phase tints + one accent color, no other chrome.
const THEME: Record<
  Phase,
  { bg: string; ink: string; accent: string; ring: string; soft: string; glow: string }
> = {
  focus: {
    bg: "bg-rose-950",
    ink: "text-rose-50",
    accent: "text-rose-300",
    ring: "text-rose-400",
    soft: "border-rose-300/60 hover:bg-rose-300/10",
    glow: "bg-rose-500/15",
  },
  break: {
    bg: "bg-emerald-950",
    ink: "text-emerald-50",
    accent: "text-emerald-300",
    ring: "text-emerald-400",
    soft: "border-emerald-300/60 hover:bg-emerald-300/10",
    glow: "bg-emerald-500/15",
  },
  "long-break": {
    bg: "bg-sky-950",
    ink: "text-sky-50",
    accent: "text-sky-300",
    ring: "text-sky-400",
    soft: "border-sky-300/60 hover:bg-sky-300/10",
    glow: "bg-sky-500/15",
  },
};

const WORD: Record<Phase, string> = {
  focus: "focus.",
  break: "breathe.",
  "long-break": "step away.",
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

  const t = THEME[state.phase];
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
    <main
      className={`relative min-h-screen overflow-hidden transition-colors duration-1000 ${t.bg} ${t.ink}`}
    >
      {/* film grain */}
      <div className="grain pointer-events-none absolute inset-0 opacity-[0.05]" aria-hidden />
      {/* phase glow */}
      <div
        aria-hidden
        className={`pointer-events-none absolute left-1/2 top-1/2 size-[70vmin] -translate-x-1/2 -translate-y-1/2 rounded-full blur-[120px] transition-colors duration-1000 ${t.glow}`}
      />

      <div
        className={`relative flex min-h-screen flex-col items-center justify-center gap-8 px-6 transition-opacity duration-500 ${
          state.status === "paused" ? "opacity-50" : ""
        }`}
      >
        <h1 className={`font-display text-4xl italic md:text-5xl ${t.accent}`}>
          {WORD[state.phase]}
        </h1>

        {/* F6: the attached task rides along, but the timer never needs it (F8) */}
        <p className="h-5 max-w-xs truncate text-center font-timer text-xs uppercase tracking-[0.25em] opacity-60">
          {tasks.active ? `${tasks.active.donePomodoros}/${tasks.active.estPomodoros} · ${tasks.active.title}` : ""}
        </p>

        <div className={state.status === "running" ? "animate-breathe" : ""}>
          <div className="relative grid size-[320px] place-items-center md:size-[400px]">
            <svg viewBox="0 0 340 340" className="absolute inset-0 size-full -rotate-90">
              <circle
                cx="170" cy="170" r={RING_R} fill="none"
                stroke="currentColor" strokeOpacity="0.15" strokeWidth="1.5"
              />
              <circle
                cx="170" cy="170" r={RING_R} fill="none"
                className={`${t.ring} transition-[stroke-dashoffset] duration-300 ease-linear`}
                stroke="currentColor" strokeWidth="3" strokeLinecap="round"
                strokeDasharray={RING_C}
                strokeDashoffset={RING_C * (1 - progress)}
              />
            </svg>

            <div className="flex flex-col items-center gap-4">
              <span
                className="font-timer text-7xl font-medium tabular-nums md:text-8xl"
                aria-live="polite"
              >
                {time}
              </span>
              <div className="flex gap-2" aria-label={`${inCycle} of 4 pomodoros done`}>
                {[0, 1, 2, 3].map((i) => (
                  <span
                    key={i}
                    className={`size-1.5 rounded-full bg-current ${i < inCycle ? "" : "opacity-25"}`}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>

        <p className="h-5 font-timer text-xs uppercase tracking-[0.3em] opacity-60">
          {state.status === "paused" ? "paused" : ""}
        </p>

        <div className="flex items-center gap-6">
          {state.status === "idle" && (
            <Button
              variant="outline"
              aria-label={`Start ${state.phase}`}
              onClick={startNow}
              className={`size-20 rounded-full border-2 bg-transparent ${t.soft} ${t.ink}`}
            >
              <Play className="size-7 translate-x-0.5" />
            </Button>
          )}
          {state.status === "running" && (
            <>
              <Button
                variant="outline"
                aria-label="Pause"
                onClick={pauseNow}
                className={`size-20 rounded-full border-2 bg-transparent ${t.soft} ${t.ink}`}
              >
                <Pause className="size-7" />
              </Button>
              <Button variant="ghost" aria-label="Reset interval" onClick={resetNow}>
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
                className={`size-20 rounded-full border-2 bg-transparent ${t.soft} ${t.ink}`}
              >
                <Play className="size-7 translate-x-0.5" />
              </Button>
              <Button variant="ghost" aria-label="Reset interval" onClick={resetNow}>
                <RotateCcw className="mr-2 size-4" /> reset
              </Button>
            </>
          )}
        </div>
      </div>

      <BreakdownPanel
        theme={{ accent: t.accent, soft: t.soft, ink: t.ink }}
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
