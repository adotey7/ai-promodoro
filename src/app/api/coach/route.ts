// POST /api/coach — spec 003 F4. Turns client-computed aggregates (never raw
// session logs — D2) into 2–3 habit suggestions. Same resilience contract as
// /api/breakdown; output is re-validated through parseInsights before replying.

import { createDeepSeek } from "@ai-sdk/deepseek";
import { generateObject } from "ai";
import { insightSchema, parseInsights, ParserError } from "@/lib/ai/parser";
import { coachStatsSchema } from "@/lib/coach/stats";
import { guardRequest } from "@/lib/guard";

export const maxDuration = 45;

const SYSTEM = `You are a focus coach inside a pomodoro app. You receive the user's aggregated focus statistics as json and reply with json insights.

Rules:
- Emit 2–3 insights. Each: title ≤ 6 words, detail 1–2 sentences.
- Every detail MUST cite the user's actual numbers — never give advice that could apply to a stranger.
- Be concrete and honest: praise what works, name the single highest-leverage change first.
- Never invent data. If a stat is zero or missing, ignore it rather than speculating.
- No greetings, no encouragement filler, no markdown.

Distraction advice (spec 008 F6) — the only two honest gates:
- Only discuss interruptions when allTimeFocusSessions >= 5 AND interruptions7d >= 3. Below either threshold, never claim anything about the user's distractions.
- Interruption types are a FIXED set: notifications, social, noise, people, hunger, other. Never invent or rename a type.
- When the gates pass, ground distraction insights in interruptions7d, interruptionsPerFocusSession, and topInterruptionType — e.g. "social hit you 3× this week — try a phone-off first pomodoro".`;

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
  const stats = coachStatsSchema.safeParse((body as { stats?: unknown })?.stats);
  if (!stats.success) return jsonError(400, "bad_request");

  try {
    const { object } = await generateObject({
      model: deepseek("deepseek-chat"),
      schema: insightSchema,
      system: SYSTEM,
      prompt: `My focus stats as json:\n${JSON.stringify(stats.data)}\nReply with json insights now.`,
      temperature: 0.4,
      abortSignal: AbortSignal.timeout(30_000),
    });
    // Second gate — same pure parser the client contract is tested against.
    return Response.json({ kind: "insights", insights: parseInsights(object) });
  } catch (err) {
    if (err instanceof ParserError) return jsonError(422, "ai_off_contract");
    const aborted = err instanceof Error && err.name === "AbortError";
    return jsonError(aborted ? 504 : 502, aborted ? "ai_timeout" : "ai_unavailable");
  }
}
