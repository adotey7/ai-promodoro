"use client";

// BreakdownPanel (spec 002) — the conversational AI flow, styled to inherit the
// timer's "quiet instrument" theme (accent/border tones passed from page.tsx).
//
// Stages: goal → interview (questions or straight-to-tasks) → tasks.
// Error surfaces are inline cards with Retry — NF2: the timer is never affected.

import { useState } from "react";
import { Loader2, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { parseBreakdown, ParserError } from "@/lib/ai/parser";
import type { Task } from "@/lib/tasks/model";

type Stage = "goal" | "questions" | "tasks";

interface PanelTheme {
  accent: string;
  soft: string;
  ink: string;
}

interface Props {
  theme: PanelTheme;
  goal: string;
  tasksHavingList: Task[];
  activeTaskId: string | null;
  onReplace: (goal: string, tasks: Task[]) => void;
  onToggle: (id: string) => void;
  onAttach: (id: string | null) => void;
}

interface Exchange {
  goal: string;
  questions: string[];
}

export function BreakdownPanel({
  theme: t,
  goal,
  tasksHavingList,
  activeTaskId,
  onReplace,
  onToggle,
  onAttach,
}: Props) {
  const [open, setOpen] = useState(false);
  const [stage, setStage] = useState<Stage>(tasksHavingList.length > 0 ? "tasks" : "goal");
  const [draft, setDraft] = useState("");
  const [answers, setAnswers] = useState("");
  const [exchange, setExchange] = useState<Exchange | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function callBreakdown(targetGoal: string, mode: "interview" | "final", answerText?: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/breakdown", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ goal: targetGoal, mode, answers: answerText }),
      });
      const body: unknown = await res.json();
      if (!res.ok) {
        setError(
          typeof body === "object" && body !== null && "error" in body
            ? String((body as { error: unknown }).error)
            : "ai_unavailable",
        );
        return;
      }
      const parsed = parseBreakdown(body); // client-side gate too (NF3)
      if (parsed.kind === "questions") {
        setExchange({ goal: targetGoal, questions: parsed.questions });
        setAnswers("");
        setStage("questions");
      } else {
        onReplace(targetGoal, parsed.tasks);
        setExchange(null);
        setStage("tasks");
      }
    } catch (err) {
      setError(err instanceof ParserError ? "ai_off_contract" : "ai_unavailable");
    } finally {
      setBusy(false);
    }
  }

  function startOver() {
    setExchange(null);
    setAnswers("");
    setDraft("");
    setError(null);
    setStage("goal");
  }

  const panel = open ? (
    <aside className="fixed inset-y-0 right-0 z-30 flex w-full max-w-md flex-col border-l border-white/10 bg-black/40 backdrop-blur-xl md:w-96">
      <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
        <span className={`font-display text-xl italic ${t.accent}`}>plan the work.</span>
        <Button variant="ghost" size="icon" aria-label="Close panel" onClick={() => setOpen(false)}>
          <X className="size-4" />
        </Button>
      </div>

      <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-5">
        {error && (
          <div className="rounded-lg border border-red-300/40 bg-red-500/10 p-4" role="alert">
            <p className="text-sm">{errorMessage(error)}</p>
            <Button
              variant="ghost"
              className={`mt-2 ${t.accent}`}
              onClick={() => {
                if (stage === "questions" && exchange) void callBreakdown(exchange.goal, "final", answers || "(skipped)");
                else if (draft.trim()) void callBreakdown(draft.trim(), "interview");
                else startOver();
              }}
            >
              retry
            </Button>
          </div>
        )}

        {busy && (
          <div className="flex items-center gap-2 text-sm opacity-70">
            <Loader2 className="size-4 animate-spin" /> thinking…
          </div>
        )}

        {stage === "goal" && (
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (draft.trim() && !busy) void callBreakdown(draft.trim(), "interview");
            }}
          >
            <label className="font-timer text-xs uppercase tracking-[0.25em] opacity-60">
              what are you working toward?
            </label>
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="e.g. write my thesis chapter"
              rows={3}
              maxLength={500}
              className="resize-none rounded-lg border border-white/15 bg-transparent p-3 text-sm outline-none focus:border-current"
            />
            <Button type="submit" variant="outline" disabled={busy || !draft.trim()} className={`${t.soft} ${t.ink}`}>
              <Sparkles className="mr-2 size-4" /> break it down
            </Button>
          </form>
        )}

        {stage === "questions" && exchange && (
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (!busy) void callBreakdown(exchange.goal, "final", answers.trim() || "(skipped)");
            }}
          >
            <p className="text-sm opacity-80">
              <span className="opacity-50">goal:</span> {exchange.goal}
            </p>
            <ol className="flex list-decimal flex-col gap-1 pl-5 text-sm">
              {exchange.questions.map((q) => (
                <li key={q}>{q}</li>
              ))}
            </ol>
            <textarea
              value={answers}
              onChange={(e) => setAnswers(e.target.value)}
              placeholder="one line per answer is fine — or skip them"
              rows={4}
              maxLength={1000}
              className="resize-none rounded-lg border border-white/15 bg-transparent p-3 text-sm outline-none focus:border-current"
            />
            <div className="flex gap-2">
              <Button type="submit" variant="outline" disabled={busy} className={`${t.soft} ${t.ink}`}>
                answer &amp; break down
              </Button>
              {/* D2: skipping must always be one click away */}
              <Button
                type="button"
                variant="ghost"
                disabled={busy}
                onClick={() => void callBreakdown(exchange.goal, "final", "(skipped)")}
              >
                skip questions
              </Button>
            </div>
          </form>
        )}

        {stage === "tasks" && (
          <div className="flex flex-col gap-2">
            <p className="font-timer text-xs uppercase tracking-[0.25em] opacity-60">{goal}</p>
            <ul className="flex flex-col gap-2">
              {tasksHavingList.map((task) => {
                const isActive = task.id === activeTaskId;
                return (
                  <li
                    key={task.id}
                    className={`flex items-center gap-3 rounded-lg border p-3 transition-colors ${
                      isActive ? `border-current ${t.accent}` : "border-white/10"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={task.done}
                      onChange={() => onToggle(task.id)}
                      aria-label={`Mark ${task.title} done`}
                      className="size-4 shrink-0 accent-current"
                    />
                    <span className={`flex-1 text-sm ${task.done ? "line-through opacity-50" : ""}`}>
                      {task.title}
                    </span>
                    <span className="font-timer text-xs tabular-nums opacity-60">
                      {task.donePomodoros}/{task.estPomodoros}
                    </span>
                    <Button
                      variant="ghost"
                      size="sm"
                      className={isActive ? t.accent : ""}
                      onClick={() => onAttach(isActive ? null : task.id)}
                    >
                      {isActive ? "attached" : "focus"}
                    </Button>
                  </li>
                );
              })}
            </ul>
            <Button variant="ghost" className="mt-2 self-start opacity-70" onClick={startOver}>
              new goal
            </Button>
          </div>
        )}
      </div>
    </aside>
  ) : null;

  return (
    <>
      <Button
        variant="outline"
        onClick={() => setOpen(true)}
        className={`absolute right-6 top-6 z-20 border bg-transparent ${t.soft} ${t.ink}`}
      >
        <Sparkles className="mr-2 size-4" /> plan
      </Button>
      {panel}
    </>
  );
}

function errorMessage(code: string): string {
  switch (code) {
    case "ai_not_configured":
      return "DeepSeek key isn't configured — add DEEPSEEK_API_KEY to .env.local.";
    case "ai_timeout":
      return "DeepSeek took too long. Try again?";
    case "ai_off_contract":
      return "The AI replied off-script. Retrying usually fixes it.";
    default:
      return "Something broke on the way to DeepSeek. The timer is unaffected.";
  }
}
