// POST /api/breakdown — spec 002. The only network boundary AI output crosses.
// Contract: { questions } XOR { tasks } replies; everything is re-validated
// server-side through parseBreakdown before reaching the client (NF3).

import { createDeepSeek } from "@ai-sdk/deepseek";
import { generateObject } from "ai";
import { breakdownSchema, parseBreakdown, ParserError } from "@/lib/ai/parser";
import { guardRequest } from "@/lib/guard";

export const maxDuration = 45; // platform ceiling; our own abort fires first (NF4)

const SYSTEM = `You are a pomodoro task-breakdown assistant. Philosophy: momentum beats completeness — a mediocre list started today beats a perfect plan tomorrow.

Rules:
- Reply with EITHER clarifying questions OR a task breakdown, never both.
- Ask questions only if the goal is too vague to act on — at most 3, each answerable in one sentence.
- Otherwise emit 1–8 tasks the user can literally start in the next minute. Each starts with a verb, fits the scope of ONE sitting, and has estPomodoros as a whole number 1–4 (a task bigger than 4 must be split instead). A single, focused goal is a valid one-task breakdown — don't pad it.
- When the user has answered questions, always emit the breakdown — never ask more questions.`;

// Official provider (baseURL defaults to https://api.deepseek.com).
// DeepSeek has no native json_schema mode — in auto mode the SDK injects the
// schema into the system message, which works cleanly against the live API.
const deepseek = createDeepSeek({ apiKey: process.env.DEEPSEEK_API_KEY });

type Mode = "interview" | "final";

function jsonError(status: number, code: string) {
  return Response.json({ error: code }, { status });
}

export async function POST(req: Request) {
  // NF1: never confirm/deny keys loudly — a missing key is a config error, not a hint.
  if (!process.env.DEEPSEEK_API_KEY) return jsonError(503, "ai_not_configured");
  // Spec 006: Turnstile gate + per-IP daily budget (both env-guarded).
  // Body read overlaps the gate check — guard wins on denial, body is ignored.
  const [denied, body] = await Promise.all([
    guardRequest(req),
    req.json().catch(() => null),
  ]);
  if (denied) return denied;
  if (body === null) return jsonError(400, "bad_request");

  const goal = typeof body.goal === "string" ? body.goal.trim() : "";
  if (!goal || goal.length > 500) return jsonError(400, "bad_request");
  const mode: Mode = body.mode === "final" ? "final" : "interview";

  // D1: after answers, the model MUST break down — the interview is single-round.
  const prompt =
    mode === "final"
      ? `Goal: ${goal}\nMy answers: ${typeof body.answers === "string" ? body.answers.slice(0, 1000) : "(skipped)"}\nEmit the task breakdown now.`
      : `Goal: ${goal}`;

  try {
    const { object } = await generateObject({
      model: deepseek("deepseek-chat"),
      schema: breakdownSchema,
      system: SYSTEM,
      prompt,
      temperature: 0.3,
      abortSignal: AbortSignal.timeout(30_000), // NF4
    });
    // Second gate: even a schema-conforming SDK result gets normalized + clamped
    // through the same pure parser the client contract is tested against.
    return Response.json(parseBreakdown(object));
  } catch (err) {
    if (err instanceof ParserError) return jsonError(422, "ai_off_contract");
    const aborted = err instanceof Error && err.name === "AbortError";
    return jsonError(aborted ? 504 : 502, aborted ? "ai_timeout" : "ai_unavailable");
  }
}
