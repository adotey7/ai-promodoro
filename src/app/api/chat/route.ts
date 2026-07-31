// POST /api/chat — spec 004 F2/F3. One planner turn: full transcript (client-
// trimmed to MAX_TRANSCRIPT_MESSAGES) + current plan snapshot in, a
// message-or-proposal reply out. Same resilience contract as /api/breakdown;
// output is re-validated through parseChatReply before replying.

import { createDeepSeek } from "@ai-sdk/deepseek";
import { generateObject, NoObjectGeneratedError } from "ai";
import { chatReplySchema, parseChatReply, ParserError } from "@/lib/ai/parser";
import { guardRequest } from "@/lib/guard";
import { z } from "zod";

export const maxDuration = 45;

const SYSTEM = `You are the planning partner inside a pomodoro app. The user describes goals in conversation; you turn them into pomodoro task plans. Always reply with json matching the schema.

Rules:
- Two reply shapes: "message" (conversational text) or "proposal" (short text + tasks). When the goal is clear enough, PREFER proposing over asking — ask at most once.
- A proposal has 1–8 tasks, each an imperative action with estPomodoros 1–4 (1 = ~25 min). A single, focused activity is a valid one-task proposal — don't pad it.
- Think in pomodoros. Revise estimates honestly when the user pushes back ("that's bigger" → raise them, don't argue).
- The current plan snapshot is ground truth: reference its progress, never re-propose finished work, and treat "apply" as replacing the whole list.
- Conversational text ≤ 3 sentences, concrete, no filler, no markdown. Never invent deadlines or commitments the user didn't state.`;

const apiMessage = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().min(1).max(4000),
});

const requestSchema = z.object({
  messages: z.array(apiMessage).min(1).max(20),
  plan: z.object({
    goal: z.string(),
    tasks: z.array(
      z.object({
        title: z.string(),
        estPomodoros: z.number(),
        donePomodoros: z.number(),
        done: z.boolean(),
      }),
    ),
    activeTaskId: z.string().nullable(),
  }),
});

const deepseek = createDeepSeek({ apiKey: process.env.DEEPSEEK_API_KEY });

function jsonError(status: number, code: string) {
  return Response.json({ error: code }, { status });
}

export async function POST(req: Request) {
  if (!process.env.DEEPSEEK_API_KEY) return jsonError(503, "ai_not_configured");
  // Spec 006: Turnstile gate + per-IP daily budget (both env-guarded).
  // Body read overlaps the gate check — guard wins on denial, body is ignored.
  const [denied, body] = await Promise.all([
    guardRequest(req),
    req.json().catch(() => null),
  ]);
  if (denied) return denied;
  if (body === null) return jsonError(400, "bad_request");
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) return jsonError(400, "bad_request");

  try {
    const { object } = await generateObject({
      model: deepseek("deepseek-chat"),
      schema: chatReplySchema,
      system: SYSTEM,
      messages: [
        ...parsed.data.messages,
        // F2: the plan snapshot rides as the final user turn so the model
        // always answers against ground truth, as json.
        {
          role: "user" as const,
          content: `Current plan snapshot as json: ${JSON.stringify(parsed.data.plan)}. Reply to my last message as json.`,
        },
      ],
      temperature: 0.4,
      abortSignal: AbortSignal.timeout(30_000),
    });
    // Second gate — normalize (clamp estimates, assign ids) before the client sees it.
    return Response.json(parseChatReply(object));
  } catch (err) {
    // F3: anything off-contract (SDK validation failure or parser rejection)
    // is a retryable 422, not a provider outage.
    if (err instanceof ParserError || err instanceof NoObjectGeneratedError) {
      return jsonError(422, "ai_off_contract");
    }
    const aborted = err instanceof Error && err.name === "AbortError";
    return jsonError(aborted ? 504 : 502, aborted ? "ai_timeout" : "ai_unavailable");
  }
}
