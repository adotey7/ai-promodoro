"use client";

// PlanDock (spec 002) — a floating dock, not a panel. A hairline pill resting at
// the bottom of the screen; it pops a compact menu open above itself. Aesthetic:
// neutral Vercel-style minimalism — 1px neutral borders, bare inputs, text buttons,
// no tints borrowed from the timer theme (the timer keeps its own identity).

import { useEffect, useState } from "react";
import { Compass, ListChecks, Loader2, Play, X } from "lucide-react";
import { parseBreakdown, parseInsights, ParserError, type Insight } from "@/lib/ai/parser";
import { computeStats, MIN_SESSIONS_FOR_COACH, type CoachStats } from "@/lib/coach/stats";
import { loadCoachCache, loadLog, saveCoachCache, type CoachCache } from "@/lib/storage";
import type { Task } from "@/lib/tasks/model";

type Stage = "goal" | "questions" | "tasks";

interface Props {
  goal: string;
  tasksHavingList: Task[];
  activeTaskId: string | null;
  focusMinutes: number;
  onReplace: (goal: string, tasks: Task[]) => void;
  onToggle: (id: string) => void;
  onAttach: (id: string | null) => void;
}

interface Exchange {
  goal: string;
  questions: string[];
}

const input =
  "w-full border-b border-neutral-800 bg-transparent py-2 text-sm outline-none placeholder:text-neutral-600 focus:border-neutral-500 transition-colors";
const primaryBtn =
  "rounded-md bg-white px-3 py-1.5 text-xs font-medium text-black transition-colors hover:bg-neutral-200 disabled:opacity-40";
const ghostBtn = "text-xs text-neutral-400 transition-colors hover:text-white disabled:opacity-40";

export function PlanDock({ goal, tasksHavingList, activeTaskId, focusMinutes, onReplace, onToggle, onAttach }: Props) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<"plan" | "coach">("plan");
  const [stage, setStage] = useState<Stage>(tasksHavingList.length > 0 ? "tasks" : "goal");
  const [draft, setDraft] = useState("");
  const [answers, setAnswers] = useState("");
  const [exchange, setExchange] = useState<Exchange | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Coach (spec 003): stats recomputed whenever the coach view is opened;
  // insights come from cache first and only refresh on an explicit click (D4).
  const [stats, setStats] = useState<CoachStats | null>(null);
  const [cache, setCache] = useState<CoachCache | null>(null);

  useEffect(() => {
    const c = loadCoachCache();
    if (c) setCache(c);
  }, []);

  useEffect(() => {
    if (view === "coach" && open) {
      setStats(computeStats(loadLog(), { goal, tasks: tasksHavingList, activeTaskId }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- snapshot on view/open transitions is deliberate
  }, [view, open]);

  async function refreshCoach(current: CoachStats) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/coach", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stats: current }),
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
      const insights: Insight[] = parseInsights(body); // client-side gate too
      const next = { generatedAt: Date.now(), insights };
      setCache(next); // F6: failures above never touch the cache
      saveCoachCache(next);
    } catch (err) {
      setError(err instanceof ParserError ? "ai_off_contract" : "ai_unavailable");
    } finally {
      setBusy(false);
    }
  }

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

  function retry() {
    if (view === "coach" && stats) void refreshCoach(stats);
    else if (stage === "questions" && exchange) void callBreakdown(exchange.goal, "final", answers || "(skipped)");
    else if (draft.trim()) void callBreakdown(draft.trim(), "interview");
    else setError(null);
  }

  function startOver() {
    setExchange(null);
    setAnswers("");
    setDraft("");
    setError(null);
    setStage("goal");
    onReplace("", []);
  }

  return (
    <div className="fixed inset-x-0 bottom-5 z-30 flex flex-col items-center gap-3">
      {open && (
        <div className="w-[min(24rem,calc(100vw-2rem))] overflow-hidden rounded-lg border border-neutral-800 bg-black shadow-[0_16px_48px_rgba(0,0,0,0.8)]">
          <div className="flex items-center justify-between border-b border-neutral-800 px-4 py-2.5">
            <div className="flex items-center gap-4">
              <button
                onClick={() => setView("plan")}
                className={`flex items-center gap-2 font-timer text-[11px] uppercase tracking-[0.25em] transition-colors ${view === "plan" ? "text-white" : "text-neutral-500 hover:text-neutral-300"}`}
              >
                <ListChecks className="size-3" /> plan
              </button>
              <button
                onClick={() => setView("coach")}
                className={`flex items-center gap-2 font-timer text-[11px] uppercase tracking-[0.25em] transition-colors ${view === "coach" ? "text-white" : "text-neutral-500 hover:text-neutral-300"}`}
              >
                <Compass className="size-3" /> coach
              </button>
            </div>
            <button
              aria-label="Close plan"
              onClick={() => setOpen(false)}
              className="text-neutral-500 transition-colors hover:text-white"
            >
              <X className="size-3.5" />
            </button>
          </div>

          {error && (
            <div className="flex items-center justify-between gap-3 border-b border-red-900/60 bg-red-950/40 px-4 py-2">
              <p className="font-timer text-xs text-red-400">{errorMessage(error)}</p>
              <button onClick={retry} className="text-xs text-red-300 underline underline-offset-2 hover:text-white">
                retry
              </button>
            </div>
          )}

          {busy && (
            <div className="flex items-center gap-2 px-4 py-2.5 font-timer text-xs text-neutral-500">
              <Loader2 className="size-3.5 animate-spin" /> thinking
            </div>
          )}

          {view === "plan" && stage === "goal" && (
            <form
              className="px-4 pb-3 pt-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (draft.trim() && !busy) void callBreakdown(draft.trim(), "interview");
              }}
            >
              <input
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="What are you working toward?"
                maxLength={500}
                autoFocus
                className={input}
              />
              <div className="mt-3 flex items-center justify-between">
                <button type="submit" disabled={busy || !draft.trim()} className={primaryBtn}>
                  break it down
                </button>
                <span className="font-timer text-[10px] text-neutral-600">⏎</span>
              </div>
            </form>
          )}

          {view === "plan" && stage === "questions" && exchange && (
            <form
              className="flex flex-col px-4 pb-3 pt-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (!busy) void callBreakdown(exchange.goal, "final", answers.trim() || "(skipped)");
              }}
            >
              <p className="truncate font-timer text-[11px] text-neutral-500">{exchange.goal}</p>
              <ol className="mt-2 flex list-decimal flex-col gap-1 pl-4 text-sm text-neutral-200">
                {exchange.questions.map((q) => (
                  <li key={q}>{q}</li>
                ))}
              </ol>
              <textarea
                value={answers}
                onChange={(e) => setAnswers(e.target.value)}
                placeholder="One line per answer — or skip"
                rows={3}
                maxLength={1000}
                className={`${input} mt-2 resize-none`}
              />
              <div className="mt-3 flex items-center gap-4">
                <button type="submit" disabled={busy} className={primaryBtn}>
                  break it down
                </button>
                {/* D2: skipping must always be one click away */}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void callBreakdown(exchange.goal, "final", "(skipped)")}
                  className={ghostBtn}
                >
                  skip questions
                </button>
              </div>
            </form>
          )}

          {view === "plan" && stage === "tasks" && (
            <div>
              <p className="truncate px-4 pt-2 font-timer text-[11px] text-neutral-500">{goal}</p>
              <ul className="mt-1 max-h-72 overflow-y-auto">
                {tasksHavingList.map((task) => {
                  const isActive = task.id === activeTaskId;
                  return (
                    <li
                      key={task.id}
                      className="border-b border-neutral-900 px-4 py-2.5 last:border-b-0"
                    >
                      <div className="flex items-center gap-3">
                        <input
                          type="checkbox"
                          checked={task.done}
                          onChange={() => onToggle(task.id)}
                          aria-label={`Mark ${task.title} done`}
                          className="size-3.5 shrink-0 accent-white"
                        />
                        <span className={`flex-1 truncate text-sm ${task.done ? "text-neutral-600 line-through" : "text-neutral-200"}`}>
                          {task.title}
                        </span>
                        {!task.done && (
                          <button
                            onClick={() => onAttach(isActive ? null : task.id)}
                            aria-label={isActive ? `Detach ${task.title} from the timer` : `Focus on ${task.title}`}
                            className={`flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 font-timer text-[10px] uppercase tracking-[0.15em] transition-colors ${
                              isActive
                                ? "bg-white text-black"
                                : "border border-neutral-700 text-neutral-300 hover:border-neutral-300 hover:bg-white hover:text-black"
                            }`}
                          >
                            {isActive ? (
                              <>
                                <span className="size-1.5 animate-pulse rounded-full bg-emerald-500" />
                                focusing
                              </>
                            ) : (
                              <>
                                <Play className="size-2.5" fill="currentColor" />
                                focus
                              </>
                            )}
                          </button>
                        )}
                      </div>
                      {!task.done && (
                        <div
                          className="mt-1.5 flex items-center gap-1 pl-7"
                          aria-label={`${task.donePomodoros} of ${task.estPomodoros} pomodoros done`}
                        >
                          {Array.from({ length: task.estPomodoros }, (_, i) => (
                            <span
                              key={i}
                              className={`h-1 w-3.5 rounded-full ${i < task.donePomodoros ? "bg-white" : "bg-neutral-700"}`}
                            />
                          ))}
                          <span className="ml-1 font-timer text-[10px] tabular-nums text-neutral-500">
                            ≈{task.estPomodoros * focusMinutes}m
                          </span>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
              <div className="border-t border-neutral-900 px-4 py-2">
                <button onClick={startOver} className={ghostBtn}>
                  new goal
                </button>
              </div>
            </div>
          )}

          {view === "coach" && stats && (
            <div className="px-4 py-3">
              {(stats.allTimeFocusSessions < MIN_SESSIONS_FOR_COACH || !cache) && (
                <div className="pb-2">
                  {stats.allTimeFocusSessions < MIN_SESSIONS_FOR_COACH ? (
                    // F3: the honesty gate — no insight without data, no API call either
                    <p className="font-timer text-xs text-neutral-400">
                      {stats.allTimeFocusSessions}/{MIN_SESSIONS_FOR_COACH} focus sessions —{" "}
                      {MIN_SESSIONS_FOR_COACH - stats.allTimeFocusSessions} more until I have
                      something worth saying.
                    </p>
                  ) : (
                    <p className="font-timer text-xs text-neutral-500">
                      enough data — press refresh for your first read
                    </p>
                  )}
                </div>
              )}

              <div className="flex flex-wrap gap-x-4 gap-y-1 font-timer text-[11px] tabular-nums text-neutral-500">
                <span>{Math.round(stats.focusMinutes7d)}m · 7d</span>
                <span>{stats.focusSessions7d} sessions</span>
                <span>streak {stats.dayStreak}</span>
                {stats.bestWindowStart !== null && (
                  <span>
                    best ≈ {hourLabel(stats.bestWindowStart)}–{hourLabel(stats.bestWindowStart + 3)}
                  </span>
                )}
                {stats.tasksCreated > 0 && (
                  <span>
                    {stats.tasksCompleted}/{stats.tasksCreated} tasks
                  </span>
                )}
              </div>

              {cache && (
                <ol className="mt-1 flex list-decimal flex-col gap-2.5 pl-4 pt-3">
                  {cache.insights.map((i) => (
                    <li key={i.title}>
                      <p className="text-sm text-neutral-200">{i.title}</p>
                      <p className="mt-0.5 text-xs leading-relaxed text-neutral-500">{i.detail}</p>
                    </li>
                  ))}
                </ol>
              )}

              <div className="mt-3 flex items-center justify-between border-t border-neutral-900 pt-2">
                <button
                  onClick={() => void refreshCoach(stats)}
                  disabled={busy || stats.allTimeFocusSessions < MIN_SESSIONS_FOR_COACH}
                  className={ghostBtn}
                >
                  refresh insights
                </button>
                {cache && (
                  <span className="font-timer text-[10px] text-neutral-600">
                    updated {cacheAge(cache.generatedAt)}
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      <button
        onClick={() => {
          // Dock mounts before task hydration, so stage may be stale; on open,
          // prefer the tasks view when a saved plan exists and nothing was typed.
          if (!open && stage === "goal" && tasksHavingList.length > 0 && !draft.trim() && !exchange) {
            setStage("tasks");
          }
          setOpen(!open);
        }}
        className="flex items-center gap-2 rounded-full border border-neutral-800 bg-black/90 px-4 py-2 font-timer text-[11px] uppercase tracking-[0.25em] text-neutral-300 backdrop-blur transition-colors hover:border-neutral-600 hover:text-white"
      >
        <ListChecks className="size-3.5" />
        {open ? "close" : "plan"}
      </button>
    </div>
  );
}

function hourLabel(h: number): string {
  return String(h % 24).padStart(2, "0");
}

function cacheAge(generatedAt: number): string {
  const mins = Math.max(0, Math.round((Date.now() - generatedAt) / 60_000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  return hrs < 24 ? `${hrs}h ago` : `${Math.floor(hrs / 24)}d ago`;
}

function errorMessage(code: string): string {
  switch (code) {
    case "ai_not_configured":
      return "No DeepSeek key — add DEEPSEEK_API_KEY to .env.local";
    case "ai_timeout":
      return "DeepSeek took too long";
    case "ai_off_contract":
      return "AI replied off-script — retry";
    default:
      return "DeepSeek unreachable — timer unaffected";
  }
}
