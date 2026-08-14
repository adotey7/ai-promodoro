// Spec 011 — ambient soundscapes, synthesized in code (zero assets, NF1).
// Three lofi beds share the single AudioContext that cue.ts owns (NF3):
// `coffee` (warm Cmaj7/Am7 vamp), `dusk` (darker F–E–D–C descent), `study`
// (brighter ii–V–I–vi). Each bed is a slow chord pad + vinyl crackle with a
// faint tape-wow, rendered as one seamless loop buffer.
//
// Design: pure helpers (shouldScapePlay, generateScapeSamples) are fully
// testable in node; the Web Audio wiring (startScape/stopScape) is a thin,
// fully-guarded layer on top of the shared context (NF4). Buffer *data* is
// generated once and cached per context sample-rate (F1); the playing node
// graph is created on start and released on stop.

import { getAudioContext } from "@/lib/cue";
import type { TimerState } from "@/lib/timer/machine";
import { BEDS, generateScapeSamples, scapeLoopSeconds, type SoundscapeId } from "./samples";

// Re-exported for compatibility: the pure synthesis moved to ./samples so a
// Web Worker can import it (Finding 5).
export { SOUNDSCAPE_IDS, generateScapeSamples, scapeLoopSeconds, type SoundscapeId } from "./samples";

/** F5 — fixed low level, −16 dBFS ≈ 0.158 (chime gain is untouched). */
const SCAPE_LEVEL = 0.15;

/** F4 — fade in/out time in ms. */
const FADE_MS = 600;

/** Spec 012 F5/D4 — 0–1 multiplier over SCAPE_LEVEL (default 1 = today's level). */
let volume = 1;

/** Spec 012 F5 — current volume multiplier (0–1), for UI sync. */
export function getScapeVolume(): number {
  return volume;
}

/**
 * Spec 012 F5 — set the soundscape volume live. Ramps the *playing* bed's gain
 * to `SCAPE_LEVEL × v` (≤ 300ms, NF5) and stores the level for the next
 * `startScape`. 0 → silent (selection kept). Never throws; out-of-range values
 * clamp to 0–1. The chime and timer are untouched.
 */
export function setScapeVolume(v: number): void {
  const next = Math.min(1, Math.max(0, Number.isFinite(v) ? v : 1));
  volume = next;
  const current = playing;
  if (!current) return;
  try {
    const target = SCAPE_LEVEL * next;
    const t0 = current.gain.context.currentTime;
    const g = current.gain.gain;
    g.cancelScheduledValues(t0);
    if (target <= 0) {
      // Ramp to silence (not 0 — exponentialRamp can't hit 0). Keeps the node
      // alive so a raise below ramps back up seamlessly.
      g.setValueAtTime(Math.max(g.value, 0.0001), t0);
      g.exponentialRampToValueAtTime(0.0001, t0 + 0.3);
    } else {
      g.setValueAtTime(Math.max(g.value, 0.0001), t0);
      g.exponentialRampToValueAtTime(target, t0 + 0.3);
    }
  } catch {
    // NF4 — volume is a layer, never a blocker
  }
}

// ---------------------------------------------------------------------------
// Pure logic (testable without any browser API)
// ---------------------------------------------------------------------------

/** F4 — the soundscape may only sound on *visible*, *running focus*. */
export function shouldScapePlay(s: TimerState, isHidden: boolean): boolean {
  return s.phase === "focus" && s.status === "running" && !isHidden;
}

// ---------------------------------------------------------------------------
// Web Audio wiring (guarded, absent-safe)
// ---------------------------------------------------------------------------

interface PlayingScape {
  id: SoundscapeId;
  src: AudioBufferSourceNode;
  gain: GainNode;
  /** Tape-wow LFO oscillator, stopped on fade-out. */
  wob?: { stop(): void };
}

let playing: PlayingScape | null = null;
/** F1 — one AudioBuffer per bed, cached by id + sample rate (generated once,
 * reused across switches). A Promise buffer means an off-thread render is
 * still in flight. */
interface CachedScape {
  buffer: AudioBuffer | Promise<AudioBuffer>;
  sampleRate: number;
}
let bufferCache: Partial<Record<SoundscapeId, CachedScape>> = {};
/** Monotonic token — invalidates in-flight off-thread renders on stop/switch. */
let genToken = 0;

/** Lazily-created sample-synthesis worker (null when unavailable, e.g. tests). */
let scapeWorker: Worker | null = null;

function getScapeWorker(): Worker | null {
  if (typeof Worker === "undefined") return null;
  if (!scapeWorker) {
    try {
      scapeWorker = new Worker(new URL("./samples.worker.ts", import.meta.url));
    } catch {
      return null;
    }
  }
  return scapeWorker;
}

function renderSamplesOffThread(
  worker: Worker,
  id: SoundscapeId,
  length: number,
  sampleRate: number,
): Promise<Float32Array> {
  return new Promise((resolve, reject) => {
    const onMessage = (e: MessageEvent<Float32Array>) => {
      worker.removeEventListener("message", onMessage);
      worker.removeEventListener("error", onError);
      resolve(e.data);
    };
    const onError = (err: ErrorEvent) => {
      worker.removeEventListener("message", onMessage);
      worker.removeEventListener("error", onError);
      reject(err);
    };
    worker.addEventListener("message", onMessage);
    worker.addEventListener("error", onError);
    worker.postMessage({ id, length, sampleRate });
  });
}

/** Build the playing graph (source → gain → destination, ± tape-wow) for a bed. */
function attachAndStart(ctx: AudioContext, id: SoundscapeId, buffer: AudioBuffer): void {
  try {
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    const gain = ctx.createGain();
    gain.connect(ctx.destination);
    const t0 = ctx.currentTime;
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(SCAPE_LEVEL * volume, t0 + FADE_MS / 1000);
    src.connect(gain);
    let wob: { stop(): void } | undefined;
    if (BEDS[id].wobbleCents > 0) {
      // Tape-wow: a slow LFO on the source's detune for a few cents of wander.
      const osc = ctx.createOscillator();
      osc.frequency.value = 0.13;
      const wg = ctx.createGain();
      wg.gain.value = BEDS[id].wobbleCents;
      osc.connect(wg);
      wg.connect(src.detune);
      osc.start(t0);
      wob = osc;
    }
    src.start();
    playing = { id, src, gain, wob };
  } catch {
    playing = null; // NF4 — sound is a layer, never a blocker
  }
}

/**
 * F2/F4 — start (or switch to) a soundscape. `null` means "silent" → stops.
 * Idempotent: already playing this scape → no-op. Fades in over FADE_MS.
 * The ~640k-sample loop is synthesized off the main thread (Web Worker) when
 * available, falling back to synchronous generation otherwise (Finding 5).
 */
export function startScape(id: SoundscapeId | null): void {
  if (id === null) {
    stopScape();
    return;
  }
  if (playing?.id === id) return;
  stopScape(); // fade out the old bed before switching (bumps genToken)

  const ctx = getAudioContext();
  if (!ctx) return; // never unlocked / unavailable — silent
  const token = ++genToken;

  const cached = bufferCache[id];
  if (cached && cached.sampleRate === ctx.sampleRate) {
    if (cached.buffer instanceof Promise) {
      cached.buffer.then((b) => {
        if (token === genToken) attachAndStart(ctx, id, b);
      }).catch(() => {
        // In-flight render failed — forget it so the next start retries (sync).
        if (bufferCache[id] === cached) delete bufferCache[id];
      });
    } else {
      attachAndStart(ctx, id, cached.buffer);
    }
    return;
  }

  const sampleRate = ctx.sampleRate;
  const length = Math.floor(scapeLoopSeconds(id) * sampleRate);
  const worker = getScapeWorker();

  if (worker) {
    // Off-thread: synthesize in the worker, then copy (memcpy) into a buffer.
    const pending = renderSamplesOffThread(worker, id, length, sampleRate).then((samples) => {
      const buffer = ctx.createBuffer(1, samples.length, sampleRate);
      buffer.getChannelData(0).set(samples);
      return buffer;
    });
    bufferCache[id] = { buffer: pending, sampleRate };
    pending.then((b) => {
      // Upgrade the cached entry from its in-flight promise to the resolved buffer.
      if (bufferCache[id]?.buffer === pending) {
        bufferCache[id] = { buffer: b, sampleRate };
      }
      if (token === genToken) attachAndStart(ctx, id, b);
    }).catch(() => {
      // Worker failed — clear the entry and the worker so the next startScape
      // falls back to synchronous generation.
      if (bufferCache[id]?.buffer === pending) delete bufferCache[id];
      if (scapeWorker === worker) scapeWorker = null;
    });
    return;
  }

  // Sync fallback — no Worker (tests / legacy): render inline as before.
  const buffer = ctx.createBuffer(1, length, sampleRate);
  buffer.getChannelData(0).set(generateScapeSamples(id, length, sampleRate));
  bufferCache[id] = { buffer, sampleRate };
  attachAndStart(ctx, id, buffer);
}

/**
 * F4 — fade the bed out (FADE_MS) and release the graph. Idempotent: no-op
 * when nothing is playing.
 */
export function stopScape(): void {
  genToken++; // invalidate any in-flight off-thread render
  const current = playing;
  if (!current) return;
  playing = null; // idempotent from here on
  try {
    current.wob?.stop();
    const t0 = current.gain.context.currentTime;
    current.gain.gain.cancelScheduledValues(t0);
    current.gain.gain.setValueAtTime(current.gain.gain.value, t0);
    current.gain.gain.exponentialRampToValueAtTime(0.0001, t0 + FADE_MS / 1000);
    current.src.stop(t0 + FADE_MS / 1000 + 0.02);
    current.src.onended = () => {
      try {
        current.src.disconnect();
        current.gain.disconnect();
      } catch {
        // already released
      }
    };
  } catch {
    // already released / never started
  }
}

/** Test hook — forget the cached beds and playing graph (no-op when untouched). */
export function __resetSoundscapeForTests(): void {
  playing = null;
  bufferCache = {};
  genToken = 0;
  volume = 1; // spec 012 F5 — fresh baseline per test
}
