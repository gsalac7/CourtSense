import { describe, expect, it } from 'vitest';
import { scoreClips } from './score';

const clip = (start: number, end: number) => ({ start, end });

describe('scoreClips', () => {
  it('gives full recall and no junk for matching clips', () => {
    const s = scoreClips([clip(10, 20), clip(40, 55)], [clip(11, 19), clip(41, 54)]);
    expect(s.recall).toBe(1);
    expect(s.junkRate).toBe(0);
  });

  it('counts a label as missed when less than half of it is covered', () => {
    const s = scoreClips([clip(10, 13)], [clip(10, 20)]);
    expect(s.recall).toBe(0);
    expect(s.missed).toHaveLength(1);
  });

  it('counts a detected clip with no real point in it as junk', () => {
    const s = scoreClips([clip(10, 20), clip(70, 80)], [clip(10, 20)]);
    expect(s.recall).toBe(1);
    expect(s.junkRate).toBe(0.5);
    expect(s.junk).toEqual([clip(70, 80)]);
  });

  it('reports how much of the session was kept', () => {
    const s = scoreClips([clip(0, 30)], [clip(0, 30)], 300);
    expect(s.keptFraction).toBeCloseTo(0.1);
  });

  it('handles empty inputs', () => {
    const s = scoreClips([], []);
    expect(s.recall).toBe(1);
    expect(s.junkRate).toBe(0);
  });
});
