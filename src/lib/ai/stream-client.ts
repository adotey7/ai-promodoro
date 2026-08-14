// Client-side reader for the AI SSE stream (Finding 1). Mirrors the wire
// protocol in ./stream.ts. Kept free of any `ai` import so it never drags the
// SDK into the client bundle.

export class StreamError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.name = "StreamError";
    this.code = code;
  }
}

interface StreamFrame {
  type: "delta" | "result" | "error";
  text?: string;
  data?: unknown;
  code?: string;
}

/**
 * Consume a `text/event-stream` response, invoking `onDelta` for each raw text
 * frame and resolving with the `result` payload once the stream completes.
 * Throws `StreamError(code)` on an error frame or a truncated stream.
 */
export async function readStreamedObject<T>(res: Response, onDelta?: (text: string) => void): Promise<T> {
  if (!res.body) throw new StreamError("ai_unavailable");
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let sep: number;
    while ((sep = buffer.indexOf("\n\n")) !== -1) {
      const raw = buffer.slice(0, sep);
      buffer = buffer.slice(sep + 2);
      const line = raw.split("\n").find((l) => l.startsWith("data: "));
      if (!line) continue;
      let frame: StreamFrame;
      try {
        frame = JSON.parse(line.slice(6)) as StreamFrame;
      } catch {
        continue;
      }
      if (frame.type === "delta") {
        if (typeof frame.text === "string") onDelta?.(frame.text);
      } else if (frame.type === "result") {
        return frame.data as T;
      } else if (frame.type === "error") {
        throw new StreamError(typeof frame.code === "string" ? frame.code : "ai_unavailable");
      }
    }
  }

  throw new StreamError("ai_unavailable");
}
