import { describe, expect, it } from 'vitest';
import { MotionTracker, motionEnergy, rgbaToGray, smoothSeries } from './motion-energy';
import { seededRandom } from '../test-utils/synth';

const W = 160;
const H = 90;

function flat(value: number): Uint8Array {
  return new Uint8Array(W * H).fill(value);
}

function withBlock(base: Uint8Array, x: number, y: number, size: number, value: number): Uint8Array {
  const out = base.slice();
  for (let j = y; j < y + size; j++) for (let i = x; i < x + size; i++) out[j * W + i] = value;
  return out;
}

describe('motionEnergy', () => {
  it('is zero for identical frames', () => {
    const f = withBlock(flat(80), 20, 20, 10, 200);
    expect(motionEnergy(f, f, W, H)).toBe(0);
  });

  it('rises when a block moves', () => {
    const a = withBlock(flat(80), 20, 20, 10, 200);
    const b = withBlock(flat(80), 40, 20, 10, 200);
    const e = motionEnergy(a, b, W, H);
    // Two 10x10 regions changed out of 14,400 pixels.
    expect(e).toBeCloseTo(200 / (W * H), 3);
  });

  it('ignores a global brightness change (clouds, auto-exposure)', () => {
    const a = flat(80);
    const b = flat(110);
    expect(motionEnergy(a, b, W, H)).toBe(0);
  });

  it('ignores small sensor noise', () => {
    const rand = seededRandom(5);
    const a = flat(100).map((v) => v + Math.round((rand() - 0.5) * 8));
    const b = flat(100).map((v) => v + Math.round((rand() - 0.5) * 8));
    expect(motionEnergy(a, b, W, H)).toBeLessThan(0.001);
  });

  it('counts only pixels inside the mask', () => {
    const a = withBlock(flat(80), 0, 0, 10, 200);
    const b = withBlock(flat(80), 10, 0, 10, 200);
    const mask = new Uint8Array(W * H);
    for (let j = 45; j < H; j++) for (let i = 0; i < W; i++) mask[j * W + i] = 1; // bottom half only
    expect(motionEnergy(a, b, W, H, mask)).toBe(0);
  });
});

describe('rgbaToGray', () => {
  it('converts RGBA to luma', () => {
    const rgba = new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255, 255, 0, 0, 255]);
    const gray = rgbaToGray(rgba, 3, 1);
    expect(Array.from(gray)).toEqual([255, 0, 54]);
  });
});

describe('MotionTracker', () => {
  it('produces one sample per frame after the first, with timestamps', () => {
    const t = new MotionTracker(W, H);
    const a = withBlock(flat(80), 20, 20, 10, 200);
    const b = withBlock(flat(80), 30, 20, 10, 200);
    expect(t.push(a, 0)).toBeNull();
    const s = t.push(b, 0.2);
    expect(s).not.toBeNull();
    expect(s!.time).toBeCloseTo(0.2);
    expect(s!.energy).toBeGreaterThan(0);
    expect(t.samples()).toHaveLength(1);
  });
});

describe('smoothSeries', () => {
  it('applies a centred moving average', () => {
    expect(smoothSeries([0, 0, 3, 0, 0], 1)).toEqual([0, 1, 1, 1, 0]);
  });
  it('returns a copy for radius 0', () => {
    expect(smoothSeries([1, 2, 3], 0)).toEqual([1, 2, 3]);
  });
});
