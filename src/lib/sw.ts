// spec 007 F3/F4 — safe client→SW bridge for the SW-held completion cue.
// Every call is a guarded no-op when the SW isn't available (F6/N4): absence,
// registration errors, and postMessage failures are all silent.

import { cueText } from "@/lib/cue";
import type { Phase } from "@/lib/timer/machine";

export interface SwScheduleMessage {
  action: "schedule";
  endsAt: number;
  title: string;
  body: string;
}

export interface SwCancelMessage {
  action: "cancel";
  endsAt?: number; // omitted → cancel everything pending (spec 007 F4)
}

// F1: registration. Guards: absent API → no-op; errors are swallowed (F6).
export async function registerSw(): Promise<void> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  try {
    await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
  } catch {
    // absence is graceful (F6)
  }
}

/** F3: arm the SW to notify when a running interval ends. */
export function swScheduleCue(phase: Phase, endsAt: number): void {
  const { title, body } = cueText(phase); // single source of copy (spec 005 F3)
  postToSw({ action: "schedule", endsAt, title, body });
}

/** F4: clear the SW cue for a completed/abandoned interval (all if endsAt omitted). */
export function swCancelCue(endsAt?: number): void {
  postToSw({ action: "cancel", ...(endsAt != null ? { endsAt } : {}) });
}

function postToSw(msg: SwScheduleMessage | SwCancelMessage): void {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  try {
    // `ready` queues the message until an active worker exists — registration
    // happens on load, so a timer started moments later is still held (D4).
    void navigator.serviceWorker.ready
      .then((reg) => reg.active?.postMessage(msg))
      .catch(() => {});
  } catch {
    // no-op
  }
}
