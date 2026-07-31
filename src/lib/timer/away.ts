// Spec 009 — auto-pause on hidden/idle. Pure logic: every decision derives
// from explicit timestamps and injected envs, so the hook wiring stays thin
// and this module is unit-testable in node. The machine (machine.ts) is never
// touched (NF1) — pausing is a hook-level concern.

import type { TimerState } from "./machine";

/** F1: grace before pausing once the tab is hidden (quick switches pass free). */
export const HIDDEN_GRACE_MS = 5_000;

/** F4: Idle Detection pause threshold — 60s of actual inactivity while visible. */
export const IDLE_PAUSE_MS = 60_000;

/**
 * Spec 012 F4 — the master auto-pause switch. `undefined` (fresh install,
 * spec 009 era) and `true` both mean enabled; only an explicit `false` turns
 * the whole feature off (hidden-grace + idle paths together, and Idle
 * Detection is never requested). Pure so the hook just reads prefs once.
 */
export function autoPauseEnabled(autoPause: boolean | undefined): boolean {
  return autoPause !== false;
}

/**
 * F1/D4: should the running focus interval be paused at this tick?
 * Requires running focus, a hidden-at timestamp, and grace elapsed. Any other
 * status (paused, idle) or phase (break) returns false — so once paused, this
 * stays false forever (pause is monotonic, D4; no auto-resume, D2).
 */
export function shouldPauseHidden(s: TimerState, now: number, hiddenAt: number | null): boolean {
  if (s.status !== "running" || s.phase !== "focus") return false;
  if (hiddenAt == null) return false;
  return now - hiddenAt >= HIDDEN_GRACE_MS;
}

/** The subset of IdleDetector we rely on — kept structural so tests can fake it. */
export interface IdleDetectorLike {
  userState: "active" | "idle" | undefined;
  addEventListener(type: "change", listener: () => void): void;
  removeEventListener(type: "change", listener: () => void): void;
  start(options: { threshold: number }): Promise<void>;
}

/** The browser surface Idle Detection needs (window / navigator.permissions). */
export interface IdleEnv {
  IdleDetector?: new () => IdleDetectorLike;
  permissions?: { query(opts: { name: "idle-detection" }): Promise<{ state: string }> };
}

/**
 * F4: wire up Idle Detection — pause after `thresholdMs` of inactivity.
 * Returns a stop handle, or null when absent / denied / failed. Fully
 * absent-safe: every failure is silent, exactly like the SW bridge (spec 007).
 */
export async function setupIdleDetection(
  env: IdleEnv,
  thresholdMs: number,
  onChange: (userState: "active" | "idle" | undefined) => void,
): Promise<{ stop: () => void } | null> {
  const Detector = env.IdleDetector;
  if (typeof Detector !== "function" || !env.permissions) return null;

  let granted = false;
  try {
    granted = (await env.permissions.query({ name: "idle-detection" })).state === "granted";
  } catch {
    return null;
  }
  if (!granted) return null;

  const detector = new Detector();
  const listener = () => onChange(detector.userState);
  detector.addEventListener("change", listener);
  try {
    await detector.start({ threshold: thresholdMs });
  } catch {
    return null;
  }
  return { stop: () => detector.removeEventListener("change", listener) };
}
