import { describe, expect, it } from 'vitest';
import { eyeOf, FOV_Y, rayFromScreen, type OrbitState } from './camera3d.ts';
import { slicePoint } from './picking.ts';
import { centreOnSlice, eyeSide, cutPlane, faceSlice, sliceFrameOf } from './slice.ts';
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

describe('centreOnSlice', () => {
  const f = sliceFrameOf(100, 100, 0, 200, 120, 5);
  const through = (o: OrbitState, g: number, p: { x: number; y: number; z: number }): number => {
    // the centre ray, z relative to the pivot plane, must pass through the slice point
    const r = rayFromScreen(o, FOV_Y, 800, 600, 400, 300);
    const t = (p.z - g - r.oz) / r.dz;
    return Math.hypot(r.ox + r.dx * t - p.x, r.oy + r.dy * t - p.y);
  };

  it('puts a section point at the centre of the view and keeps the slice facing the camera', () => {
    const base = faceSlice(f, 1, 800, 600);
    for (const [sx, sy] of [
      [120, 70],
      [30, 10],
      [190, 110],
    ] as const) {
      const o = centreOnSlice(base, f, sx, sy, () => 5);
      expect(through(o, 5, slicePoint(f, sx, sy))).toBeLessThan(1e-6);
      expect(o.yaw).toBeCloseTo(base.yaw);
      expect(o.pitch).toBeCloseTo(base.pitch);
      expect(o.dist).toBeCloseTo(base.dist);
      const e = eyeOf(o);
      expect(eyeSide(f, e.x, e.y)).toBe(1);
    }
  });

  it('turns a camera that looks along the slice back to face it, on the side it is on', () => {
    const askew: OrbitState = { ...faceSlice(f, 1, 800, 600), yaw: Math.PI / 2 };
    const o = centreOnSlice(askew, f, 100, 50, () => 5);
    expect(Math.abs(Math.cos(o.yaw))).toBeGreaterThan(0.99);
    expect(through(o, 5, slicePoint(f, 100, 50))).toBeLessThan(1e-6);
  });

  it('follows sloping ground under the pivot', () => {
    const ground = (_x: number, y: number): number => 5 + (y - 100) * 0.1;
    const o = centreOnSlice(faceSlice(f, -1, 800, 600), f, 100, 60, ground);
    const g = ground(o.tx, o.ty);
    expect(through(o, g, slicePoint(f, 100, 60))).toBeLessThan(0.05);
  });
});
