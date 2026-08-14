// POST /api/recap — spec 010 F3/F4. Turns the client-computed single-day
// aggregates (never raw logs — NF2) into one honest end-of-day paragraph. Same
// resilience contract as /api/coach; output is re-validated through parseRecap
// before replying. The ≥1-interval honesty gate (D3/D4) lives client-side.

import { createDeepSeek } from "@ai-sdk/deepseek";
import { Output } from "ai";
import { parseRecap, recapSchema } from "@/lib/ai/parser";
import { dayStatsSchema } from "@/lib/recap/stats";
import { guardRequest } from "@/lib/guard";
import { streamObjectResponse } from "@/lib/ai/stream";

export const maxDuration = 45;

const SYSTEM = `You are a focus journal inside a pomodoro app. You receive the user's day-of-focus aggregates as json and reply with one honest paragraph about how today went.

Rules:
- Write ≤ ~200 words, a single reflective paragraph. No greetings, no headers, no markdown, no bullet points.
- You MUST ground the recap in at least 2 real numbers from the payload (e.g. focus minutes, pomodoros, longest focus, best window, break minutes). Cite them naturally.
- Be concrete and honest: name what actually happened today. Do not invent data, and never speculate about causes you can't see.
- End with the single most useful thought for tomorrow — one sentence, not a list.
- If a stat is zero or missing, ignore it rather than fabricating.`;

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
  const stats = dayStatsSchema.safeParse((body as { stats?: unknown })?.stats);
  if (!stats.success) return jsonError(400, "bad_request");

  // Finding 1: stream the structured reply instead of buffering the whole object.
  return streamObjectResponse(
    {
      model: deepseek("deepseek-chat"),
      output: Output.object({ schema: recapSchema, name: "day_recap" }),
      system: SYSTEM,
      prompt: `My day stats as json:\n${JSON.stringify(stats.data)}\nReply with the recap as json now.`,
      temperature: 0.6,
      abortSignal: AbortSignal.timeout(30_000),
    },
    // Second gate — same pure parser the client contract is tested against.
    (object) => ({ recap: parseRecap(object) }),
  );
}
