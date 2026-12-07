import { describe, expect, it } from 'vitest';
import { segmentRallies } from './segmenter';
import type { MotionSample } from '../motion/motion-energy';

const hits = (...times: number[]) => times.map((time) => ({ time, confidence: 0.8 }));

describe('segmentRallies', () => {
  it('turns a run of hits into one padded clip', () => {
    const clips = segmentRallies(hits(10, 11.2, 12.5, 13.6), { duration: 100 });
    expect(clips).toHaveLength(1);
    expect(clips[0]!.start).toBeCloseTo(8.5);
    expect(clips[0]!.end).toBeCloseTo(14.6);
    expect(clips[0]!.hitCount).toBe(4);
  });

  it('splits rallies at gaps longer than 2.5 s', () => {
    const clips = segmentRallies(hits(10, 11, 12, 40, 41, 42.2), { duration: 100 });
    expect(clips.map((c) => c.hitCount)).toEqual([3, 3]);
  });

  it('drops lone hits (a ball bounced while walking)', () => {
    const clips = segmentRallies(hits(5, 30, 31, 32, 60), { duration: 100 });
    expect(clips).toHaveLength(1);
    expect(clips[0]!.firstHit).toBe(30);
  });

  it('merges a fault with the second serve that follows', () => {
    // Fault: serve + net at 20/20.8; second serve 7 s later starts the point.
    const clips = segmentRallies(hits(20, 20.8, 28, 29, 30.1, 31.3), { duration: 100 });
    expect(clips).toHaveLength(1);
    expect(clips[0]!.firstHit).toBe(20);
    expect(clips[0]!.faultMerged).toBe(true);
  });

  it('does not merge separate points ~20 s apart', () => {
    const clips = segmentRallies(hits(20, 21, 45, 46, 47), { duration: 100 });
    expect(clips).toHaveLength(2);
  });

  it('can turn fault merging off', () => {
    const clips = segmentRallies(hits(20, 20.8, 28, 29, 30.1), { duration: 100, mergeFaults: false });
    expect(clips).toHaveLength(2);
  });

  it('clamps padding to the start and end of the video', () => {
    const clips = segmentRallies(hits(0.5, 1.5, 2.5, 99.5), { duration: 100, maxGapSeconds: 200 });
    expect(clips[0]!.start).toBe(0);
    expect(clips[0]!.end).toBe(100);
  });

  it('drops clips with too little on-court motion (sound from a neighbouring court)', () => {
    const motion: MotionSample[] = [];
    for (let t = 0; t <= 100; t += 0.2) motion.push({ time: t, energy: t >= 9 && t <= 15 ? 0.05 : 0.002 });
    const clips = segmentRallies(hits(10, 11, 12, 13, 60, 61, 62), { duration: 100, motion });
    expect(clips).toHaveLength(1);
    expect(clips[0]!.firstHit).toBe(10);
  });

  it('returns nothing for no hits', () => {
    expect(segmentRallies([], { duration: 100 })).toEqual([]);
  });
});
