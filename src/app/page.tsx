"use client";

import { Suspense, useEffect, useMemo } from "react";
import { useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { formatMMSS, parseOverrides, type Phase } from "@/lib/timer/machine";
import { usePomodoro } from "@/lib/timer/usePomodoro";

const LABEL: Record<Phase, string> = {
  focus: "Focus",
  break: "Break",
  "long-break": "Long Break",
};

// F5/V6: interval identity must be readable from across the room.
const THEME: Record<Phase, string> = {
  focus: "bg-rose-950 text-rose-50",
  break: "bg-emerald-950 text-emerald-50",
  "long-break": "bg-sky-950 text-sky-50",
};

function TimerScreen() {
  const searchParams = useSearchParams();
  const durations = useMemo(() => parseOverrides(searchParams.toString()), [searchParams]);
  const { state, remaining, startNow, pauseNow, resetNow } = usePomodoro(durations);

  const time = formatMMSS(remaining);

  // F8
  useEffect(() => {
    document.title = `${time} ${LABEL[state.phase]} · AI Pomodoro`;
    return () => {
      document.title = "AI Pomodoro";
    };
  }, [time, state.phase]);

  return (
    <main
      className={`flex min-h-screen flex-col items-center justify-center gap-10 transition-colors duration-700 ${
        THEME[state.phase]
      } ${state.status === "paused" ? "brightness-75" : ""}`}
    >
      <div className="flex flex-col items-center gap-3">
        <span className="text-sm font-semibold uppercase tracking-[0.4em] opacity-80">
          {LABEL[state.phase]}
          {state.status === "paused" ? " · Paused" : ""}
        </span>
        <span
          className="font-mono text-[9rem] leading-none font-bold tabular-nums"
          aria-live="polite"
        >
          {time}
        </span>
        <span className="text-sm opacity-70">
          Pomodoros this cycle: {state.focusCount} / 4
        </span>
      </div>

      <div className="flex items-center gap-4">
        {state.status === "idle" && (
          <Button size="lg" variant="secondary" onClick={startNow}>
            Start {LABEL[state.phase]}
          </Button>
        )}
        {state.status === "running" && (
          <>
            <Button size="lg" variant="secondary" onClick={pauseNow}>
              Pause
            </Button>
            <Button size="lg" variant="outline" onClick={resetNow}>
              Reset
            </Button>
          </>
        )}
        {state.status === "paused" && (
          <>
            <Button size="lg" variant="secondary" onClick={startNow}>
              Resume
            </Button>
            <Button size="lg" variant="outline" onClick={resetNow}>
              Reset
            </Button>
          </>
        )}
      </div>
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
