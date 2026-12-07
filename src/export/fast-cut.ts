// Spike E — cut rally clips out of a long video WITHOUT re-encoding.
//
// Compressed video/audio packets are copied straight into a new MP4, shifted in time so
// the clips play back-to-back. Cuts snap outward to keyframes (start moves earlier to the
// keyframe before it, end moves later to the next keyframe), so nothing is lost.

import {
  ALL_FORMATS,
  BlobSource,
  BufferTarget,
  EncodedAudioPacketSource,
  EncodedPacketSink,
  EncodedVideoPacketSource,
  Input,
  Mp4OutputFormat,
  Output,
  StreamTarget,
  type StreamTargetChunk,
} from 'mediabunny';
import { mergeSpans, type TimeSpan } from './spans';

export interface FastCutResult {
  /** Present when no writable stream was given (output kept in memory). */
  blob?: Blob;
  segments: number;
  /** Seconds of video in the output. */
  outputSeconds: number;
  /** How far each cut moved to reach a keyframe, in seconds. */
  snapSeconds: { before: number; after: number }[];
  elapsedMs: number;
}

export async function fastCut(
  file: File,
  spans: TimeSpan[],
  writable?: WritableStream<StreamTargetChunk>,
  onProgress?: (fraction: number) => void,
): Promise<FastCutResult> {
  const t0 = performance.now();
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
  const videoTrack = await input.getPrimaryVideoTrack();
  if (!videoTrack?.codec) throw new Error('No video track with a supported codec.');
  const audioTrack = await input.getPrimaryAudioTrack();
  const duration = await input.computeDuration();

  const target = writable ? new StreamTarget(writable, { chunked: true }) : new BufferTarget();
  const output = new Output({
    format: new Mp4OutputFormat({ fastStart: writable ? false : 'in-memory' }),
    target,
  });

  const videoSource = new EncodedVideoPacketSource(videoTrack.codec);
  output.addVideoTrack(videoSource, { rotation: await videoTrack.getRotation() });
  const audioSource = audioTrack?.codec ? new EncodedAudioPacketSource(audioTrack.codec) : null;
  if (audioSource) output.addAudioTrack(audioSource);
  await output.start();

  const videoPackets = new EncodedPacketSink(videoTrack);
  const audioPackets = audioTrack ? new EncodedPacketSink(audioTrack) : null;
  const videoConfig = await videoTrack.getDecoderConfig();
  const audioConfig = audioTrack ? await audioTrack.getDecoderConfig() : null;
  if (!videoConfig) throw new Error('Could not read the video decoder configuration.');

  const merged = mergeSpans(spans, 0.5);
  const totalSeconds = merged.reduce((s, m) => s + (m.end - m.start), 0) || 1;
  let doneSeconds = 0;
  let outTime = 0;
  let firstVideo = true;
  let firstAudio = true;
  const snapSeconds: FastCutResult['snapSeconds'] = [];

  for (const span of merged) {
    const startKey = (await videoPackets.getKeyPacket(span.start)) ?? (await videoPackets.getFirstKeyPacket());
    if (!startKey) break;
    let endKey = await videoPackets.getKeyPacket(span.end);
    if (endKey && endKey.timestamp < span.end) endKey = await videoPackets.getNextKeyPacket(endKey);

    const segStart = startKey.timestamp;
    const segEnd = endKey?.timestamp ?? duration;
    if (segEnd <= segStart) continue;
    const shift = outTime - segStart;
    snapSeconds.push({ before: span.start - segStart, after: segEnd - span.end });

    for await (const packet of videoPackets.packets(startKey, endKey ?? undefined)) {
      await videoSource.add(
        packet.clone({ timestamp: packet.timestamp + shift }),
        firstVideo ? { decoderConfig: videoConfig } : undefined,
      );
      firstVideo = false;
    }

    if (audioPackets && audioSource) {
      const first = (await audioPackets.getPacket(segStart)) ?? (await audioPackets.getFirstPacket());
      if (first) {
        for await (const packet of audioPackets.packets(first)) {
          if (packet.timestamp >= segEnd) break;
          if (packet.timestamp < segStart) continue;
          await audioSource.add(
            packet.clone({ timestamp: packet.timestamp + shift }),
            firstAudio && audioConfig ? { decoderConfig: audioConfig } : undefined,
          );
          firstAudio = false;
        }
      }
    }

    outTime += segEnd - segStart;
    doneSeconds += span.end - span.start;
    onProgress?.(Math.min(1, doneSeconds / totalSeconds));
  }

  await output.finalize();

  const result: FastCutResult = {
    segments: merged.length,
    outputSeconds: outTime,
    snapSeconds,
    elapsedMs: performance.now() - t0,
  };
  if (target instanceof BufferTarget && target.buffer) {
    result.blob = new Blob([target.buffer], { type: 'video/mp4' });
  }
  return result;
}
