"use client";

// PlanDock (spec 002) — a floating dock, not a panel. A hairline pill resting at
// the bottom of the screen; it pops a compact menu open above itself. Aesthetic:
// neutral Vercel-style minimalism — 1px neutral borders, bare inputs, text buttons,
// no tints borrowed from the timer theme (the timer keeps its own identity).

import { memo, useEffect, useRef, useState } from "react";
import { ArrowUp, Compass, ListChecks, Loader2, Play, X } from "lucide-react";
import { Turnstile } from "@marsidev/react-turnstile";
import { parseChatReply, parseInsights, ParserError, type Insight } from "@/lib/ai/parser";
import {
  estimateMinutes,
  latestProposalIndex,
  planSnapshot,
  toApiMessages,
  totalMinutes,
  type ThreadEntry,
} from "@/lib/ai/thread";
import { computeStats, MIN_SESSIONS_FOR_COACH, type CoachStats } from "@/lib/coach/stats";
import { loadCoachCache, loadLog, saveCoachCache, type CoachCache } from "@/lib/storage";
import type { Task } from "@/lib/tasks/model";

interface Props {
  goal: string;
  tasksHavingList: Task[];
  activeTaskId: string | null;
  focusMinutes: number;
  onReplace: (goal: string, tasks: Task[]) => void;
  onToggle: (id: string) => void;
  onAttach: (id: string | null) => void;
}

const input =
  "w-full border-b border-neutral-800 bg-transparent py-2 text-sm outline-none placeholder:text-neutral-600 focus:border-neutral-500 transition-colors";
const primaryBtn =
  "rounded-md bg-white px-3 py-1.5 text-xs font-medium text-black transition-colors hover:bg-neutral-200 disabled:opacity-40";
const ghostBtn = "text-xs text-neutral-400 transition-colors hover:text-white disabled:opacity-40";

// memo: the parent's timer ticks every second; the dock only re-renders when
// its own props/state actually change.
export const PlanDock = memo(function PlanDock({ goal, tasksHavingList, activeTaskId, focusMinutes, onReplace, onToggle, onAttach }: Props) {
  const [open, setOpen] = useState(false);
  // Exit animation plays via keyframes (compositor-driven, immune to the
  // 1 Hz parent re-render), then a timeout unmounts deterministically —
  // no transitionend/animationend dependency that reduced-motion could break.
  const [exiting, setExiting] = useState(false);

  function closeDock() {
    if (!open || exiting) return;
    setExiting(true);
    window.setTimeout(() => {
      setOpen(false);
      setExiting(false);
    }, 160);
  }
  const [view, setView] = useState<"plan" | "coach">("plan");
  // Spec 004 D1/D5 — the plan tab IS the chat; transcript in memory only.
  const [thread, setThread] = useState<ThreadEntry[]>([]);
  const [draft, setDraft] = useState("");
  const [appliedIdx, setAppliedIdx] = useState<number>(-1); // D3/F5: which proposal was applied
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Spec 006 F4: server said "prove you're human" — show the Turnstile check
  // inline instead of an error; after verify, the pending action retries once.
  const [gateNeeded, setGateNeeded] = useState(false);
  const turnstileSiteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  const threadRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Keep the composer-visible end of the thread in view as it grows.
    threadRef.current?.scrollTo({ top: threadRef.current.scrollHeight });
  }, [thread, busy]);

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
        const code =
          typeof body === "object" && body !== null && "error" in body
            ? String((body as { error: unknown }).error)
            : "ai_unavailable";
        if (code === "ai_gate_required") {
          setGateNeeded(true);
          return;
        }
        setError(code);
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

  async function sendChat(text: string) {
    const entry: ThreadEntry = { role: "user", text };
    const next = [...thread, entry];
    setThread(next);
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // F2/NF2: trimmed transcript + current plan snapshot carries durable context
        body: JSON.stringify({
          messages: toApiMessages(next),
          plan: planSnapshot({ goal, tasks: tasksHavingList, activeTaskId }),
        }),
      });
      const body: unknown = await res.json();
      if (!res.ok) {
        const code =
          typeof body === "object" && body !== null && "error" in body
            ? String((body as { error: unknown }).error)
            : "ai_unavailable";
        setThread(thread); // roll the user entry back so retry is lossless
        if (code === "ai_gate_required") {
          setGateNeeded(true);
          return;
        }
        setError(code);
        return;
      }
      const reply = parseChatReply(body); // client-side gate too (NF3-style)
      setThread([
        ...next,
        reply.kind === "message"
          ? { role: "assistant" as const, kind: "message" as const, text: reply.text }
          : { role: "assistant" as const, kind: "proposal" as const, text: reply.text, tasks: reply.tasks },
      ]);
      setDraft(""); // clear only on success — a failed send stays in the composer
    } catch (err) {
      setError(err instanceof ParserError ? "ai_off_contract" : "ai_unavailable");
      setThread(thread);
    } finally {
      setBusy(false);
    }
  }

  // F5 — apply replaces wholesale (spec 002 D5); only the latest proposal is
  // applicable, and never a second time (F5: button greys out after apply).
  function applyProposal(idx: number) {
    const entry = thread[idx];
    if (!entry || entry.role !== "assistant" || entry.kind !== "proposal") return;
    onReplace(goal || thread.find((e) => e.role === "user")?.text || "goal", entry.tasks);
    setAppliedIdx(idx);
  }

  function retry() {
    if (view === "coach" && stats) void refreshCoach(stats);
    // On failure the user entry rolled back but the draft survived — resend it.
    else if (draft.trim() && !busy) void sendChat(draft.trim());
    else setError(null);
  }

  // Spec 006 F4: Turnstile token → gate cookie → the action that was blocked
  // replays through the normal retry path (lossless by design).
  async function onGateVerified(token: string) {
    setBusy(true);
    try {
      const res = await fetch("/api/gate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      if (!res.ok) {
        setError("ai_gate_failed");
        return;
      }
      setGateNeeded(false);
      retry();
    } catch {
      setError("ai_gate_failed");
    } finally {
      setBusy(false);
    }
  }

  function startOver() {
    // New goal = new conversation (D1): transcript and applied plan both clear
    setThread([]);
    setDraft("");
    setError(null);
    setAppliedIdx(-1);
    onReplace("", []);
  }

  return (
    <div className="fixed inset-x-0 bottom-5 z-30 flex flex-col items-center gap-3">
      {(open || exiting) && (
        <div
          className={`w-[min(24rem,calc(100vw-2rem))] origin-bottom overflow-hidden rounded-lg border border-neutral-800 bg-black shadow-[0_16px_48px_rgba(0,0,0,0.8)] will-change-transform ${
            exiting
              ? "animate-out fade-out zoom-out-95 slide-out-to-bottom-2 fill-mode-forwards duration-150 ease-in"
              : "animate-in fade-in zoom-in-95 slide-in-from-bottom-2 duration-200 ease-out"
          }`}
        >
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
            <div className="flex items-center gap-3">
              <button
                onClick={startOver}
                disabled={busy || (thread.length === 0 && tasksHavingList.length === 0)}
                className={ghostBtn}
              >
                new goal
              </button>
              <button
                aria-label="Close plan"
                onClick={closeDock}
                className="text-neutral-500 transition-colors hover:text-white"
              >
                <X className="size-3.5" />
              </button>
            </div>
          </div>

          {error && (
            <div className="flex items-center justify-between gap-3 border-b border-red-900/60 bg-red-950/40 px-4 py-2">
              <p className="font-timer text-xs text-red-400">{errorMessage(error)}</p>
              <button onClick={retry} className="text-xs text-red-300 underline underline-offset-2 hover:text-white">
                retry
              </button>
            </div>
          )}

          {view === "plan" && (
            <div className="flex flex-col">
              {/* Applied plan stays pinned above the conversation — the chat
                  refines; the list is what actually drives the timer. */}
              {tasksHavingList.length > 0 && (
                <div className="border-b border-neutral-800">
                  <p className="truncate px-4 pt-2 font-timer text-[11px] text-neutral-500">{goal}</p>
                  <ul className="mt-1 max-h-40 overflow-y-auto">
                    {tasksHavingList.map((task) => {
                      const isActive = task.id === activeTaskId;
                      return (
                        <li key={task.id} className="border-b border-neutral-900 px-4 py-1.5 last:border-b-0">
                          <div className="flex items-center gap-2.5">
                            <input
                              type="checkbox"
                              checked={task.done}
                              onChange={() => onToggle(task.id)}
                              aria-label={`Mark ${task.title} done`}
                              className="size-3.5 shrink-0 accent-white"
                            />
                            <span className={`min-w-0 flex-1 truncate text-sm ${task.done ? "text-neutral-600 line-through" : "text-neutral-200"}`}>
                              {task.title}
                            </span>
                            {!task.done && (
                              <span
                                className="flex shrink-0 items-center gap-0.5"
                                aria-label={`${task.donePomodoros} of ${task.estPomodoros} pomodoros done, about ${estimateMinutes(task.estPomodoros, focusMinutes)} minutes`}
                              >
                                {Array.from({ length: task.estPomodoros }, (_, i) => (
                                  <span
                                    key={i}
                                    className={`h-1 w-2.5 rounded-full ${i < task.donePomodoros ? "bg-white" : "bg-neutral-700"}`}
                                  />
                                ))}
                                <span className="ml-1 font-timer text-[10px] tabular-nums text-neutral-500">
                                  ≈{estimateMinutes(task.estPomodoros, focusMinutes)}m
                                </span>
                              </span>
                            )}
                            {!task.done && (
                              <button
                                onClick={() => onAttach(isActive ? null : task.id)}
                                aria-label={isActive ? `Detach ${task.title} from the timer` : `Focus on ${task.title}`}
                                className={`flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 font-timer text-[10px] uppercase tracking-[0.15em] transition-colors ${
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
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              {/* The thread (F1) — user right/muted, AI left. */}
              <div ref={threadRef} className="max-h-72 overflow-y-auto px-4 py-3">
                {thread.length === 0 && (
                  <p className="py-2 text-center font-timer text-xs text-neutral-600">
                    describe your goal — we&apos;ll plan it together
                  </p>
                )}
                <ol className="flex flex-col gap-3">
                  {thread.map((entry, i) =>
                    entry.role === "user" ? (
                      <li key={i} className="self-end text-right">
                        <p className="inline-block max-w-[85%] rounded-md bg-neutral-900 px-3 py-1.5 text-left text-sm text-neutral-200">
                          {entry.text}
                        </p>
                      </li>
                    ) : entry.kind === "message" ? (
                      <li key={i} className="self-start">
                        <p className="max-w-[90%] text-sm leading-relaxed text-neutral-300">{entry.text}</p>
                      </li>
                    ) : i === appliedIdx || i !== latestProposalIndex(thread) ? (
                      // Applied (or superseded, D3) proposals collapse to a one-line
                      // receipt — the pinned list above already shows the tasks.
                      <li key={i} className="self-stretch">
                        <div
                          className={`flex items-center gap-2 rounded-md border px-3 py-1.5 ${
                            i === appliedIdx
                              ? "border-emerald-900/70 bg-emerald-950/20"
                              : "border-neutral-900 opacity-60"
                          }`}
                        >
                          <p className="min-w-0 flex-1 truncate text-xs text-neutral-500">{entry.text}</p>
                          <span className="shrink-0 font-timer text-[10px] tabular-nums text-neutral-500">
                            {entry.tasks.reduce((s, t) => s + t.estPomodoros, 0)}🍅 ≈
                            {totalMinutes(entry.tasks, focusMinutes)}m
                          </span>
                          {i === appliedIdx && (
                            <span className="shrink-0 font-timer text-[10px] uppercase tracking-[0.15em] text-emerald-500">
                              applied ✓
                            </span>
                          )}
                        </div>
                      </li>
                    ) : (
                      // F4 — the single actionable proposal renders as a full card
                      <li key={i} className="self-stretch">
                        <div className="rounded-md border border-neutral-700 bg-neutral-950 px-3 py-2.5">
                          <p className="text-xs leading-relaxed text-neutral-400">{entry.text}</p>
                          <ol className="mt-2 flex list-decimal flex-col gap-1 pl-4">
                            {entry.tasks.map((t) => (
                              <li key={t.id} className="text-sm text-neutral-200">
                                {t.title}
                                <span className="ml-1.5 font-timer text-[10px] tabular-nums text-neutral-500">
                                  {t.estPomodoros}🍅 ≈{estimateMinutes(t.estPomodoros, focusMinutes)}m
                                </span>
                              </li>
                            ))}
                          </ol>
                          <div className="mt-2.5 flex items-center justify-between border-t border-neutral-900 pt-2">
                            <span className="font-timer text-[10px] tabular-nums text-neutral-500">
                              {entry.tasks.reduce((s, t) => s + t.estPomodoros, 0)}🍅 ≈
                              {totalMinutes(entry.tasks, focusMinutes)}m total
                            </span>
                            <button disabled={busy} onClick={() => applyProposal(i)} className={primaryBtn}>
                              apply plan
                            </button>
                          </div>
                        </div>
                      </li>
                    ),
                  )}
                </ol>
                {busy && (
                  <div className="mt-3 flex items-center gap-2 font-timer text-xs text-neutral-500">
                    <Loader2 className="size-3.5 animate-spin" /> thinking
                  </div>
                )}
              </div>

              {/* Composer (F1) — swapped for the human check when gated (spec 006) */}
              {gateNeeded && turnstileSiteKey ? (
                <div className="flex items-center justify-between gap-3 border-t border-neutral-800 px-4 py-2.5">
                  <p className="font-timer text-[11px] uppercase tracking-[0.2em] text-neutral-500">
                    quick human check
                  </p>
                  <Turnstile
                    siteKey={turnstileSiteKey}
                    onSuccess={(token) => void onGateVerified(token)}
                    onError={() => setError("ai_gate_failed")}
                    options={{ theme: "dark", size: "compact", appearance: "interaction-only" }}
                  />
                </div>
              ) : (
                <form
                  className="flex items-end gap-2 border-t border-neutral-800 px-4 py-2.5"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (draft.trim() && !busy) void sendChat(draft.trim());
                  }}
                >
                  <textarea
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        if (draft.trim() && !busy) void sendChat(draft.trim());
                      }
                    }}
                    placeholder={thread.length === 0 ? "What's the goal?" : "push back, adjust, refine…"}
                    rows={1}
                    maxLength={500}
                    disabled={busy}
                    className={`${input} resize-none border-b-0 pb-1`}
                  />
                  <button
                    type="submit"
                    disabled={busy || !draft.trim()}
                    aria-label="Send message"
                    className="shrink-0 rounded-md bg-white p-1.5 text-black transition-colors hover:bg-neutral-200 disabled:opacity-40"
                  >
                    <ArrowUp className="size-3.5" />
                  </button>
                </form>
              )}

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

              {gateNeeded && turnstileSiteKey && (
                <div className="mt-2 flex items-center justify-between gap-3 border-t border-neutral-900 pt-2">
                  <p className="font-timer text-[11px] uppercase tracking-[0.2em] text-neutral-500">
                    quick human check
                  </p>
                  <Turnstile
                    siteKey={turnstileSiteKey}
                    onSuccess={(token) => void onGateVerified(token)}
                    onError={() => setError("ai_gate_failed")}
                    options={{ theme: "dark", size: "compact", appearance: "interaction-only" }}
                  />
                </div>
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
        onClick={() => (open ? closeDock() : setOpen(true))}
        className="flex items-center gap-2 rounded-full border border-neutral-800 bg-black/90 px-4 py-2 font-timer text-[11px] uppercase tracking-[0.25em] text-neutral-300 backdrop-blur transition-colors hover:border-neutral-600 hover:text-white"
      >
        <ListChecks className="size-3.5" />
        {open ? "close" : "plan"}
      </button>
    </div>
  );
});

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
    case "ai_limited":
      return "daily AI limit reached — resets at midnight (UTC)";
    case "ai_gate_failed":
      return "human check didn't pass — retry";
    default:
      return "DeepSeek unreachable — timer unaffected";
  }
}

