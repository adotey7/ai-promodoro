// Spec 011 — engine tests: pure predicate (#4), seamless samples (#3), shared
// context + start/stop wiring (#2), idempotent stop. Regression: cue.test.ts
// and the machine suite stay green (V5).

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getAudioContext } from "@/lib/cue";
import { DEFAULT_DURATIONS, initialState, pause, start } from "@/lib/timer/machine";
import {
  __resetSoundscapeForTests,
  generateScapeSamples,
  getScapeVolume,
  scapeLoopSeconds,
  setScapeVolume,
  shouldScapePlay,
  startScape,
  stopScape,
  type SoundscapeId,
} from "./engine";

// --- Fake Web Audio (structural enough for wiring assertions) ---

class FakeParam {
  value = 0;
  events: Array<{ type: "set" | "exp" | "cancel"; time: number; value?: number }> = [];
  setValueAtTime(v: number, t: number) {
    this.value = v;
    this.events.push({ type: "set", time: t, value: v });
  }
  exponentialRampToValueAtTime(v: number, t: number) {
    this.value = v;
    this.events.push({ type: "exp", time: t, value: v });
  }
  cancelScheduledValues(t: number) {
    this.events.push({ type: "cancel", time: t });
  }
}

class FakeGain {
  gain = new FakeParam();
  context = { currentTime: 0 };
  connect() {}
  disconnect() {}
}

class FakeSource {
  buffer: unknown = null;
  loop = false;
  onended: (() => void) | null = null;
  stopAt: number | null = null;
  startCalls = 0;
  detune = new FakeParam(); // tape-wow LFO lands here
  connect() {}
  disconnect() {}
  start() {
    this.startCalls += 1;
  }
  stop(t?: number) {
    this.stopAt = t ?? 0;
  }
}

const createdSources: FakeSource[] = [];
let createdGains: FakeGain[] = [];
const createdOscs: Array<{ frequency: FakeParam; stopCalls: number; connect(): void; start(): void; stop(): void }> = [];

class FakeBuffer {
  readonly channels: number;
  readonly length: number;
  readonly sampleRate: number;
  constructor(channels: number, length: number, sampleRate: number) {
    this.channels = channels;
    this.length = length;
    this.sampleRate = sampleRate;
  }
  getChannelData(): Float32Array {
    return new Float32Array(this.length);
  }
}

class FakeAudioContext {
  sampleRate = 48_000;
  currentTime = 0;
  destination = {};
  state: AudioContextState = "running";
  resume = vi.fn();
  createGain() {
    const g = new FakeGain();
    createdGains.push(g);
    return g;
  }
  createBuffer(channels: number, length: number, sampleRate: number) {
    return new FakeBuffer(channels, length, sampleRate);
  }
  createBufferSource() {
    const s = new FakeSource();
    createdSources.push(s);
    return s;
  }
  createOscillator() {
    const o = { frequency: new FakeParam(), stopCalls: 0, connect() {}, start() {}, stop() { this.stopCalls += 1; } };
    createdOscs.push(o);
    return o;
  }
}

function stubAudio(): void {
  vi.stubGlobal("window", globalThis);
  vi.stubGlobal("AudioContext", FakeAudioContext);
  vi.stubGlobal("webkitAudioContext", undefined);
}

beforeEach(() => {
  createdSources.length = 0;
  createdGains = [];
  createdOscs.length = 0;
  __resetSoundscapeForTests();
});

afterEach(() => vi.unstubAllGlobals());

// --- #4: pure predicate — scape only on visible, running focus ---

describe("shouldScapePlay (F4 state machine)", () => {
  const running = start(initialState(), 0, DEFAULT_DURATIONS);
  const runningBreak = start({ ...initialState(), phase: "break" }, 0, DEFAULT_DURATIONS);
  const paused = pause(running, 10_000);

  it("plays only on visible running focus", () => {
    expect(shouldScapePlay(running, false)).toBe(true);
    expect(shouldScapePlay(running, true)).toBe(false); // hidden (spec 005 F5)
    expect(shouldScapePlay(runningBreak, false)).toBe(false); // never during breaks
    expect(shouldScapePlay(paused, false)).toBe(false); // pause fades out
    expect(shouldScapePlay(initialState(), false)).toBe(false); // idle
  });
});

// --- #3: seamless loop generation ---

describe("generateScapeSamples (F1)", () => {
  it("produces the requested length and lands on silence at the seam", () => {
    const sr = 48_000;
    for (const id of ["coffee", "dusk", "study"] as const) {
      const len = Math.floor(scapeLoopSeconds(id) * sr);
      const data = generateScapeSamples(id, len, sr);
      expect(data.length).toBe(len);
      // The loop rim is the tail of the last chord's release + crackle seam-fade.
      const rim = sr * 0.25;
      expect(Math.abs(data[data.length - 1])).toBeLessThan(0.01); // release ≈ silence
      expect(Math.max(...data.slice(0, Math.min(10, len)))).toBeLessThan(0.01); // near-zero start
      expect(Math.abs(data[rim])).toBeGreaterThan(1e-3); // interior is not silent
    }
  });

  it("generates audibly distinct beds (different loop lengths + brightness)", () => {
    const sr = 8_000; // small buffer is plenty for comparison
    const make = (id: SoundscapeId) => {
      const len = Math.floor(scapeLoopSeconds(id) * sr);
      return generateScapeSamples(id, len, sr);
    };
    const coffee = make("coffee");
    const dusk = make("dusk");
    const study = make("study");
    const energy = (d: Float32Array) => d.reduce((a, v) => a + v * v, 0);
    // The three beds carry real signal (chord pads are never silence)…
    expect([coffee, dusk, study].every((d) => energy(d) > 0.1)).toBe(true);

    // …tile at different loop lengths (different bar counts / tempos)…
    const lens = new Set(["coffee", "dusk", "study"].map((id) => scapeLoopSeconds(id as SoundscapeId)));
    expect(lens.size).toBe(3);

    // …and differ in spectral brightness (mean |slope| ≈ centroid): dusk's pad
    // sits lowest (F2 root, darkest lowpass) so it is clearly the darkest bed.
    // Pads are deterministic, so these are stable regression signals (crackle
    // energy is ~100× below the pad).
    const brightness = (d: Float32Array) => {
      let sum = 0;
      for (let i = 1; i < d.length; i++) sum += Math.abs(d[i] - d[i - 1]);
      return sum / d.length;
    };
    const b = { coffee: brightness(coffee), dusk: brightness(dusk), study: brightness(study) };
    expect(new Set([b.coffee, b.dusk, b.study]).size).toBe(3); // no two beds are identical
    expect(b.dusk).toBeLessThan(b.coffee); // darkest bed
    expect(b.dusk).toBeLessThan(b.study); // darkest bed
  });
});

// --- #2: shared context + start/stop wiring ---

describe("engine wiring (F2/F4)", () => {
  it("getAudioContext is the single instance shared with chime", () => {
    stubAudio();
    const first = getAudioContext();
    const second = getAudioContext();
    expect(first).toBe(second); // one context, ever (NF3)
    expect(first).toBeInstanceOf(FakeAudioContext);
  });

  it("startScape builds a looping graph with a ≤600ms fade-in; same-id start is a no-op", () => {
    stubAudio();
    startScape("coffee");
    expect(createdSources).toHaveLength(1);
    const src = createdSources[0];
    expect(src.loop).toBe(true);
    expect(src.buffer).toBeInstanceOf(FakeBuffer);
    expect(src.startCalls).toBe(1);
    const gain = createdGains[0];
    expect(gain.gain.events[0]).toMatchObject({ type: "set", time: 0, value: 0.0001 });
    expect(gain.gain.events[1]).toMatchObject({ type: "exp", time: 0.6, value: 0.15 }); // 600ms, −16dB

    startScape("coffee"); // idempotent — no second graph
    expect(createdSources).toHaveLength(1);
    expect(createdGains).toHaveLength(2); // master gain + wobble LFO gain
  });

  it("attaches a slow tape-wow LFO to the playing source", () => {
    stubAudio();
    startScape("coffee");
    expect(createdOscs).toHaveLength(1); // wobble LFO
    expect(createdOscs[0].frequency.value).toBe(0.13); // very slow
  });

  it("stopScape fades out (≤600ms), releases the graph, and is idempotent", () => {
    stubAudio();
    startScape("dusk");
    const src = createdSources[0];
    const gain = createdGains[0];
    stopScape();
    expect(gain.gain.events).toContainEqual(expect.objectContaining({ type: "exp", time: 0.6, value: 0.0001 }));
    expect(src.stopAt).toBe(0.62); // stopped just after the fade completes
    expect(src.onended).toBeTypeOf("function"); // graph released on ended
    expect(createdOscs[0].stopCalls).toBe(1); // wobble LFO stops with the bed

    expect(() => stopScape()).not.toThrow(); // idempotent
    expect(src.stopAt).toBe(0.62); // never double-stopped
  });

  it("switching scapes stops the old bed and starts the new one", () => {
    stubAudio();
    startScape("coffee");
    startScape("study");
    expect(createdSources).toHaveLength(2);
    expect(createdGains).toHaveLength(4); // master + wobble gain per bed
    expect(createdSources[0].stopAt).toBe(0.62); // old bed scheduled to stop
    expect(createdSources[1].startCalls).toBe(1); // new bed started
  });

  it("null start (mute) stops any playing bed; absent API is a silent no-op", () => {
    stubAudio();
    startScape("coffee");
    startScape(null); // F3 prefs off → instant stop
    expect(createdSources[0].stopAt).toBe(0.62);

    vi.unstubAllGlobals(); // node: no window, no AudioContext
    __resetSoundscapeForTests();
    expect(() => startScape("coffee")).not.toThrow(); // NF4 — silent
    expect(() => stopScape()).not.toThrow();
  });

  it("stop is a no-op when nothing is playing", () => {
    expect(() => stopScape()).not.toThrow();
  });

  // --- spec 012 test #4: setScapeVolume ---

  it("setScapeVolume ramps the playing gain ≤ 300ms and persists for the next start", () => {
    stubAudio();
    startScape("coffee");
    const gain = createdGains[0];

    setScapeVolume(0.5);
    // fade-in was 0.15; ramp now targets 0.075 within 300ms
    const last = gain.gain.events[gain.gain.events.length - 1];
    expect(last).toMatchObject({ type: "exp", time: 0.3, value: 0.075 });

    // next startScape honors the new level (gains: master, wobble per bed)
    stopScape();
    startScape("coffee");
    const g2 = createdGains[2]; // second bed's master gain
    const fade = g2.gain.events[1];
    expect(fade).toMatchObject({ type: "exp", time: 0.6, value: 0.075 });

    expect(getScapeVolume()).toBe(0.5);
  });

  it("setScapeVolume 0 is silent (keeps the selection) and clamps bad input", () => {
    stubAudio();
    startScape("dusk");
    const gain = createdGains[0];
    setScapeVolume(0);
    const last = gain.gain.events[gain.gain.events.length - 1];
    expect(last).toMatchObject({ type: "exp", time: 0.3, value: 0.0001 }); // ramp to silence
    expect(getScapeVolume()).toBe(0);

    setScapeVolume(1.5);
    expect(getScapeVolume()).toBe(1);
    setScapeVolume(-3);
    expect(getScapeVolume()).toBe(0);
    setScapeVolume(Number.NaN);
    expect(getScapeVolume()).toBe(1); // NF5 — bad value falls back to 1
  });

  it("setScapeVolume is a silent no-op when nothing plays and never throws", () => {
    expect(() => setScapeVolume(0.4)).not.toThrow();
    expect(getScapeVolume()).toBe(0.4);
  });
});
