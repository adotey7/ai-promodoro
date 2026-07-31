// Interruption logging (spec 008) — pure module. The coach needs to know *why*
// focus breaks, not just that it did. A distraction is captured with one tap
// (F1/F2) and written immediately via the storage seam (F3).

import { loadInterruptions, saveInterruptions } from "@/lib/storage";
import type { CompletedInterval } from "@/lib/timer/machine";

// D2: fixed six types over free text — a category pick is fast (a distraction
// mustn't cost focus time) and the AI is constrained to this exact set.
export const INTERRUPTION_TYPES = ["notifications", "social", "noise", "people", "hunger", "other"] as const;
export type InterruptionType = (typeof INTERRUPTION_TYPES)[number];

export interface Interruption {
  id: string;
  focusStartedAt: number; // the running interval's `intervalStartedAt` (F3)
  type: InterruptionType;
  atMs: number; // when the distraction was logged
}

/** F3: one quiet tap, written immediately — crash-safe, nothing lost on close. */
export function recordInterruption(type: InterruptionType, focusStartedAt: number, atMs: number): Interruption {
  const entry: Interruption = { id: crypto.randomUUID(), focusStartedAt, type, atMs };
  saveInterruptions([...loadInterruptionList(), entry]);
  return entry;
}

export function loadInterruptionList(): Interruption[] {
  return restoreInterruptions(loadInterruptions());
}

/** NF3: junk JSON → empty list, mirroring restoreTaskList / loadCoachCache. */
export function restoreInterruptions(raw: unknown): Interruption[] {
  if (!Array.isArray(raw)) return [];
  const out: Interruption[] = [];
  for (const i of raw as Partial<Interruption>[]) {
    if (
      typeof i?.id === "string" &&
      typeof i.focusStartedAt === "number" &&
      typeof i.type === "string" &&
      INTERRUPTION_TYPES.includes(i.type as InterruptionType) &&
      typeof i.atMs === "number"
    ) {
      out.push({ id: i.id, focusStartedAt: i.focusStartedAt, type: i.type as InterruptionType, atMs: i.atMs });
    }
  }
  return out;
}

/**
 * F4/D4: join interruptions to completed focus sessions by `startedAt`. Orphans
 * (abandoned/reset intervals) have no matching session and are ignored — no
 * deletion path needed (D3).
 */
export function withinFocus(interruptions: Interruption[], log: CompletedInterval[]): Interruption[] {
  const focusStarts = new Set(log.filter((e) => e.type === "focus").map((e) => e.startedAt));
  return interruptions.filter((i) => focusStarts.has(i.focusStartedAt));
}
