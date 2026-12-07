// Main-thread wrapper for the session scan worker (Spike A + inputs for Spikes B–D).

import type { Hit } from '../audio/hit-detector';
import type { MotionSample } from '../motion/motion-energy';

export type MotionMode =
  /** Decode only keyframes (~1 per second on iPhone video). Fastest. */
  | 'keyframes'
  /** Decode every frame and sample at `sampleFps`. Slower, finer motion. */
  | 'sampled';

export interface ScanOptions {
  motionMode: MotionMode;
  /** Samples per second when motionMode is 'sampled'. */
  sampleFps: number;
  /** Low-res analysis size. */
  width: number;
  height: number;
  /** Optional court-area mask at width×height (1 = count this pixel). */
  mask?: Uint8Array;
  /** Skip audio or video halves (for timing them separately). */
  audio: boolean;
  video: boolean;
}

export const DEFAULT_SCAN_OPTIONS: ScanOptions = {
  motionMode: 'keyframes',
  sampleFps: 5,
  width: 160,
  height: 90,
  audio: true,
  video: true,
};

export interface TrackInfo {
  videoCodec: string | null;
  audioCodec: string | null;
  width: number;
  height: number;
  rotation: number;
  audioSampleRate: number | null;
}

export interface ScanTimings {
  totalMs: number;
  audioMs: number | null;
  videoMs: number | null;
  /** Seconds of video scanned per wall-clock second. */
  speedFactor: number;
}

export interface ScanResult {
  duration: number;
  hits: Hit[];
  motion: MotionSample[];
  framesAnalysed: number;
  tracks: TrackInfo;
  timings: ScanTimings;
}

export type ScanProgress = { kind: 'audio' | 'video'; fraction: number };

type WorkerMessage =
  | { type: 'progress'; progress: ScanProgress }
  | { type: 'done'; result: ScanResult }
  | { type: 'error'; message: string };

export function scanSession(
  file: File,
  options: Partial<ScanOptions> = {},
  onProgress?: (p: ScanProgress) => void,
  signal?: AbortSignal,
): Promise<ScanResult> {
  const opts = { ...DEFAULT_SCAN_OPTIONS, ...options };
  const worker = new Worker(new URL('./session-scan.worker.ts', import.meta.url), { type: 'module' });

  return new Promise<ScanResult>((resolve, reject) => {
    const finish = () => worker.terminate();
    signal?.addEventListener('abort', () => {
      finish();
      reject(new DOMException('Scan cancelled', 'AbortError'));
    });
    worker.onmessage = (e: MessageEvent<WorkerMessage>) => {
      const msg = e.data;
      if (msg.type === 'progress') onProgress?.(msg.progress);
      else if (msg.type === 'done') {
        finish();
        resolve(msg.result);
      } else {
        finish();
        reject(new Error(msg.message));
      }
    };
    worker.onerror = (e) => {
      finish();
      reject(new Error(e.message || 'Scan worker crashed'));
    };
    worker.postMessage({ file, options: opts });
  });
}
