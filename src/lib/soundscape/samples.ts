// Spec 011 — pure lofi sample synthesis (no browser API). Split from
// engine.ts so a Web Worker can import it and render the ~640k-sample loop off
// the main thread (Finding 5). `engine.ts` re-exports these for compatibility.

export type SoundscapeId = "coffee" | "dusk" | "study";

export const SOUNDSCAPE_IDS: readonly SoundscapeId[] = ["coffee", "dusk", "study"];

/** One lofi bed — a warm chord pad + vinyl crackle, parameterized per mood. */
export interface LofiBed {
  /** Chord voicings as MIDI note numbers, one array per chord. */
  chords: number[][];
  /** Whole 4/4 bars each chord is held before the next. */
  barsPerChord: number;
  /** Tempo in BPM. */
  tempo: number;
  /** One-pole lowpass coefficient (0..1) — lower = darker/warmer. */
  lowpass: number;
  /** Tape-wow detune depth in cents (0 = none). */
  wobbleCents: number;
  /** Average vinyl pops per second (0 = none). */
  cracklePerSec: number;
  /** Swell cycles over one loop — an integer keeps the wrap seamless. */
  swellCycles: number;
}

export const BEDS: Record<SoundscapeId, LofiBed> = {
  coffee: {
    // Warm two-chord vamp: Cmaj7 → Am7, each held two bars.
    chords: [
      [48, 55, 59, 64], // Cmaj7 — C3 G3 B3 E4
      [45, 52, 57, 60], // Am7 — A2 E3 A3 C4
    ],
    barsPerChord: 2,
    tempo: 72,
    lowpass: 0.35,
    wobbleCents: 4,
    cracklePerSec: 6,
    swellCycles: 1,
  },
  dusk: {
    // Darker four-chord descent: Fmaj7 → Em7 → Dm7 → C7, one bar each.
    chords: [
      [41, 48, 52, 57], // Fmaj7 — F2 C3 E3 A3
      [40, 47, 52, 55], // Em7 — E2 B2 E3 G3
      [38, 45, 50, 53], // Dm7 — D2 A2 D3 F3
      [48, 52, 55, 58], // C7 — C3 E3 G3 Bb3
    ],
    barsPerChord: 1,
    tempo: 62,
    lowpass: 0.25,
    wobbleCents: 6,
    cracklePerSec: 10,
    swellCycles: 2,
  },
  study: {
    // Brighter ii–V–I–vi: Dm7 → G7 → Cmaj7 → Am7.
    chords: [
      [50, 53, 57, 60], // Dm7 — D3 F3 A3 C4
      [43, 47, 50, 53], // G7 — G2 B2 D3 F3
      [48, 52, 55, 59], // Cmaj7 — C3 E3 G3 B3
      [45, 52, 57, 60], // Am7 — A2 E3 A3 C4
    ],
    barsPerChord: 1,
    tempo: 80,
    lowpass: 0.45,
    wobbleCents: 3,
    cracklePerSec: 6,
    swellCycles: 2,
  },
};

/** F1 — the musical loop length for a bed (bars × 4 beats ÷ tempo). */
export function scapeLoopSeconds(id: SoundscapeId): number {
  const bed = BEDS[id];
  return (bed.chords.length * bed.barsPerChord * 4 * 60) / bed.tempo;
}

/**
 * F1 — one seamless loop of synthesized lofi: a slow chord pad whose tones are
 * phase-locked to the loop rate (every partial completes a whole number of
 * cycles per loop → no wrap click), under a sparse vinyl-crackle layer that is
 * seam-faded at both ends. `length` should be `scapeLoopSeconds(id) ×
 * sampleRate` so the chords tile the loop exactly and the wrap lands on the
 * release of the final chord (≈ silence).
 */
export function generateScapeSamples(id: SoundscapeId, length: number, sampleRate: number): Float32Array {
  const bed = BEDS[id];
  const data = new Float32Array(length);
  const loopDur = length / sampleRate;
  const beat = 60 / bed.tempo;
  const chordDur = beat * 4 * bed.barsPerChord;
  const midiFreq = (m: number) => 440 * 2 ** ((m - 69) / 12);
  // Root + octave + fifth: warmth and air without a wobbly sawtooth edge.
  const partials: Array<[number, number]> = [
    [1, 1],
    [2, 0.4],
    [1.5, 0.25],
  ];

  // Phase-lock every tone (including partials) to the loop rate.
  const toneFreq = new Map<string, number>();
  const tonePhase = new Map<string, number>();
  for (const chord of bed.chords) {
    for (const m of chord) {
      for (const [partial] of partials) {
        const key = `${m}:${partial}`;
        if (!toneFreq.has(key)) {
          const cycles = Math.max(1, Math.round(midiFreq(m) * partial * loopDur));
          toneFreq.set(key, cycles / loopDur);
          tonePhase.set(key, Math.random() * 2 * Math.PI);
        }
      }
    }
  }

  // Chord pad — each note swells in/out at its chord's edges, so chord changes
  // (and the loop wrap, since chords tile the loop exactly) land near silence.
  for (let ci = 0; ci < bed.chords.length; ci++) {
    const start = ci * chordDur;
    const end = start + chordDur;
    const i0 = Math.floor(start * sampleRate);
    const i1 = Math.min(Math.floor(end * sampleRate), length);
    for (const m of bed.chords[ci]) {
      const amp = 1 / Math.sqrt(bed.chords[ci].length); // balance chord sizes
      for (const [partial, gain] of partials) {
        const key = `${m}:${partial}`;
        const f = toneFreq.get(key)!;
        const phase = tonePhase.get(key)!;
        for (let i = i0; i < i1; i++) {
          const t = i / sampleRate;
          const attack = Math.min(1, (t - start) / 0.12);
          const release = Math.min(1, (end - t) / 0.18);
          data[i] += amp * gain * Math.min(attack, release) * Math.sin(2 * Math.PI * f * t + phase);
        }
      }
    }
  }

  // Warm one-pole lowpass — darker beds use a lower coefficient.
  let low = 0;
  for (let i = 0; i < length; i++) {
    low += bed.lowpass * (data[i] - low);
    data[i] = low;
  }

  // Normalize every bed to the same peak loudness, then add a slow amplitude
  // swell (integer swell cycles per loop → seamless wrap).
  let peak = 0;
  for (let i = 0; i < length; i++) peak = Math.max(peak, Math.abs(data[i]));
  const norm = peak > 0 ? 0.7 / peak : 1;
  const swellHz = bed.swellCycles / loopDur;
  for (let i = 0; i < length; i++) {
    data[i] = data[i] * norm * (0.7 + 0.3 * Math.sin(2 * Math.PI * swellHz * (i / sampleRate)));
  }

  // Sparse vinyl crackle on top.
  crackle(bed, data, length, sampleRate);
  return data;
}

/**
 * F1 — sparse vinyl pops: a decaying first-difference of white noise (≈ bright
 * tick), triggered a few times per second. Seam-faded over 50ms so the loop
 * wrap lands on silence.
 */
function crackle(bed: LofiBed, data: Float32Array, length: number, sampleRate: number): void {
  const seam = Math.min(Math.floor((sampleRate * 50) / 1000), Math.floor(length / 2));
  let pop = 0; // samples left in the current pop
  let env = 0;
  let last = 0;
  for (let i = 0; i < length; i++) {
    if (pop <= 0) {
      if (Math.random() < bed.cracklePerSec / sampleRate) {
        env = (0.4 + 0.6 * Math.random()) * 0.05;
        pop = Math.floor(((1 + Math.random() * 3) * sampleRate) / 1000); // 1–4 ms
      }
    } else {
      pop--;
    }
    const n = Math.random() * 2 - 1;
    const d = n - last; // first-difference → high-ish tick
    last = n;
    data[i] += env * d;
    env *= 0.8;
    if (i < seam) data[i] *= i / seam;
    if (i >= length - seam) data[i] *= (length - 1 - i) / seam;
  }
}
