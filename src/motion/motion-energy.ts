// On-court motion from low-resolution frame differences.
//
// Energy = fraction of (masked) pixels that changed by more than a threshold,
// after removing any whole-frame brightness shift (clouds, auto-exposure).

export interface MotionSample {
  time: number;
  /** 0–1 fraction of pixels that changed. */
  energy: number;
}

const DEFAULT_THRESHOLD = 20;

/** BT.709 luma from RGBA pixels. */
export function rgbaToGray(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number): Uint8Array {
  const n = width * height;
  const out = new Uint8Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    out[i] = Math.round(0.2126 * rgba[p]! + 0.7152 * rgba[p + 1]! + 0.0722 * rgba[p + 2]!);
  }
  return out;
}

export function motionEnergy(
  prev: Uint8Array,
  curr: Uint8Array,
  width: number,
  height: number,
  mask?: Uint8Array,
  threshold = DEFAULT_THRESHOLD,
): number {
  const n = width * height;
  let sum = 0;
  let count = 0;
  for (let i = 0; i < n; i++) {
    if (mask && !mask[i]) continue;
    sum += curr[i]! - prev[i]!;
    count++;
  }
  if (count === 0) return 0;
  const shift = sum / count;

  let changed = 0;
  for (let i = 0; i < n; i++) {
    if (mask && !mask[i]) continue;
    if (Math.abs(curr[i]! - prev[i]! - shift) > threshold) changed++;
  }
  return changed / count;
}

/** Feed grayscale frames in order; get a motion sample for each frame after the first. */
export class MotionTracker {
  private prev: Uint8Array | null = null;
  private readonly out: MotionSample[] = [];

  constructor(
    private readonly width: number,
    private readonly height: number,
    private readonly mask?: Uint8Array,
    private readonly threshold = DEFAULT_THRESHOLD,
  ) {}

  push(gray: Uint8Array, time: number): MotionSample | null {
    const prev = this.prev;
    this.prev = gray;
    if (!prev) return null;
    const sample = { time, energy: motionEnergy(prev, gray, this.width, this.height, this.mask, this.threshold) };
    this.out.push(sample);
    return sample;
  }

  samples(): MotionSample[] {
    return this.out.slice();
  }
}

/** Centred moving average; the window shrinks at the edges. */
export function smoothSeries(values: number[], radius: number): number[] {
  if (radius <= 0) return values.slice();
  const out = new Array<number>(values.length);
  for (let i = 0; i < values.length; i++) {
    const lo = Math.max(0, i - radius);
    const hi = Math.min(values.length - 1, i + radius);
    let s = 0;
    for (let j = lo; j <= hi; j++) s += values[j]!;
    out[i] = s / (hi - lo + 1);
  }
  return out;
}
