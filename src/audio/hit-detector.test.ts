import { describe, expect, it } from 'vitest';
import { detectHits } from './hit-detector';
import { addKickBeat, addNoise, addPock, addRumble, silence } from '../test-utils/synth';

const SR = 44100;

function matchRate(found: number[], expected: number[], toleranceS = 0.03) {
  const hit = expected.filter((e) => found.some((f) => Math.abs(f - e) <= toleranceS)).length;
  return hit / expected.length;
}

describe('detectHits', () => {
  it('finds racket-like pocks in background noise within ±30 ms', () => {
    const times = [1.0, 2.3, 3.4, 4.9, 6.1, 7.2, 8.8, 10.0, 11.3, 12.5];
    const buf = addNoise(silence(14, SR), 0.01);
    times.forEach((t) => addPock(buf, SR, t, 0.5));
    const hits = detectHits(buf, SR).map((h) => h.time);
    expect(matchRate(hits, times)).toBeGreaterThanOrEqual(0.95);
    expect(hits.length).toBeLessThanOrEqual(times.length + 1);
  });

  it('finds quieter far-court hits', () => {
    const times = [1.0, 2.5, 4.0, 5.6, 7.1];
    const buf = addNoise(silence(9, SR), 0.01);
    times.forEach((t) => addPock(buf, SR, t, 0.12));
    const hits = detectHits(buf, SR).map((h) => h.time);
    expect(matchRate(hits, times)).toBeGreaterThanOrEqual(0.95);
  });

  it('reports nothing for wind-like rumble alone', () => {
    const buf = addRumble(addNoise(silence(10, SR), 0.01), SR, 0.3);
    expect(detectHits(buf, SR)).toHaveLength(0);
  });

  it('reports nothing for a steady low kick-drum beat', () => {
    const buf = addKickBeat(addNoise(silence(10, SR), 0.01), SR, 0.5, 0.6);
    expect(detectHits(buf, SR)).toHaveLength(0);
  });

  it('still finds pocks on top of rumble', () => {
    const times = [1.5, 3.0, 4.4, 6.0];
    const buf = addRumble(addNoise(silence(8, SR), 0.01), SR, 0.3);
    times.forEach((t) => addPock(buf, SR, t, 0.4));
    const hits = detectHits(buf, SR).map((h) => h.time);
    expect(matchRate(hits, times)).toBeGreaterThanOrEqual(0.95);
  });

  it('returns hits sorted with confidence between 0 and 1', () => {
    const buf = addNoise(silence(5, SR), 0.01);
    [1, 2, 3].forEach((t) => addPock(buf, SR, t, 0.5));
    const hits = detectHits(buf, SR);
    for (let i = 1; i < hits.length; i++) expect(hits[i]!.time).toBeGreaterThan(hits[i - 1]!.time);
    hits.forEach((h) => {
      expect(h.confidence).toBeGreaterThan(0);
      expect(h.confidence).toBeLessThanOrEqual(1);
    });
  });

  it('handles an empty buffer', () => {
    expect(detectHits(new Float32Array(0), SR)).toEqual([]);
  });
});
