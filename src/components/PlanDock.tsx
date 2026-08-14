"use client";

// PlanDock (spec 002) — a floating dock, not a panel. A hairline pill resting at
// the bottom of the screen; it pops a compact menu open above itself. Aesthetic:
// neutral Vercel-style minimalism — 1px neutral borders, bare inputs, text buttons,
// no tints borrowed from the timer theme (the timer keeps its own identity).

import { memo, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { ArrowUp, BarChart, Compass, ListChecks, Loader2, Play, RotateCcw, Sunset, X } from "lucide-react";
// Turnstile is a third-party script that only matters when the server asks for
// a human check — load the chunk (and its script) only at that moment instead
// of shipping it with every dock session.
const Turnstile = dynamic(() => import("@marsidev/react-turnstile").then((m) => m.Turnstile), {
  ssr: false,
});
import { parseChatReply, parseInsights, parseRecap, ParserError, type Insight } from "@/lib/ai/parser";
import { readStreamedObject, StreamError } from "@/lib/ai/stream-client";
import {
  estimateMinutes,
  latestProposalIndex,
  planSnapshot,
  toApiMessages,
  totalMinutes,
  type ThreadEntry,
} from "@/lib/ai/thread";
import { computeStats, MIN_SESSIONS_FOR_COACH, type CoachStats } from "@/lib/coach/stats";
import { computeDayStats, dayKey, type DayStats } from "@/lib/recap/stats";
import { computeDashboard, type DashboardStats, type DashboardWindow } from "@/lib/stats/dashboard";
import { StatsPanel } from "@/components/StatsPanel";
import {
  getDataVersion,
  loadCoachCache,
  loadLog,
  loadRecapCache,
  saveCoachCache,
  saveRecapCache,
  type CoachCache,
  type RecapCache,
} from "@/lib/storage";
import { loadInterruptionList } from "@/lib/interruptions/model";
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
  "w-full border-b border-border bg-transparent py-2 text-sm outline-none placeholder:text-muted-foreground focus:border-muted-foreground transition-colors";
const primaryBtn =
  "rounded-md bg-foreground px-3 py-1.5 text-xs font-medium text-background transition-colors hover:bg-foreground/80 disabled:opacity-40";
const ghostBtn = "text-xs text-muted-foreground transition-colors hover:text-foreground disabled:opacity-40";

// Pre-stream failures (gate/limit/not-configured) still arrive as JSON
// envelopes; streamed errors arrive as SSE `error` frames instead.
async function jsonErrorCode(res: Response): Promise<string> {
  const body: unknown = await res.json().catch(() => null);
  return typeof body === "object" && body !== null && "error" in body
    ? String((body as { error: unknown }).error)
    : "ai_unavailable";
}

// memo: the parent's timer ticks every second; the dock only re-renders when
// its own props/state actually change.
export const PlanDock = memo(function PlanDock({ goal, tasksHavingList, activeTaskId, focusMinutes, onReplace, onToggle, onAttach }: Props) {
  const [open, setOpen] = useState(false);
  // Exit animation plays via keyframes (compositor-driven, immune to the
  // 1 Hz parent re-render), then a timeout unmounts deterministically —
  // no transitionend/animationend dependency that reduced-motion could break.
  const [exiting, setExiting] = useState(false);

  // Spec 011 F3 — the soundscape toggle moved to the timer screen's utility
  // cluster (app-level control); the dock header is navigation-only now.
  function closeDock() {
    if (!open || exiting) return;
    setExiting(true);
    window.setTimeout(() => {
      setOpen(false);
      setExiting(false);
    }, 160);
  }
  const [view, setView] = useState<"plan" | "coach" | "recap" | "stats">("plan");
  // Spec 004 D1/D5 — the plan tab IS the chat; transcript in memory only.
  const [thread, setThread] = useState<ThreadEntry[]>([]);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(""); // last-sent text, kept hidden so a failed send retries losslessly
  const [streamPreview, setStreamPreview] = useState<string | null>(null); // Finding 1: progressive model output
  const [appliedIdx, setAppliedIdx] = useState<number>(-1); // D3/F5: which proposal was applied
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Spec 006 F4: server said "prove you're human" — show the Turnstile check
  // inline instead of an error; after verify, the pending action retries once.
  const [gateNeeded, setGateNeeded] = useState(false);
  const turnstileSiteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  const threadRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const wasBusyRef = useRef(false);

  useEffect(() => {
    // Keep the composer-visible end of the thread in view as it grows.
    threadRef.current?.scrollTo({ top: threadRef.current.scrollHeight });
  }, [thread, busy]);

  // busy disables the textarea (which blurs it on send); hand focus back to the
  // composer whenever a send settles — success or failure.
  useEffect(() => {
    if (wasBusyRef.current && !busy) inputRef.current?.focus();
    wasBusyRef.current = busy;
  }, [busy]);

  // Coach (spec 003): stats recomputed whenever the coach view is opened;
  // insights come from cache first and only refresh on an explicit click (D4).
  const [stats, setStats] = useState<CoachStats | null>(null);
  const [cache, setCache] = useState<CoachCache | null>(null);
  // Finding 4 — cache the coach stats keyed on a cheap identity of the data they
  // derive from (log/interruption version + plan identity), so a tab re-open
  // skips re-reading localStorage and recomputing when nothing changed.
  const coachStatsRef = useRef<{ version: number; goal: string; tasks: Task[]; activeTaskId: string | null; result: CoachStats } | null>(null);

  useEffect(() => {
    const c = loadCoachCache();
    if (c) setCache(c);
  }, []);

  useEffect(() => {
    if (view === "coach" && open) {
      const version = getDataVersion();
      const prev = coachStatsRef.current;
      if (
        prev &&
        prev.version === version &&
        prev.goal === goal &&
        prev.tasks === tasksHavingList &&
        prev.activeTaskId === activeTaskId
      ) {
        setStats(prev.result);
        return;
      }
      // Spec 008: interruption log feeds the distraction aggregates (F5).
      const result = computeStats(loadLog(), { goal, tasks: tasksHavingList, activeTaskId }, loadInterruptionList());
      coachStatsRef.current = { version, goal, tasks: tasksHavingList, activeTaskId, result };
      setStats(result);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- snapshot on view/open transitions is deliberate
  }, [view, open]);

  // Recap (spec 010): today's aggregates recomputed whenever the tab opens.
  // The cache is day-keyed — a cached recap from yesterday is not "today".
  const [dayStats, setDayStats] = useState<DayStats | null>(null);
  const [recapCache, setRecapCache] = useState<RecapCache | null>(null);
  const todayKey = dayKey(Date.now());
  // Finding 4 — same identity-keyed cache for the recap aggregates (log version
  // + day key, since the recap only derives from today's session log).
  const dayStatsRef = useRef<{ version: number; todayKey: string; result: DayStats } | null>(null);

  useEffect(() => {
    const c = loadRecapCache();
    if (c && c.date === todayKey) setRecapCache(c);
  }, [todayKey]);

  useEffect(() => {
    if (view === "recap" && open) {
      const version = getDataVersion();
      const prev = dayStatsRef.current;
      if (prev && prev.version === version && prev.todayKey === todayKey) {
        setDayStats(prev.result);
      } else {
        const result = computeDayStats(loadLog());
        dayStatsRef.current = { version, todayKey, result };
        setDayStats(result);
      }
      const c = loadRecapCache();
      if (c && c.date === todayKey) setRecapCache(c);
    }
  }, [view, open, todayKey]);

  // Stats dashboard (spec 013 F1): recomputed whenever the tab is opened, and
  // whenever the window selection changes while it's open. Pure local math —
  // no API call, no cache (D2).
  const [dashStats, setDashStats] = useState<DashboardStats | null>(null);
  const [dashWindow, setDashWindow] = useState<DashboardWindow>(7);
  // Finding 4 — identity-keyed cache for the dashboard (data version + plan
  // identity + window + day rollover).
  const dashStatsRef = useRef<{
    version: number;
    goal: string;
    tasks: Task[];
    activeTaskId: string | null;
    dashWindow: DashboardWindow;
    todayKey: string;
    result: DashboardStats;
  } | null>(null);

  useEffect(() => {
    if (view === "stats" && open) {
      const version = getDataVersion();
      const prev = dashStatsRef.current;
      if (
        prev &&
        prev.version === version &&
        prev.goal === goal &&
        prev.tasks === tasksHavingList &&
        prev.activeTaskId === activeTaskId &&
        prev.dashWindow === dashWindow &&
        prev.todayKey === todayKey
      ) {
        setDashStats(prev.result);
        return;
      }
      const result = computeDashboard(loadLog(), loadInterruptionList(), { goal, tasks: tasksHavingList, activeTaskId }, new Date(), dashWindow);
      dashStatsRef.current = { version, goal, tasks: tasksHavingList, activeTaskId, dashWindow, todayKey, result };
      setDashStats(result);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- snapshot on view/open transitions is deliberate
  }, [view, open, dashWindow]);

  async function refreshCoach(current: CoachStats) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/coach", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stats: current }),
      });
      if (!res.ok) {
        const code = await jsonErrorCode(res);
        if (code === "ai_gate_required") {
          setGateNeeded(true);
          return;
        }
        setError(code);
        return;
      }
      const body: unknown = await readStreamedObject(res);
      const insights: Insight[] = parseInsights(body); // client-side gate too
      const next = { generatedAt: Date.now(), insights };
      setCache(next); // F6: failures above never touch the cache
      saveCoachCache(next);
    } catch (err) {
      setError(err instanceof StreamError ? err.code : err instanceof ParserError ? "ai_off_contract" : "ai_unavailable");
    } finally {
      setBusy(false);
    }
  }

  async function refreshRecap(current: DayStats) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/recap", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stats: current }),
      });
      if (!res.ok) {
        const code = await jsonErrorCode(res);
        if (code === "ai_gate_required") {
          setGateNeeded(true);
          return;
        }
        setError(code);
        return;
      }
      const body: unknown = await readStreamedObject(res);
      const recap = parseRecap(body); // client-side gate too
      const next = { date: dayKey(Date.now()), generatedAt: Date.now(), recap };
      setRecapCache(next); // F5: failures above never touch the cache
      saveRecapCache(next);
    } catch (err) {
      setError(err instanceof StreamError ? err.code : err instanceof ParserError ? "ai_off_contract" : "ai_unavailable");
    } finally {
      setBusy(false);
    }
  }

  async function sendChat(text: string) {
    const entry: ThreadEntry = { role: "user", text };
    const next = [...thread, entry];
    setThread(next);
    setDraft(""); // standard chat UX: composer clears the moment you send
    setPending(text); // hidden copy so a failed send retries losslessly
    setBusy(true);
    setError(null);
    setStreamPreview("");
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
      if (!res.ok) {
        const code = await jsonErrorCode(res);
        setThread(thread); // roll the user entry back so retry is lossless
        if (code === "ai_gate_required") {
          setGateNeeded(true);
          return;
        }
        setError(code);
        return;
      }
      // Finding 1: consume the SSE stream — raw deltas render progressively,
      // but only the completed, re-parsed object is committed to the thread.
      const body: unknown = await readStreamedObject(res, (delta) =>
        setStreamPreview((prev) => (prev ?? "") + delta),
      );
      const reply = parseChatReply(body); // client-side gate too (NF3-style)
      setThread([
        ...next,
        reply.kind === "message"
          ? { role: "assistant" as const, kind: "message" as const, text: reply.text }
          : { role: "assistant" as const, kind: "proposal" as const, text: reply.text, tasks: reply.tasks },
      ]);
      setPending(""); // send succeeded — the hidden copy is no longer needed
    } catch (err) {
      setError(err instanceof StreamError ? err.code : err instanceof ParserError ? "ai_off_contract" : "ai_unavailable");
      setThread(thread);
    } finally {
      setBusy(false);
      setStreamPreview(null);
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
    else if (view === "recap" && dayStats) void refreshRecap(dayStats);
    // On failure the user entry rolled back but pending kept the text — resend it.
    else if (pending.trim() && !busy) void sendChat(pending.trim());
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
    setPending("");
    setError(null);
    setAppliedIdx(-1);
    onReplace("", []);
  }

  // Finding 6 — compute once instead of inside the thread `.map()` (was O(n^2)).
  const latestIdx = latestProposalIndex(thread);

  return (
    <div className="fixed inset-x-0 bottom-5 z-30 flex flex-col items-center gap-3">
      {(open || exiting) && (
        <div
          className={`w-[min(24rem,calc(100vw-2rem))] origin-bottom overflow-hidden rounded-lg border border-border bg-background shadow-[0_16px_48px_rgba(0,0,0,0.25)] dark:shadow-[0_16px_48px_rgba(0,0,0,0.8)] will-change-transform ${
            exiting
              ? "animate-out fade-out zoom-out-95 slide-out-to-bottom-2 fill-mode-forwards duration-150 ease-in"
              : "animate-in fade-in zoom-in-95 slide-in-from-bottom-2 duration-200 ease-out"
          }`}
        >
          <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
            <div className="flex items-center gap-4">
              <button
                onClick={() => setView("plan")}
                className={`flex items-center gap-2 font-timer text-[11px] uppercase tracking-[0.25em] transition-colors ${view === "plan" ? "text-foreground" : "text-muted-foreground hover:text-foreground/80"}`}
              >
                <ListChecks className="size-3" /> plan
              </button>
              <button
                onClick={() => setView("coach")}
                className={`flex items-center gap-2 font-timer text-[11px] uppercase tracking-[0.25em] transition-colors ${view === "coach" ? "text-foreground" : "text-muted-foreground hover:text-foreground/80"}`}
              >
                <Compass className="size-3" /> coach
              </button>
              <button
                onClick={() => setView("recap")}
                className={`flex items-center gap-2 font-timer text-[11px] uppercase tracking-[0.25em] transition-colors ${view === "recap" ? "text-foreground" : "text-muted-foreground hover:text-foreground/80"}`}
              >
                <Sunset className="size-3" /> recap
              </button>
              <button
                onClick={() => setView("stats")}
                className={`flex items-center gap-2 font-timer text-[11px] uppercase tracking-[0.25em] transition-colors ${view === "stats" ? "text-foreground" : "text-muted-foreground hover:text-foreground/80"}`}
              >
                <BarChart className="size-3" /> stats
              </button>
            </div>
            <div className="flex items-center gap-3">
              <button
                aria-label="Close plan"
                onClick={closeDock}
                className="text-muted-foreground transition-colors hover:text-foreground"
              >
                <X className="size-3.5" />
              </button>
            </div>
          </div>

          {error && (
            <div className="flex items-center justify-between gap-3 border-b border-destructive/30 bg-destructive/10 px-4 py-2">
              <p className="font-timer text-xs text-destructive">{errorMessage(error)}</p>
              <button onClick={retry} className="text-xs text-destructive underline underline-offset-2 hover:text-foreground">
                retry
              </button>
            </div>
          )}

          {view === "plan" && (
            <div className="flex flex-col">
              {/* "new goal" lives here, in the plan tab — it resets the plan
                  conversation, so it only shows when there's something to reset. */}
              {thread.length > 0 || tasksHavingList.length > 0 ? (
                <div className="flex items-center justify-between border-b border-border px-4 py-2">
                  <p className="min-w-0 flex-1 truncate font-timer text-[11px] uppercase tracking-[0.25em] text-muted-foreground">
                    {goal || "plan"}
                  </p>
                  <button
                    onClick={startOver}
                    disabled={busy}
                    aria-label="Start a new goal"
                    className="ml-3 flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground disabled:opacity-40"
                  >
                    <RotateCcw className="size-3" /> new goal
                  </button>
                </div>
              ) : null}

              {/* Applied plan stays pinned above the conversation — the chat
                  refines; the list is what actually drives the timer. */}
              {tasksHavingList.length > 0 && (
                <div className="border-b border-border">
                  <p className="truncate px-4 pt-2 font-timer text-[11px] text-muted-foreground">{goal}</p>
                  <ul className="mt-1 max-h-40 overflow-y-auto">
                    {tasksHavingList.map((task) => {
                      const isActive = task.id === activeTaskId;
                      return (
                        <li key={task.id} className="border-b border-muted px-4 py-1.5 last:border-b-0">
                          <div className="flex items-center gap-2.5">
                            <input
                              type="checkbox"
                              checked={task.done}
                              onChange={() => onToggle(task.id)}
                              aria-label={`Mark ${task.title} done`}
                              className="size-3.5 shrink-0 accent-foreground"
                            />
                            <span className={`min-w-0 flex-1 truncate text-sm ${task.done ? "text-muted-foreground line-through" : "text-foreground"}`}>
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
                                    className={`h-1 w-2.5 rounded-full ${i < task.donePomodoros ? "bg-foreground" : "bg-foreground/15"}`}
                                  />
                                ))}
                                <span className="ml-1 font-timer text-[10px] tabular-nums text-muted-foreground">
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
                                    ? "bg-foreground text-background"
                                    : "border border-border text-muted-foreground hover:border-foreground/40 hover:bg-foreground hover:text-background"
                                }`}
                              >
                                {isActive ? (
                                  <>
                                    <span className="size-1.5 animate-pulse rounded-full bg-accent-break-bright" />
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
                  <p className="py-2 text-center font-timer text-xs text-muted-foreground">
                    describe your goal — we&apos;ll plan it together
                  </p>
                )}
                <ol className="flex flex-col gap-3">
                  {thread.map((entry, i) =>
                    entry.role === "user" ? (
                      <li key={i} className="self-end text-right">
                        <p className="inline-block max-w-[85%] rounded-md bg-muted px-3 py-1.5 text-left text-sm text-foreground">
                          {entry.text}
                        </p>
                      </li>
                    ) : entry.kind === "message" ? (
                      <li key={i} className="self-start">
                        <p className="max-w-[90%] text-sm leading-relaxed text-foreground">{entry.text}</p>
                      </li>
                    ) : i === appliedIdx || i !== latestIdx ? (
                      // Applied (or superseded, D3) proposals collapse to a one-line
                      // receipt — the pinned list above already shows the tasks.
                      <li key={i} className="self-stretch">
                        <div
                          className={`flex items-center gap-2 rounded-md border px-3 py-1.5 ${
                            i === appliedIdx
                              ? "border-accent-break/40 bg-accent-break/10"
                              : "border-border opacity-60"
                          }`}
                        >
                          <p className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{entry.text}</p>
                          <span className="shrink-0 font-timer text-[10px] tabular-nums text-muted-foreground">
                            {entry.tasks.reduce((s, t) => s + t.estPomodoros, 0)}🍅 ≈
                            {totalMinutes(entry.tasks, focusMinutes)}m
                          </span>
                          {i === appliedIdx && (
                            <span className="shrink-0 font-timer text-[10px] uppercase tracking-[0.15em] text-accent-break">
                              applied ✓
                            </span>
                          )}
                        </div>
                      </li>
                    ) : (
                      // F4 — the single actionable proposal renders as a full card
                      <li key={i} className="self-stretch">
                        <div className="rounded-md border border-border bg-card px-3 py-2.5">
                          <p className="text-xs leading-relaxed text-muted-foreground">{entry.text}</p>
                          <ol className="mt-2 flex list-decimal flex-col gap-1 pl-4">
                            {entry.tasks.map((t) => (
                              <li key={t.id} className="text-sm text-foreground">
                                {t.title}
                                <span className="ml-1.5 font-timer text-[10px] tabular-nums text-muted-foreground">
                                  {t.estPomodoros}🍅 ≈{estimateMinutes(t.estPomodoros, focusMinutes)}m
                                </span>
                              </li>
                            ))}
                          </ol>
                          <div className="mt-2.5 flex items-center justify-between border-t border-muted pt-2">
                            <span className="font-timer text-[10px] tabular-nums text-muted-foreground">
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
                  <div className="mt-3 flex items-start gap-2 font-timer text-xs text-muted-foreground">
                    <Loader2 className="mt-px size-3.5 shrink-0 animate-spin" />
                    {streamPreview ? (
                      <p className="max-h-24 w-full overflow-y-auto whitespace-pre-wrap break-words opacity-70">{streamPreview}</p>
                    ) : (
                      <span>thinking</span>
                    )}
                  </div>
                )}
              </div>

              {/* Composer (F1) — swapped for the human check when gated (spec 006) */}
              {gateNeeded && turnstileSiteKey ? (
                <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-2.5">
                  <p className="font-timer text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
                    quick human check
                  </p>
                  <Turnstile
                    siteKey={turnstileSiteKey}
                    onSuccess={(token) => void onGateVerified(token)}
                    onError={() => setError("ai_gate_failed")}
                    options={{ theme: "auto", size: "compact", appearance: "interaction-only" }}
                  />
                </div>
              ) : (
                <form
                  className="flex items-end gap-2 border-t border-border px-4 py-2.5"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (draft.trim() && !busy) void sendChat(draft.trim());
                  }}
                >
                  <textarea
                    ref={inputRef}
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
                    className="shrink-0 rounded-md bg-foreground p-1.5 text-background transition-colors hover:bg-foreground/80 disabled:opacity-40"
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
                    <p className="font-timer text-xs text-muted-foreground">
                      {stats.allTimeFocusSessions}/{MIN_SESSIONS_FOR_COACH} focus sessions —{" "}
                      {MIN_SESSIONS_FOR_COACH - stats.allTimeFocusSessions} more until I have
                      something worth saying.
                    </p>
                  ) : (
                    <p className="font-timer text-xs text-muted-foreground">
                      enough data — press refresh for your first read
                    </p>
                  )}
                </div>
              )}

              <div className="flex flex-wrap gap-x-4 gap-y-1 font-timer text-[11px] tabular-nums text-muted-foreground">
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
                      <p className="text-sm text-foreground">{i.title}</p>
                      <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{i.detail}</p>
                    </li>
                  ))}
                </ol>
              )}

              {gateNeeded && turnstileSiteKey && (
                <div className="mt-2 flex items-center justify-between gap-3 border-t border-border pt-2">
                  <p className="font-timer text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
                    quick human check
                  </p>
                  <Turnstile
                    siteKey={turnstileSiteKey}
                    onSuccess={(token) => void onGateVerified(token)}
                    onError={() => setError("ai_gate_failed")}
                    options={{ theme: "auto", size: "compact", appearance: "interaction-only" }}
                  />
                </div>
              )}

              <div className="mt-3 flex items-center justify-between border-t border-border pt-2">
                <button
                  onClick={() => void refreshCoach(stats)}
                  disabled={busy || stats.allTimeFocusSessions < MIN_SESSIONS_FOR_COACH}
                  className={ghostBtn}
                >
                  refresh insights
                </button>
                {cache && (
                  <span className="font-timer text-[10px] text-muted-foreground">
                    updated {cacheAge(cache.generatedAt)}
                  </span>
                )}
              </div>
            </div>
          )}

          {view === "recap" && dayStats && (
            <div className="px-4 py-3">
              {dayStats.completedIntervals === 0 ? (
                // F4: the honesty gate — no recap without a completed focus
                // today, and no API call either.
                <p className="py-2 text-center font-timer text-xs text-muted-foreground">
                  no focus yet today — the recap appears once you finish a focus interval.
                </p>
              ) : (
                <>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 font-timer text-[11px] tabular-nums text-muted-foreground">
                    <span>{dayStats.completedIntervals} intervals</span>
                    <span>{Math.round(dayStats.focusMinutesTotal)}m focus</span>
                    <span>{dayStats.completedPomodoros}🍅</span>
                    {dayStats.longestFocus > 0 && <span>longest {dayStats.longestFocus}m</span>}
                    {dayStats.bestWindowStart !== null && (
                      <span>
                        best ≈ {hourLabel(dayStats.bestWindowStart)}–{hourLabel(dayStats.bestWindowStart + 3)}
                      </span>
                    )}
                  </div>

                  {recapCache && (
                    <p className="mt-2 rounded-md border border-border bg-card px-3 py-2.5 text-sm leading-relaxed text-foreground">
                      {recapCache.recap}
                    </p>
                  )}

                  {gateNeeded && turnstileSiteKey && (
                    <div className="mt-2 flex items-center justify-between gap-3 border-t border-border pt-2">
                      <p className="font-timer text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
                        quick human check
                      </p>
                      <Turnstile
                        siteKey={turnstileSiteKey}
                        onSuccess={(token) => void onGateVerified(token)}
                        onError={() => setError("ai_gate_failed")}
                        options={{ theme: "auto", size: "compact", appearance: "interaction-only" }}
                      />
                    </div>
                  )}

                  <div className="mt-3 flex items-center justify-between border-t border-border pt-2">
                    <button onClick={() => void refreshRecap(dayStats)} disabled={busy} className={ghostBtn}>
                      {recapCache ? "rewrite today's recap" : "write today's recap"}
                    </button>
                    {recapCache && (
                      <span className="font-timer text-[10px] text-muted-foreground">
                        updated {cacheAge(recapCache.generatedAt)}
                      </span>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {view === "stats" && dashStats && (
            <StatsPanel stats={dashStats} window={dashWindow} onWindowChange={setDashWindow} />
          )}
        </div>
      )}

      <button
        onClick={() => (open ? closeDock() : setOpen(true))}
        className="flex items-center gap-2 rounded-full border border-border bg-background/90 px-4 py-2 font-timer text-[11px] uppercase tracking-[0.25em] text-muted-foreground backdrop-blur transition-colors hover:border-foreground/40 hover:text-foreground"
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

