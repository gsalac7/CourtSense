// Spike F — how fast does the WASB ball tracker run in this browser (GPU vs CPU)?
// Optionally runs it on 3 real frames from the picked video and reports where it sees the ball.

import * as ort from 'onnxruntime-web/webgpu';
import ortMjsUrl from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url';
import ortWasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url';
import { ALL_FORMATS, BlobSource, CanvasSink, Input } from 'mediabunny';
import { WASB_FRAMES, WASB_HEIGHT, WASB_WIDTH, findBallPeak, framesToTensor, type BallPeak } from './ball-model';

export type Provider = 'webgpu' | 'wasm';
/** fp32 = full precision (5.2 MB); fp16 = half precision (2.6 MB), faster on GPUs that support it. */
export type Precision = 'fp32' | 'fp16';

export interface BallSpeedResult {
  provider: Provider;
  precision: Precision;
  loadMs: number;
  firstRunMs: number;
  avgMs: number;
  p95Ms: number;
  /** Model runs per second (each run covers 3 video frames). */
  runsPerSecond: number;
  /** Video frames tracked per second (gate: ≥ 25 on Mac). */
  framesPerSecond: number;
  runs: number;
  /** GPU only: largest heatmap difference vs the full-precision CPU reference on the same input (should be < 0.02). */
  gpuVsCpuMaxDiff?: number;
  /** Strongest ball candidate in each of the 3 real frames (if frames were given); score < 0.5 means "probably no ball". */
  peaks?: (BallPeak | null)[];
}

ort.env.wasm.wasmPaths = { mjs: new URL(ortMjsUrl, location.href), wasm: new URL(ortWasmUrl, location.href) };
// GitHub Pages can't send the cross-origin-isolation headers threads need; keep the CPU path single-threaded.
ort.env.wasm.numThreads = 1;

const MODEL_URLS: Record<Precision, string> = {
  fp32: `${import.meta.env.BASE_URL}models/wasb_tennis.onnx`,
  fp16: `${import.meta.env.BASE_URL}models/wasb_tennis_fp16.onnx`,
};

function createSession(provider: Provider, precision: Precision) {
  // WebGPU's default NHWC layout gives wrong heatmaps for this model (checked against PyTorch and the
  // CPU backend on 2026-12-06, onnxruntime-web 1.31.1); NCHW matches.
  const ep = provider === 'webgpu' ? { name: 'webgpu', preferredLayout: 'NCHW' as const } : 'wasm';
  return ort.InferenceSession.create(MODEL_URLS[precision], { executionProviders: [ep] });
}

/** Largest difference between GPU heatmaps and the full-precision CPU reference for the same input. */
async function gpuVsCpuDifference(feeds: Record<string, ort.Tensor>, gpuHeat: Float32Array): Promise<number> {
  const cpu = await createSession('wasm', 'fp32');
  try {
    const out = await cpu.run(feeds);
    const cpuHeat = (await out.heatmaps!.getData()) as Float32Array;
    let max = 0;
    for (let i = 0; i < cpuHeat.length; i++) max = Math.max(max, Math.abs(cpuHeat[i]! - gpuHeat[i]!));
    return max;
  } finally {
    await cpu.release();
  }
}

export async function runBallSpeedTest(
  provider: Provider,
  runs = 20,
  realFrames?: Uint8ClampedArray[],
  precision: Precision = 'fp32',
): Promise<BallSpeedResult> {
  const t0 = performance.now();
  const session = await createSession(provider, precision);
  const loadMs = performance.now() - t0;

  try {
    const shape = [1, WASB_FRAMES * 3, WASB_HEIGHT, WASB_WIDTH];
    const input = realFrames
      ? framesToTensor(realFrames, WASB_WIDTH, WASB_HEIGHT)
      : Float32Array.from({ length: shape.reduce((a, b) => a * b) }, () => Math.random() * 2 - 1);
    const feeds = { frames: new ort.Tensor('float32', input, shape) };

    const first = performance.now();
    let output = await session.run(feeds);
    const firstRunMs = performance.now() - first;

    const times: number[] = [];
    for (let i = 0; i < runs; i++) {
      const s = performance.now();
      output = await session.run(feeds);
      // Reading the result back is part of the real cost, so it's inside the timing.
      await output.heatmaps!.getData();
      times.push(performance.now() - s);
    }
    times.sort((a, b) => a - b);
    const avgMs = times.reduce((a, b) => a + b, 0) / times.length;
    const p95Ms = times[Math.min(times.length - 1, Math.floor(times.length * 0.95))]!;

    const result: BallSpeedResult = {
      provider,
      precision,
      loadMs,
      firstRunMs,
      avgMs,
      p95Ms,
      runsPerSecond: 1000 / avgMs,
      framesPerSecond: (1000 / avgMs) * WASB_FRAMES,
      runs,
    };
    const heat = (await output.heatmaps!.getData()) as Float32Array;
    if (provider === 'webgpu') result.gpuVsCpuMaxDiff = await gpuVsCpuDifference(feeds, heat);
    if (realFrames) {
      // Threshold 0: always report the strongest spot so weak detections are visible too.
      result.peaks = [0, 1, 2].map((f) => findBallPeak(heat, WASB_WIDTH, WASB_HEIGHT, f, 0));
    }
    return result;
  } finally {
    await session.release();
  }
}

/** Grab 3 consecutive frames at 512×288 starting at `time` seconds. */
export async function grabFrames(file: File, time: number): Promise<Uint8ClampedArray[]> {
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
  const track = await input.getPrimaryVideoTrack();
  if (!track) throw new Error('No video track.');
  const sink = new CanvasSink(track, { width: WASB_WIDTH, height: WASB_HEIGHT, fit: 'fill' });
  const frames: Uint8ClampedArray[] = [];
  for await (const wrapped of sink.canvases(time)) {
    const ctx = (wrapped.canvas as HTMLCanvasElement | OffscreenCanvas).getContext('2d', { willReadFrequently: true }) as
      | CanvasRenderingContext2D
      | OffscreenCanvasRenderingContext2D
      | null;
    if (!ctx) throw new Error('2D canvas context unavailable.');
    frames.push(ctx.getImageData(0, 0, WASB_WIDTH, WASB_HEIGHT).data);
    if (frames.length === WASB_FRAMES) break;
  }
  if (frames.length < WASB_FRAMES) throw new Error('Not enough frames after this point in the video.');
  return frames;
}
