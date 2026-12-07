// Finds racket/bounce "pock" sounds in an audio track.
//
// Approach: strong high-pass filter (removes wind, traffic, kick drums), short-window
// energy in dB, compare against a slowly-adapting background level, and keep only
// sharp attacks. Streaming, so a 2-hour track never has to sit in memory.

export interface Hit {
  /** Seconds from the start of the audio. */
  time: number;
  /** 0–1; how far above the background the hit stood out. */
  confidence: number;
}

export interface HitDetectorOptions {
  /** High-pass cutoff in Hz. Pocks are bright; rumble and thumps are not. */
  highPassHz?: number;
  /** Energy frame length in seconds. */
  frameSeconds?: number;
  /** dB above background needed to count as a hit. */
  thresholdDb?: number;
  /** dB jump over the previous ~10 ms needed (rejects slow swells). */
  attackDb?: number;
  /** Two hits closer than this are merged. */
  minSpacingSeconds?: number;
  /** How quickly the background level adapts. */
  backgroundSeconds?: number;
}

const DEFAULTS: Required<HitDetectorOptions> = {
  highPassHz: 1500,
  frameSeconds: 0.005,
  thresholdDb: 10,
  attackDb: 6,
  minSpacingSeconds: 0.25,
  backgroundSeconds: 0.5,
};

/** RBJ biquad high-pass (Butterworth Q). */
class HighPass {
  private b0: number; private b1: number; private b2: number; private a1: number; private a2: number;
  private x1 = 0; private x2 = 0; private y1 = 0; private y2 = 0;

  constructor(cutoffHz: number, sampleRate: number) {
    const w0 = (2 * Math.PI * cutoffHz) / sampleRate;
    const alpha = Math.sin(w0) / (2 * Math.SQRT1_2);
    const cos = Math.cos(w0);
    const a0 = 1 + alpha;
    this.b0 = (1 + cos) / 2 / a0;
    this.b1 = -(1 + cos) / a0;
    this.b2 = (1 + cos) / 2 / a0;
    this.a1 = (-2 * cos) / a0;
    this.a2 = (1 - alpha) / a0;
  }

  process(x: number): number {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1; this.x1 = x;
    this.y2 = this.y1; this.y1 = y;
    return y;
  }
}

export class HitDetector {
  private readonly opts: Required<HitDetectorOptions>;
  private readonly frameLen: number;
  private readonly filters: HighPass[];
  private readonly hits: Hit[] = [];

  private frameIndex = 0;
  private acc = 0;
  private accCount = 0;
  private background: number | null = null;
  private readonly recentDb: number[] = []; // last few frame levels for the attack test
  private readonly warmup: number[] = []; // first frames, to seed the background robustly

  // Candidate hit being tracked (we keep the strongest frame within a short window).
  private candidate: { frame: number; odf: number } | null = null;
  private lastHitFrame = -Infinity;

  constructor(private readonly sampleRate: number, options: HitDetectorOptions = {}) {
    this.opts = { ...DEFAULTS, ...options };
    this.frameLen = Math.max(1, Math.round(this.opts.frameSeconds * sampleRate));
    // Two cascaded biquads = 4th-order high-pass (~24 dB/octave).
    this.filters = [new HighPass(this.opts.highPassHz, sampleRate), new HighPass(this.opts.highPassHz, sampleRate)];
  }

  /** Feed the next chunk of mono samples. */
  push(samples: Float32Array): void {
    const [f1, f2] = this.filters as [HighPass, HighPass];
    for (let i = 0; i < samples.length; i++) {
      const y = f2.process(f1.process(samples[i]!));
      this.acc += y * y;
      if (++this.accCount === this.frameLen) {
        this.onFrame(10 * Math.log10(this.acc / this.frameLen + 1e-12));
        this.acc = 0;
        this.accCount = 0;
      }
    }
  }

  /** Flush and return all hits found, in time order. */
  finish(): Hit[] {
    this.emitCandidate();
    return this.hits.slice();
  }

  private onFrame(db: number): void {
    const frame = this.frameIndex++;
    const framesPerSecond = 1 / this.opts.frameSeconds;

    // Seed the background from the median of the first 0.2 s.
    if (this.background === null) {
      this.warmup.push(db);
      if (this.warmup.length >= Math.round(0.2 * framesPerSecond)) {
        const sorted = [...this.warmup].sort((a, b) => a - b);
        this.background = sorted[Math.floor(sorted.length / 2)]!;
      }
      this.pushRecent(db);
      return;
    }

    const odf = db - this.background;
    const prev = this.recentDb[0] ?? db; // level ~2 frames ago
    const sharp = db - prev >= this.opts.attackDb;

    // Candidate tracking: keep the strongest frame within 30 ms of the first trigger.
    const windowFrames = Math.max(1, Math.round(0.03 * framesPerSecond));
    if (this.candidate && frame - this.candidate.frame > windowFrames) this.emitCandidate();

    const spacingFrames = this.opts.minSpacingSeconds * framesPerSecond;
    if (odf >= this.opts.thresholdDb && frame - this.lastHitFrame >= spacingFrames) {
      if (!this.candidate && sharp) this.candidate = { frame, odf };
      else if (this.candidate && odf > this.candidate.odf) this.candidate.odf = odf;
    }

    // Background follows quiet frames quickly, loud frames very slowly (hits don't drag it up).
    const alpha = 1 / (this.opts.backgroundSeconds * framesPerSecond);
    const rate = db < this.background + 6 ? alpha : alpha * 0.05;
    this.background += rate * (db - this.background);

    this.pushRecent(db);
  }

  private pushRecent(db: number): void {
    this.recentDb.push(db);
    if (this.recentDb.length > 2) this.recentDb.shift();
  }

  private emitCandidate(): void {
    if (!this.candidate) return;
    const { frame, odf } = this.candidate;
    const time = (frame + 0.5) * (this.frameLen / this.sampleRate);
    const confidence = Math.min(1, Math.max(0.05, (odf - this.opts.thresholdDb) / 30 + 0.3));
    this.hits.push({ time, confidence });
    this.lastHitFrame = frame;
    this.candidate = null;
  }
}

/** Convenience wrapper for a whole buffer (tests, short clips). */
export function detectHits(samples: Float32Array, sampleRate: number, options?: HitDetectorOptions): Hit[] {
  const d = new HitDetector(sampleRate, options);
  d.push(samples);
  return d.finish();
}
