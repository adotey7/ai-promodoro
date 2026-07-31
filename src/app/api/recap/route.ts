// POST /api/recap — spec 010 F3/F4. Turns the client-computed single-day
// aggregates (never raw logs — NF2) into one honest end-of-day paragraph. Same
// resilience contract as /api/coach; output is re-validated through parseRecap
// before replying. The ≥1-interval honesty gate (D3/D4) lives client-side.

import { createDeepSeek } from "@ai-sdk/deepseek";
import { generateObject, NoObjectGeneratedError } from "ai";
import { parseRecap, ParserError, recapSchema } from "@/lib/ai/parser";
import { dayStatsSchema } from "@/lib/recap/stats";
import { guardRequest } from "@/lib/guard";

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

  try {
    const { object } = await generateObject({
      model: deepseek("deepseek-chat"),
      schema: recapSchema,
      system: SYSTEM,
      prompt: `My day stats as json:\n${JSON.stringify(stats.data)}\nReply with the recap as json now.`,
      temperature: 0.6,
      abortSignal: AbortSignal.timeout(30_000),
    });
    // Second gate — same pure parser the client contract is tested against.
    return Response.json({ recap: parseRecap(object) });
  } catch (err) {
    // Anything off-contract (SDK validation failure or parser rejection)
    // is a retryable 422, not a provider outage.
    if (err instanceof ParserError || err instanceof NoObjectGeneratedError) {
      return jsonError(422, "ai_off_contract");
    }
    const aborted = err instanceof Error && err.name === "AbortError";
    return jsonError(aborted ? 504 : 502, aborted ? "ai_timeout" : "ai_unavailable");
  }
}
