import { describe, expect, it } from 'vitest';
import { eyeOf } from './camera3d.ts';
import { eyeSide, cutPlane, faceSlice, sliceFrameOf } from './slice.ts';

describe('slice frame', () => {
  it('builds the axis direction from the binary angle (east at 0, south at a quarter turn)', () => {
    const e = sliceFrameOf(10, 20, 0, 60, 40, 3);
    expect([e.dirX, e.dirY]).toEqual([1, 0]);
    const s = sliceFrameOf(10, 20, 16384, 60, 40, 3);
    expect(s.dirX).toBeCloseTo(0);
    expect(s.dirY).toBeCloseTo(1);
  });

  it('cuts away the terrain on the eye side only', () => {
    const f = sliceFrameOf(100, 100, 0, 60, 40, 0);
    expect(eyeSide(f, 120, 160)).toBe(1);
    expect(eyeSide(f, 120, 40)).toBe(-1);
    const [nx, ny, nz, w] = cutPlane(f, 1);
    const at = (x: number, y: number): number => nx * x + ny * y + nz * 0 + w;
    expect(at(120, 140)).toBeGreaterThan(0); // eye side: removed
    expect(at(120, 60)).toBeLessThan(0); // far side: kept
    expect(Math.abs(at(120, 100))).toBeLessThan(1e-9);
  });

  it('faces the slice: the eye sits on the chosen side, centred, at a distance that fits the width', () => {
    const f = sliceFrameOf(100, 100, 0, 60, 40, 0);
    for (const side of [1, -1] as const) {
      const o = faceSlice(f, side, 800, 600);
      expect(o.tx).toBeCloseTo(130);
      expect(o.ty).toBeCloseTo(100);
      const e = eyeOf(o);
      expect(eyeSide(f, e.x, e.y)).toBe(side);
      expect(e.x).toBeCloseTo(130, 3); // straight in front of the centre
    }
    const wide = faceSlice(sliceFrameOf(100, 100, 0, 120, 40, 0), 1, 800, 600);
    expect(wide.dist).toBeGreaterThan(faceSlice(f, 1, 800, 600).dist);
  });
});
