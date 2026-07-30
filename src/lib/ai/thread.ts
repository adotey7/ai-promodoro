// The conversational planner thread (spec 004) — pure module, zero network.
//
// Transcript lives in component state (D5); this module owns everything
// testable about it: entry shapes, wire serialization (NF2 trim), estimate→
// minutes math (D2), and which proposal is currently applicable (D3).

import type { TaskListState } from "@/lib/tasks/model";
import type { Task } from "@/lib/tasks/model";

export type ThreadEntry =
  | { role: "user"; text: string }
  | { role: "assistant"; kind: "message"; text: string }
  | { role: "assistant"; kind: "proposal"; text: string; tasks: Task[] };

/** NF2 — never send an unbounded transcript; the plan snapshot carries durable context. */
export const MAX_TRANSCRIPT_MESSAGES = 20;

/** The API wire shape for one turn. */
export interface ApiMessage {
  role: "user" | "assistant";
  content: string;
}

/** Serialize an entry for the wire; proposals keep their task list visible to the model. */
export function toApiMessage(entry: ThreadEntry): ApiMessage {
  if (entry.role === "user") return { role: "user", content: entry.text };
  if (entry.kind === "message") return { role: "assistant", content: entry.text };
  const lines = entry.tasks.map((t, i) => `${i + 1}. ${t.title} (${t.estPomodoros} 🍅)`);
  return { role: "assistant", content: `${entry.text}\n${lines.join("\n")}` };
}

/** Last MAX_TRANSCRIPT_MESSAGES turns as wire messages. */
export function toApiMessages(entries: ThreadEntry[]): ApiMessage[] {
  return entries.slice(-MAX_TRANSCRIPT_MESSAGES).map(toApiMessage);
}

/** F2 — current plan snapshot appended to every request. */
export interface PlanSnapshot {
  goal: string;
  tasks: { title: string; estPomodoros: number; donePomodoros: number; done: boolean }[];
  activeTaskId: string | null;
}

export function planSnapshot(state: TaskListState): PlanSnapshot {
  return {
    goal: state.goal,
    tasks: state.tasks.map((t) => ({
      title: t.title,
      estPomodoros: t.estPomodoros,
      donePomodoros: t.donePomodoros,
      done: t.done,
    })),
    activeTaskId: state.activeTaskId,
  };
}

/** D2 — per-task time on proposal cards: est × configured focus minutes. */
export function estimateMinutes(estPomodoros: number, focusMinutes: number): number {
  return estPomodoros * focusMinutes;
}

/** Total minutes across a proposed plan. */
export function totalMinutes(tasks: Pick<Task, "estPomodoros">[], focusMinutes: number): number {
  return tasks.reduce((sum, t) => sum + estimateMinutes(t.estPomodoros, focusMinutes), 0);
}

/**
 * D3 — index of the latest proposal entry, or -1 when none. Only this entry's
 * "apply plan" button is live; all older cards render as superseded.
 */
export function latestProposalIndex(entries: ThreadEntry[]): number {
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i];
    if (e.role === "assistant" && e.kind === "proposal") return i;
  }
  return -1;
}