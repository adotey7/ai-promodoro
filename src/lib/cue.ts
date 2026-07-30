// Session cues (spec 005) — a synthesized chime and a notification when an
// interval completes. Import-time I/O: none. Every browser API is guarded so
// import and calls are safe in node/SSR, and the timer is never blocked.

import type { Phase } from "@/lib/timer/machine";

// --- Copy (spec 005 F3) ---

export function cueText(finished: Phase): { title: string; body: string } {
  switch (finished) {
    case "focus":
      return { title: "focus done", body: "break time — step away, breathe" };
    case "break":
      return { title: "break over", body: "back to focus" };
    case "long-break":
      return { title: "long break over", body: "fresh cycle — back to focus" };
  }
}

// --- Chime (F1/F2) ---

let ctx: AudioContext | null = null;

// D2/N2: must be called from a user gesture (the start button) — this is what
// unlocks the AudioContext under autoplay policy. Absent API: silent no-op.
export function unlockAudio(): void {
  if (typeof window === "undefined") return;
  const AC =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return;
  try {
    ctx = ctx ?? new AC();
    if (ctx.state === "suspended") void ctx.resume();
  } catch {
    // audio is a nicety, never a blocker
  }
}

// D1: two-note sine chime (~550ms envelope), no asset files. No-op unless the
// context exists and is running — i.e. a gesture preceded it.
export function chime(): void {
  if (!ctx || ctx.state !== "running") return;
  try {
    const t0 = ctx.currentTime;
    const gain = ctx.createGain();
    gain.connect(ctx.destination);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(0.15, t0 + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.55);
    for (const [i, freq] of [880, 660].entries()) {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.value = freq;
      osc.connect(gain);
      osc.start(t0 + i * 0.18);
      osc.stop(t0 + i * 0.18 + 0.3);
    }
  } catch {
    // audio is a nicety, never a blocker
  }
}

// --- Notification (F3/F4) ---

let permissionAsked = false;

// F4: once per session, only from a gesture, only when undecided (D2).
export function requestNotifyPermission(): void {
  if (permissionAsked) return;
  if (typeof window === "undefined" || !("Notification" in window)) return;
  if (Notification.permission !== "default") return;
  permissionAsked = true;
  try {
    void Notification.requestPermission();
  } catch {
    permissionAsked = false; // API exists but errored — allow a future retry
  }
}

// F3: fire only when granted; no API or any other state → silent no-op.
export function notifyCompletion(finished: Phase): void {
  if (typeof window === "undefined" || !("Notification" in window)) return;
  if (Notification.permission !== "granted") return;
  try {
    const { title, body } = cueText(finished);
    new Notification(title, { body, tag: "ai-pomodoro-cue" }); // tag: replace, don't stack
  } catch {
    // some platforms throw despite granted — swallow
  }
}
