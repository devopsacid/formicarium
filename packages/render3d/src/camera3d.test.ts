import { describe, expect, it } from 'vitest';
import {
  DIST_MIN,
  PITCH_MAX,
  PITCH_MIN,
  eyeOf,
  orbitBy,
  panBy,
  planesFor,
  pxPerCmAt,
  zoomBy,
  type OrbitLimits,
  type OrbitState,
} from './camera3d.ts';

const lim: OrbitLimits = { distMax: 1000, worldW: 600, worldH: 600 };
const s0: OrbitState = { tx: 300, ty: 300, yaw: 0, pitch: Math.PI / 4, dist: 100 };

describe('orbit camera', () => {
  it('places the eye behind the target along -y at yaw 0', () => {
    const e = eyeOf(s0);
    expect(e.x).toBeCloseTo(300);
    expect(e.y).toBeCloseTo(300 - 100 * Math.cos(Math.PI / 4));
    expect(e.z).toBeCloseTo(100 * Math.sin(Math.PI / 4));
  });
  it('clamps pitch to 15..89 degrees', () => {
    expect(orbitBy(s0, 0, 1e6, lim).pitch).toBe(PITCH_MAX);
    expect(orbitBy(s0, 0, -1e6, lim).pitch).toBe(PITCH_MIN);
  });
  it('keeps yaw free', () => {
    expect(orbitBy(s0, 1e4, 0, lim).yaw).toBeGreaterThan(10);
  });
  it('clamps zoom distance and the pan target', () => {
    expect(zoomBy(s0, 1e6, lim).dist).toBe(DIST_MIN);
    expect(zoomBy(s0, 1e-6, lim).dist).toBe(1000);
    expect(panBy(s0, -1e6, 0, 1, lim).tx).toBe(600);
    expect(panBy(s0, 0, 1e6, 1, lim).ty).toBeGreaterThanOrEqual(0);
  });
  it('pans the content with the pointer (drag right moves the target left)', () => {
    expect(panBy(s0, 10, 0, 2, lim).tx).toBeCloseTo(295);
    expect(panBy({ ...s0, yaw: Math.PI / 2 }, 10, 0, 2, lim).ty).toBeCloseTo(305);
  });
  it('scales pixels per cm and the clip planes with distance', () => {
    expect(pxPerCmAt({ ...s0, dist: 50 }, 1, 800)).toBeCloseTo(
      2 * pxPerCmAt({ ...s0, dist: 100 }, 1, 800),
    );
    const p = planesFor(s0, 800);
    expect(p.near).toBeGreaterThan(0);
    expect(p.far).toBeGreaterThan(p.near);
  });
});
