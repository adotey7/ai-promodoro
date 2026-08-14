// The ONLY module allowed to touch persistence (tech-stack.md: the storage.ts seam).
// Features never call localStorage directly — when cloud sync arrives, only this file changes.
import type { TaskListState } from "./tasks/model";
import {
  DEFAULT_DURATIONS,
  LONG_BREAK_EVERY,
  type CompletedInterval,
  type Durations,
  type TimerState,
} from "./timer/machine";
import { clampDurationMs, LONG_BREAK_EVERY_MIN, LONG_BREAK_EVERY_MAX } from "./timer/settings";
import type { Insight } from "./ai/parser";
import type { Interruption } from "./interruptions/model";
import type { SoundscapeId } from "./soundscape/engine";

export interface SessionLogEntry extends CompletedInterval {
  id: string;
}

/** Spec 003 F5 — last good insight set + when it was generated. */
export interface CoachCache {
  generatedAt: number;
  insights: Insight[];
}

/** Spec 010 F5 — the day's recap + the day key it belongs to. A new day means
 *  a new key, so yesterday's recap is never mistaken for today's. */
export interface RecapCache {
  date: string; // local day key from recap/stats.ts
  generatedAt: number;
  recap: string;
}

/**
 * Spec 011 F3 + 012 F2–F5 — user prefs. `soundscape: null` = silent.
 * `durations` (ms), `longBreakEvery`, `autoPause`, `scapeVolume` are the
 * spec 012 settings; absent fields fall back to defaults via `loadPrefs`.
 */
export interface Prefs {
  soundscape: SoundscapeId | null;
  /** Spec 012 F2 — custom cycle lengths in ms (partial: absent key → default). */
  durations?: Partial<Durations>;
  /** Spec 012 F3 — long break every N focus intervals (2–6, default 4). */
  longBreakEvery?: number;
  /** Spec 012 F4 — auto-pause on hidden/idle (default true). */
  autoPause?: boolean;
  /** Spec 012 F5 — soundscape volume 0–1 (default 1 = spec 011 level). */
  scapeVolume?: number;
}

/** The baseline a fresh install starts from — every field explicit. */
export function defaultPrefs(): Prefs {
  return {
    soundscape: null,
    durations: { ...DEFAULT_DURATIONS },
    longBreakEvery: LONG_BREAK_EVERY,
    autoPause: true,
    scapeVolume: 1,
  };
}

const LOG_KEY = "ai-pomodoro:log";
const STATE_KEY = "ai-pomodoro:state";
const TASKS_KEY = "ai-pomodoro:tasks"; // spec 002 F7
const COACH_KEY = "ai-pomodoro:coach"; // spec 003 F5
const INTERRUPTIONS_KEY = "ai-pomodoro:interruptions"; // spec 008 F3
const PREFS_KEY = "ai-pomodoro:prefs"; // spec 011 F3
const RECAP_KEY = "ai-pomodoro:recap"; // spec 010 F5

interface Backend {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

// In-memory fallback keeps Node/test environments working (no localStorage there).
let memory: Record<string, string> = {};

// Finding 4 — a monotonically increasing identity for the data the stats panels
// derive from (session log + interruptions). Consumers key memoization on this
// so a tab re-open skips re-reading + recomputing when nothing changed.
let dataVersion = 0;
export function getDataVersion(): number {
  return dataVersion;
}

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
  dataVersion++;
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

// Spec 008 F3: interruptions are written at tap-time so nothing is lost on a
// tab close. Load returns the raw JSON for the model's defensive restore.
export function loadInterruptions(): unknown {
  try {
    const raw = backend().getItem(INTERRUPTIONS_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveInterruptions(list: Interruption[]): void {
  backend().setItem(INTERRUPTIONS_KEY, JSON.stringify(list));
  dataVersion++;
}

const SOUNDSCAPES: readonly SoundscapeId[] = ["coffee", "dusk", "study"];

/**
 * Spec 011 F3 + 012 — load prefs defensively. Junk/unknown values are dropped
 * field-by-field and fall back to defaults (NF4): a bad soundscape → null, a
 * bad duration → default, etc. `durations` is stored in ms (matches
 * `machine.Durations`); a partial object from an older install is preserved
 * key-by-key with defaults filling the gaps.
 */
export function loadPrefs(): Prefs {
  const out = defaultPrefs();
  try {
    const raw = backend().getItem(PREFS_KEY);
    const p = raw ? (JSON.parse(raw) as Partial<Prefs> | null) : null;
    if (!p) return out;

    const scape = p.soundscape;
    if (typeof scape === "string" && (SOUNDSCAPES as readonly string[]).includes(scape)) {
      out.soundscape = scape as SoundscapeId;
    }

    // Durations — each key clamped into its allowed range; junk key → default.
    if (p.durations && typeof p.durations === "object") {
      for (const key of ["focusMs", "breakMs", "longBreakMs"] as const) {
        const v = (p.durations as Partial<Durations>)[key];
        if (typeof v === "number" && Number.isFinite(v)) {
          out.durations![key] = clampDurationMs(v, key);
        }
      }
    }

    if (typeof p.longBreakEvery === "number" && Number.isFinite(p.longBreakEvery)) {
      out.longBreakEvery = Math.min(LONG_BREAK_EVERY_MAX, Math.max(LONG_BREAK_EVERY_MIN, Math.round(p.longBreakEvery)));
    }
    if (typeof p.autoPause === "boolean") out.autoPause = p.autoPause;
    if (typeof p.scapeVolume === "number" && Number.isFinite(p.scapeVolume)) {
      out.scapeVolume = Math.min(1, Math.max(0, p.scapeVolume));
    }
    return out;
  } catch {
    return out;
  }
}

export function savePrefs(prefs: Prefs): void {
  backend().setItem(PREFS_KEY, JSON.stringify(prefs));
  for (const l of prefsListeners) l(prefs);
}

// Live-switch (spec 011 D3 amendment): the soundscape toggle must apply
// instantly, even mid-interval, so savePrefs broadcasts to subscribers. The
// timer hook subscribes and re-evaluates the bed on change.
type PrefsListener = (prefs: Prefs) => void;
const prefsListeners = new Set<PrefsListener>();

export function onPrefsChange(listener: PrefsListener): () => void {
  prefsListeners.add(listener);
  return () => {
    prefsListeners.delete(listener);
  };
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

// Spec 010 F5 — day-keyed. The cache is read for *today's* key only; a leftover
// value from another day must not surface as today's recap.
export function saveRecapCache(cache: RecapCache): void {
  backend().setItem(RECAP_KEY, JSON.stringify(cache));
}

/** Junk in → null out (same defensive posture as loadCoachCache). */
export function loadRecapCache(): RecapCache | null {
  try {
    const raw = backend().getItem(RECAP_KEY);
    const c = raw ? (JSON.parse(raw) as Partial<RecapCache> | null) : null;
    if (!c) return null;
    if (typeof c.date !== "string" || typeof c.generatedAt !== "number" || typeof c.recap !== "string" || !c.recap) {
      return null;
    }
    return { date: c.date, generatedAt: c.generatedAt, recap: c.recap };
  } catch {
    return null;
  }
}

export function __clearMemoryForTests(): void {
  memory = {};
}
