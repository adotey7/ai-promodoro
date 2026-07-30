// The ONLY module allowed to touch persistence (tech-stack.md: the storage.ts seam).
// Features never call localStorage directly — when cloud sync arrives, only this file changes.
import type { TaskListState } from "./tasks/model";
import type { CompletedInterval, TimerState } from "./timer/machine";
import type { Insight } from "./ai/parser";

export interface SessionLogEntry extends CompletedInterval {
  id: string;
}

/** Spec 003 F5 — last good insight set + when it was generated. */
export interface CoachCache {
  generatedAt: number;
  insights: Insight[];
}

const LOG_KEY = "ai-pomodoro:log";
const STATE_KEY = "ai-pomodoro:state";
const TASKS_KEY = "ai-pomodoro:tasks"; // spec 002 F7
const COACH_KEY = "ai-pomodoro:coach"; // spec 003 F5

interface Backend {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

// In-memory fallback keeps Node/test environments working (no localStorage there).
let memory: Record<string, string> = {};

function backend(): Backend {
  if (typeof window !== "undefined" && window.localStorage) return window.localStorage;
  return {
    getItem: (k) => memory[k] ?? null,
    setItem: (k, v) => {
      memory[k] = v;
    },
  };
}

export function loadLog(): SessionLogEntry[] {
  try {
    const raw = backend().getItem(LOG_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function appendLog(entry: CompletedInterval): SessionLogEntry {
  const full: SessionLogEntry = { ...entry, id: crypto.randomUUID() };
  const log = loadLog();
  log.push(full);
  backend().setItem(LOG_KEY, JSON.stringify(log));
  return full;
}

export function saveState(state: TimerState): void {
  backend().setItem(STATE_KEY, JSON.stringify(state));
}

export function loadState(): unknown {
  try {
    const raw = backend().getItem(STATE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function loadTasks(): unknown {
  try {
    const raw = backend().getItem(TASKS_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveTasks(state: TaskListState): void {
  backend().setItem(TASKS_KEY, JSON.stringify(state));
}

export function saveCoachCache(cache: CoachCache): void {
  backend().setItem(COACH_KEY, JSON.stringify(cache));
}

/** Junk in → null out (same defensive posture as restoreTaskList). */
export function loadCoachCache(): CoachCache | null {
  try {
    const raw = backend().getItem(COACH_KEY);
    const c = raw ? (JSON.parse(raw) as Partial<CoachCache> | null) : null;
    if (!c || typeof c.generatedAt !== "number" || !Array.isArray(c.insights)) return null;
    const insights: Insight[] = [];
    for (const i of c.insights as Partial<Insight>[]) {
      if (typeof i?.title === "string" && typeof i?.detail === "string" && i.title && i.detail) {
        insights.push({ title: i.title, detail: i.detail });
      }
    }
    return insights.length > 0 ? { generatedAt: c.generatedAt, insights } : null;
  } catch {
    return null;
  }
}

export function __clearMemoryForTests(): void {
  memory = {};
}
