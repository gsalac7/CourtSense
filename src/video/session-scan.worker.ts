/// <reference lib="webworker" />
// Scans a (possibly 2-hour) video without loading it into memory:
//  - audio: decode the whole track in chunks → streaming hit detector
//  - video: decode keyframes (or every frame, sampled) at tiny size → motion energy

import { ALL_FORMATS, AudioSampleSink, BlobSource, CanvasSink, EncodedPacketSink, Input } from 'mediabunny';
import type { InputAudioTrack, InputVideoTrack } from 'mediabunny';
import { HitDetector, type Hit } from '../audio/hit-detector';
import { MotionTracker, rgbaToGray, type MotionSample } from '../motion/motion-energy';
import type { ScanOptions, ScanProgress, ScanResult } from './session-scan';

declare const self: DedicatedWorkerGlobalScope;

function post(msg: unknown): void {
  self.postMessage(msg);
}

function progress(p: ScanProgress): void {
  post({ type: 'progress', progress: p });
}

async function scanAudio(track: InputAudioTrack, duration: number): Promise<Hit[]> {
  const sink = new AudioSampleSink(track);
  let detector: HitDetector | null = null;
  let lastReported = 0;
  for await (const sample of sink.samples()) {
    try {
      detector ??= new HitDetector(sample.sampleRate);
      const frames = sample.numberOfFrames;
      const mono = new Float32Array(frames);
      const channel = new Float32Array(frames);
      for (let c = 0; c < sample.numberOfChannels; c++) {
        sample.copyTo(channel, { planeIndex: c, format: 'f32-planar' });
        for (let i = 0; i < frames; i++) mono[i]! += channel[i]! / sample.numberOfChannels;
      }
      detector.push(mono);
      const fraction = sample.timestamp / duration;
      if (fraction - lastReported > 0.01) {
        lastReported = fraction;
        progress({ kind: 'audio', fraction });
      }
    } finally {
      sample.close();
    }
  }
  return detector ? detector.finish() : [];
}

async function keyframeTimestamps(track: InputVideoTrack): Promise<number[]> {
  const packets = new EncodedPacketSink(track);
  const out: number[] = [];
  let p = await packets.getFirstKeyPacket({ metadataOnly: true });
  while (p) {
    out.push(p.timestamp);
    p = await packets.getNextKeyPacket(p, { metadataOnly: true });
  }
  return out;
}

function* evenTimestamps(start: number, duration: number, fps: number): Generator<number> {
  for (let t = start; t < start + duration; t += 1 / fps) yield t;
}

async function scanVideo(
  track: InputVideoTrack,
  duration: number,
  start: number,
  opts: ScanOptions,
): Promise<{ motion: MotionSample[]; frames: number }> {
  const sink = new CanvasSink(track, { width: opts.width, height: opts.height, fit: 'fill', poolSize: 2 });
  const tracker = new MotionTracker(opts.width, opts.height, opts.mask);
  const times: Iterable<number> =
    opts.motionMode === 'keyframes' ? await keyframeTimestamps(track) : evenTimestamps(start, duration, opts.sampleFps);

  let frames = 0;
  let lastReported = 0;
  for await (const wrapped of sink.canvasesAtTimestamps(times)) {
    if (!wrapped) continue;
    const ctx = (wrapped.canvas as OffscreenCanvas).getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('2D canvas context unavailable in worker');
    const { data } = ctx.getImageData(0, 0, opts.width, opts.height);
    tracker.push(rgbaToGray(data, opts.width, opts.height), wrapped.timestamp);
    frames++;
    const fraction = (wrapped.timestamp - start) / duration;
    if (fraction - lastReported > 0.01) {
      lastReported = fraction;
      progress({ kind: 'video', fraction });
    }
  }
  return { motion: tracker.samples(), frames };
}

async function timed<T>(fn: () => Promise<T>): Promise<[T, number]> {
  const t0 = performance.now();
  const value = await fn();
  return [value, performance.now() - t0];
}

self.onmessage = async (e: MessageEvent<{ file: File; options: ScanOptions }>) => {
  const { file, options } = e.data;
  const t0 = performance.now();
  try {
    const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
    const [videoTrack, audioTrack] = await Promise.all([input.getPrimaryVideoTrack(), input.getPrimaryAudioTrack()]);
    const duration = await input.computeDuration();
    const start = await input.getFirstTimestamp();

    if (options.video && !videoTrack) throw new Error('This file has no video track.');
    if (videoTrack && !(await videoTrack.canDecode())) throw new Error(`This browser can't decode ${videoTrack.codec ?? 'this'} video.`);
    if (audioTrack && !(await audioTrack.canDecode())) throw new Error(`This browser can't decode ${audioTrack.codec ?? 'this'} audio.`);

    const audioJob = options.audio && audioTrack ? timed(() => scanAudio(audioTrack, duration)) : Promise.resolve(null);
    const videoJob = options.video && videoTrack ? timed(() => scanVideo(videoTrack, duration, start, options)) : Promise.resolve(null);
    const [audio, video] = await Promise.all([audioJob, videoJob]);

    const totalMs = performance.now() - t0;
    const result: ScanResult = {
      duration,
      hits: audio?.[0] ?? [],
      motion: video?.[0].motion ?? [],
      framesAnalysed: video?.[0].frames ?? 0,
      tracks: {
        videoCodec: videoTrack?.codec ?? null,
        audioCodec: audioTrack?.codec ?? null,
        width: videoTrack ? await videoTrack.getDisplayWidth() : 0,
        height: videoTrack ? await videoTrack.getDisplayHeight() : 0,
        rotation: videoTrack ? await videoTrack.getRotation() : 0,
        audioSampleRate: audioTrack ? await audioTrack.getSampleRate() : null,
      },
      timings: {
        totalMs,
        audioMs: audio?.[1] ?? null,
        videoMs: video?.[1] ?? null,
        speedFactor: duration / (totalMs / 1000),
      },
    };
    post({ type: 'done', result });
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
