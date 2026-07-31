// The AI breakdown contract (spec 002) — pure module, zero network (NF5).
//
// Two representations of the AI's reply:
//   - the wire shape the model is asked to fill (breakdownSchema) — a zod
//     discriminated union over `kind`, directly usable by generateObject;
//   - the app shape parseBreakdown() returns: questions, or fully-normalized
//     Task[] (ids assigned, titles trimmed, estimates clamped per D3).
//
// Anything off-contract throws ParserError (typed, test list #3).

import { z } from "zod";
import type { Task } from "@/lib/tasks/model";

export class ParserError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ParserError";
  }
}

const apiTask = z.object({
  title: z.string(),
  estPomodoros: z.number(),
});

export const taskListSchema = z.object({
  kind: z.literal("tasks"),
  tasks: z.array(apiTask).min(1).max(8),
});

export const questionsSchema = z.object({
  kind: z.literal("questions"),
  questions: z.array(z.string()).min(1).max(3),
});

export const breakdownSchema = z.discriminatedUnion("kind", [taskListSchema, questionsSchema]);

export type BreakdownResult =
  | { kind: "questions"; questions: string[] }
  | { kind: "tasks"; tasks: Task[] };

/** D3: whole pomodoros, 1–4. Non-finite input is off-contract, not clampable. */
function clampEstimate(n: number): number {
  if (!Number.isFinite(n)) throw new ParserError("estPomodoros must be a finite number");
  return Math.min(4, Math.max(1, Math.round(n)));
}

export function parseBreakdown(raw: unknown): BreakdownResult {
  const r = breakdownSchema.safeParse(raw);
  if (!r.success) throw new ParserError("AI reply does not match the breakdown contract");
  if (r.data.kind === "questions") return { kind: "questions", questions: r.data.questions };
  const tasks: Task[] = r.data.tasks.map((t) => {
    const title = t.title.trim();
    if (!title) throw new ParserError("task titles must be non-empty");
    return {
      id: crypto.randomUUID(),
      title,
      estPomodoros: clampEstimate(t.estPomodoros),
      donePomodoros: 0,
      done: false,
    };
  });
  return { kind: "tasks", tasks };
}

// --- Coach insights (spec 003 F4) --------------------------------------------

export interface Insight {
  title: string;
  detail: string;
}

export const insightSchema = z.object({
  kind: z.literal("insights"),
  insights: z
    .array(z.object({ title: z.string(), detail: z.string() }))
    .min(1)
    .max(6),
});

export const MAX_INSIGHTS = 3; // D6: one habit change at a time

export function parseInsights(raw: unknown): Insight[] {
  const r = insightSchema.safeParse(raw);
  if (!r.success) throw new ParserError("AI reply does not match the insights contract");
  const insights: Insight[] = [];
  for (const i of r.data.insights) {
    const title = i.title.trim();
    const detail = i.detail.trim();
    if (!title || !detail) throw new ParserError("insights must have non-empty title and detail");
    insights.push({ title, detail });
  }
  if (insights.length === 0) throw new ParserError("insights list must be non-empty");
  return insights.slice(0, MAX_INSIGHTS);
}

// --- End-of-day recap (spec 010 F3) ------------------------------------------
//
// A single honest paragraph ≤ ~200 words. Wire shape is { recap }. The recap is
// the one place where prose is the product — so the contract only bounds length
// and non-emptiness; the honesty gate is the prompt itself (F4).

export const recapSchema = z.object({
  recap: z.string().min(1).max(1200),
});

export function parseRecap(raw: unknown): string {
  const r = recapSchema.safeParse(raw);
  if (!r.success) throw new ParserError("AI reply does not match the recap contract");
  const recap = r.data.recap.trim();
  if (!recap) throw new ParserError("recap must be non-empty");
  return recap;
}

// --- Conversational planner (spec 004 F3) ------------------------------------
//
// One AI turn is either conversation or a proposal. Wire shape is a
// discriminated union over `kind`; parseChatReply() normalizes proposals into
// Task[] exactly like parseBreakdown (trim, clamp, ids per D3).

export type ChatReply =
  | { kind: "message"; text: string }
  | { kind: "proposal"; text: string; tasks: Task[] };

export const chatReplySchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("message"), text: z.string().min(1).max(1200) }),
  z.object({
    kind: z.literal("proposal"),
    text: z.string().min(1).max(1200),
    tasks: z.array(apiTask).min(1).max(8),
  }),
]);

export function parseChatReply(raw: unknown): ChatReply {
  const r = chatReplySchema.safeParse(raw);
  if (!r.success) throw new ParserError("AI reply does not match the chat contract");
  if (r.data.kind === "message") {
    const text = r.data.text.trim();
    if (!text) throw new ParserError("chat message text must be non-empty");
    return { kind: "message", text };
  }
  const tasks: Task[] = r.data.tasks.map((t) => {
    const title = t.title.trim();
    if (!title) throw new ParserError("task titles must be non-empty");
    return {
      id: crypto.randomUUID(),
      title,
      estPomodoros: clampEstimate(t.estPomodoros),
      donePomodoros: 0,
      done: false,
    };
  });
  return { kind: "proposal", text: r.data.text.trim(), tasks };
}
