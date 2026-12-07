// Synthetic audio for tests. Deterministic: uses a seeded PRNG so tests never flake.

export function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function silence(seconds: number, sampleRate: number): Float32Array {
  return new Float32Array(Math.round(seconds * sampleRate));
}

/** Broadband background hiss. */
export function addNoise(buf: Float32Array, amplitude: number, seed = 1): Float32Array {
  const rand = seededRandom(seed);
  for (let i = 0; i < buf.length; i++) buf[i]! += (rand() * 2 - 1) * amplitude;
  return buf;
}

/** A racket/bounce-like "pock": short, bright, fast-decaying burst. */
export function addPock(buf: Float32Array, sampleRate: number, atSeconds: number, amplitude = 0.5, seed = 7): Float32Array {
  const rand = seededRandom(seed + Math.round(atSeconds * 1000));
  const start = Math.round(atSeconds * sampleRate);
  const len = Math.round(0.06 * sampleRate);
  const tau = 0.008 * sampleRate;
  for (let i = 0; i < len && start + i < buf.length; i++) {
    const env = Math.exp(-i / tau);
    const t = i / sampleRate;
    const tone = Math.sin(2 * Math.PI * 1800 * t) * 0.5 + Math.sin(2 * Math.PI * 3100 * t) * 0.3 + (rand() * 2 - 1) * 0.4;
    buf[start + i]! += amplitude * env * tone;
  }
  return buf;
}

/** Low-frequency wind/traffic rumble with slow swells. */
export function addRumble(buf: Float32Array, sampleRate: number, amplitude = 0.3, seed = 3): Float32Array {
  const rand = seededRandom(seed);
  let lp = 0;
  const a = Math.exp((-2 * Math.PI * 60) / sampleRate); // ~60 Hz low-pass on noise
  for (let i = 0; i < buf.length; i++) {
    lp = a * lp + (1 - a) * (rand() * 2 - 1);
    const swell = 0.6 + 0.4 * Math.sin((2 * Math.PI * 0.3 * i) / sampleRate);
    buf[i]! += amplitude * 8 * lp * swell;
  }
  return buf;
}

/** A steady kick-drum beat (low thumps), like music from a nearby speaker. */
export function addKickBeat(buf: Float32Array, sampleRate: number, intervalSeconds: number, amplitude = 0.6): Float32Array {
  const len = Math.round(0.15 * sampleRate);
  const tau = 0.05 * sampleRate;
  for (let t0 = 0.25; t0 < buf.length / sampleRate; t0 += intervalSeconds) {
    const start = Math.round(t0 * sampleRate);
    for (let i = 0; i < len && start + i < buf.length; i++) {
      const f = 55 + 40 * Math.exp(-i / (0.02 * sampleRate)); // pitch drop like a kick
      buf[start + i]! += amplitude * Math.exp(-i / tau) * Math.sin((2 * Math.PI * f * i) / sampleRate);
    }
  }
  return buf;
}
