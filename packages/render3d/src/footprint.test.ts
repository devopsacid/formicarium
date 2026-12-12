import { describe, expect, it } from 'vitest';
import { PITCH_MAX, PITCH_MIN, type OrbitState } from './camera3d.ts';
import { FOCUS_MAX_CM, groundFootprint } from './footprint.ts';

const top: OrbitState = { tx: 300, ty: 300, yaw: 0, pitch: PITCH_MAX, dist: 200 };

describe('groundFootprint', () => {
  it('is the 2D visible rectangle (about) at top-down', () => {
    const r = groundFootprint(top, 800, 600, 600, 600);
    const halfH = Math.tan((50 * Math.PI) / 180 / 2) * 200;
    expect((r.y1 - r.y0) / 2).toBeCloseTo(halfH, -1);
    expect((r.x1 - r.x0) / (r.y1 - r.y0)).toBeGreaterThan(1.2);
    expect((r.x0 + r.x1) / 2).toBeCloseTo(300, 0);
  });

  it('is clipped to the world', () => {
    const r = groundFootprint({ ...top, dist: 5000 }, 800, 600, 600, 600);
    expect(r).toEqual({ x0: 0, y0: 0, x1: 600, y1: 600 });
  });

  it('toward the horizon it stays inside the 12-chunk focus square', () => {
    const big = groundFootprint(
      { tx: 3000, ty: 3000, yaw: 0.7, pitch: PITCH_MIN, dist: 400 },
      1200,
      700,
      6000,
      6000,
    );
    expect(big.x1 - big.x0).toBeLessThanOrEqual(FOCUS_MAX_CM + 1e-6);
    expect(big.y1 - big.y0).toBeLessThanOrEqual(FOCUS_MAX_CM + 1e-6);
    expect(big.x1 - big.x0).toBeGreaterThan(100);
  });

  it('a low pitch view looks farther along the view direction than across', () => {
    const r = groundFootprint(
      { tx: 3000, ty: 3000, yaw: 0, pitch: PITCH_MIN, dist: 200 },
      800,
      600,
      6000,
      6000,
    );
    expect(3000 - r.y0).toBeGreaterThan(r.y1 - 3000);
  });
});
