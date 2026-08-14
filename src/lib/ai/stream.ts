// Server-side SSE streaming for structured AI output (Finding 1).
//
// `generateObject` buffers the whole object before replying; this helper swaps
// it for `streamText` + `Output.object` and streams the result as a tiny
// text/event-stream protocol so the client can show progressive output instead
// of a static "thinking" spinner.
//
// Wire protocol (one JSON object per `data:` frame):
//   { type: "delta", text }   raw model text as it is produced
//   { type: "result", data }  the server-normalized object (parseX already ran)
//   { type: "error",  code }  the terminal error, as an AI error code
//
// The stream is always emitted with HTTP 200; terminal failures arrive as an
// `error` frame so the client can distinguish them from the pre-stream JSON
// envelopes (`ai_not_configured`, `bad_request`, `ai_gate_required`,
// `ai_limited`) that still use `Response.json`.

import { NoObjectGeneratedError, Output, streamText } from "ai";
import type { LanguageModel, ModelMessage } from "ai";
import { ParserError } from "@/lib/ai/parser";

export interface StreamObjectParams {
  model: LanguageModel;
  output: Output.Output;
  system: string;
  temperature: number;
  abortSignal: AbortSignal;
  prompt?: string;
  messages?: ModelMessage[];
}

const encoder = new TextEncoder();

function frame(payload: unknown): Uint8Array {
  return encoder.encode(`data: ${JSON.stringify(payload)}\n\n`);
}

/** Map a thrown stream error to the shared AI error code contract. */
export function aiErrorCode(err: unknown): string {
  if (err instanceof NoObjectGeneratedError || err instanceof ParserError) {
    return "ai_off_contract";
  }
  if (err instanceof Error && err.name === "AbortError") return "ai_timeout";
  return "ai_unavailable";
}

/**
 * Run a structured `streamText` call and pipe it into an SSE `Response`.
 * `encode` runs server-side on the completed object (the same second gate the
 * routes already applied before streaming) so the client only ever sees
 * normalized output.
 */
export function streamObjectResponse(
  params: StreamObjectParams,
  encode: (object: unknown) => unknown,
): Response {
  const { model, output, system, temperature, abortSignal, prompt, messages } = params;

  // `streamText` types `prompt` and `messages` as a mutually-exclusive union,
  // so build the call per branch instead of spreading one optional field.
  const result =
    messages !== undefined
      ? streamText({ model, output, system, messages, temperature, abortSignal })
      : streamText({ model, output, system, prompt: prompt ?? "", temperature, abortSignal });

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for await (const part of result.stream) {
          if (part.type === "text-delta") {
            controller.enqueue(frame({ type: "delta", text: part.text }));
          } else if (part.type === "error") {
            controller.enqueue(frame({ type: "error", code: aiErrorCode(part.error) }));
            controller.close();
            return;
          } else if (part.type === "abort") {
            controller.enqueue(frame({ type: "error", code: "ai_timeout" }));
            controller.close();
            return;
          }
        }
        const object = await result.output;
        controller.enqueue(frame({ type: "result", data: encode(object) }));
        controller.close();
      } catch (err) {
        try {
          controller.enqueue(frame({ type: "error", code: aiErrorCode(err) }));
        } catch {
          // stream already closed - nothing more to do
        }
        try {
          controller.close();
        } catch {
          // ignore
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
