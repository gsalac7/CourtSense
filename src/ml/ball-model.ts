// Pure helpers for the WASB ball-tracking model (no browser APIs, so they're unit-tested).
// Model: 3 consecutive RGB frames at 512×288 in → 3 ball heatmaps out (see tools/export_wasb_onnx.py).

export const WASB_WIDTH = 512;
export const WASB_HEIGHT = 288;
export const WASB_FRAMES = 3;

const MEAN = [0.485, 0.456, 0.406] as const;
const STD = [0.229, 0.224, 0.225] as const;

/** Pack 3 RGBA frames (w×h) into the model's [9, h, w] float input, ImageNet-normalised. */
export function framesToTensor(frames: (Uint8ClampedArray | Uint8Array)[], width: number, height: number): Float32Array {
  if (frames.length !== WASB_FRAMES) throw new Error(`Expected ${WASB_FRAMES} frames, got ${frames.length}`);
  const plane = width * height;
  const out = new Float32Array(WASB_FRAMES * 3 * plane);
  frames.forEach((rgba, f) => {
    if (rgba.length < plane * 4) throw new Error(`Frame ${f} is too small for ${width}×${height}`);
    for (let c = 0; c < 3; c++) {
      const base = (f * 3 + c) * plane;
      const mean = MEAN[c]!;
      const std = STD[c]!;
      for (let i = 0; i < plane; i++) out[base + i] = (rgba[i * 4 + c]! / 255 - mean) / std;
    }
  });
  return out;
}

export interface BallPeak {
  x: number;
  y: number;
  score: number;
}

/** Strongest heatmap pixel for one of the 3 output frames, or null if below threshold. */
export function findBallPeak(heatmaps: Float32Array, width: number, height: number, frame: number, threshold = 0.5): BallPeak | null {
  const plane = width * height;
  const base = frame * plane;
  let best = -Infinity;
  let bestIndex = -1;
  for (let i = 0; i < plane; i++) {
    const v = heatmaps[base + i]!;
    if (v > best) {
      best = v;
      bestIndex = i;
    }
  }
  if (bestIndex < 0 || best < threshold) return null;
  return { x: bestIndex % width, y: Math.floor(bestIndex / width), score: best };
}
