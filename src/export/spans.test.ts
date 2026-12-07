import { describe, expect, it } from 'vitest';
import { mergeSpans } from './spans';

describe('mergeSpans', () => {
  it('sorts and keeps separate spans apart', () => {
    expect(mergeSpans([{ start: 50, end: 60 }, { start: 10, end: 20 }])).toEqual([
      { start: 10, end: 20 },
      { start: 50, end: 60 },
    ]);
  });

  it('merges overlapping spans', () => {
    expect(mergeSpans([{ start: 10, end: 20 }, { start: 18, end: 30 }])).toEqual([{ start: 10, end: 30 }]);
  });

  it('merges spans closer than the tolerance', () => {
    expect(mergeSpans([{ start: 10, end: 20 }, { start: 20.4, end: 30 }], 0.5)).toEqual([{ start: 10, end: 30 }]);
  });

  it('drops empty or inverted spans', () => {
    expect(mergeSpans([{ start: 10, end: 10 }, { start: 30, end: 20 }])).toEqual([]);
  });
});
