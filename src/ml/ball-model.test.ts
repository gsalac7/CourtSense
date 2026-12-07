import { describe, expect, it } from 'vitest';
import { findBallPeak, framesToTensor } from './ball-model';

describe('framesToTensor', () => {
  it('stacks 3 RGBA frames as 9 ImageNet-normalised planes (R,G,B per frame)', () => {
    const w = 2;
    const h = 1;
    const frame = (r: number, g: number, b: number) => new Uint8ClampedArray([r, g, b, 255, r, g, b, 255]);
    const t = framesToTensor([frame(255, 0, 0), frame(0, 255, 0), frame(0, 0, 255)], w, h);
    expect(t).toHaveLength(9 * w * h);
    // frame 0, R plane: (1 - 0.485) / 0.229
    expect(t[0]).toBeCloseTo((1 - 0.485) / 0.229, 5);
    // frame 0, G plane: (0 - 0.456) / 0.224
    expect(t[2]).toBeCloseTo((0 - 0.456) / 0.224, 5);
    // frame 1, G plane is channel 4
    expect(t[4 * w * h]).toBeCloseTo((1 - 0.456) / 0.224, 5);
    // frame 2, B plane is channel 8
    expect(t[8 * w * h + 1]).toBeCloseTo((1 - 0.406) / 0.225, 5);
  });

  it('rejects anything other than exactly 3 frames', () => {
    expect(() => framesToTensor([new Uint8ClampedArray(4)], 1, 1)).toThrow();
  });
});

describe('findBallPeak', () => {
  const w = 8;
  const h = 4;

  it('returns the strongest pixel of the requested frame', () => {
    const heat = new Float32Array(3 * w * h);
    heat[1 * w * h + 2 * w + 5] = 0.9; // frame 1, (x=5, y=2)
    heat[1 * w * h + 0] = 0.6;
    expect(findBallPeak(heat, w, h, 1)).toEqual({ x: 5, y: 2, score: expect.closeTo(0.9, 5) });
  });

  it('returns null when nothing beats the threshold', () => {
    const heat = new Float32Array(3 * w * h).fill(0.1);
    expect(findBallPeak(heat, w, h, 0)).toBeNull();
  });
});
