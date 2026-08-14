// Spec 011 / Finding 5 — render the lofi loop off the main thread. This worker
// receives a bed id + buffer size, synthesizes the Float32Array, and transfers
// it back (zero-copy). Kept dependency-free so bundling is trivial.

import { generateScapeSamples, type SoundscapeId } from "./samples";

interface ScapeRequest {
  id: SoundscapeId;
  length: number;
  sampleRate: number;
}

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<ScapeRequest>) => void) | null;
  postMessage(data: Float32Array, transfer: Transferable[]): void;
};

scope.onmessage = (e: MessageEvent<ScapeRequest>) => {
  const { id, length, sampleRate } = e.data;
  const samples = generateScapeSamples(id, length, sampleRate);
  scope.postMessage(samples, [samples.buffer]);
};
