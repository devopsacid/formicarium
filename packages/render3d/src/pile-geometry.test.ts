import { Color } from 'three';
import { describe, expect, it } from 'vitest';
import {
  DOME_HEIGHT,
  PYRAMID_HEIGHT,
  PYRAMID_REACH,
  buildDome,
  buildPyramid,
  paintPileGeometry,
  pileMarkerRadius,
} from './pile-geometry.ts';

const RIM = 0xd6efff;
const FILL = 0x56b4e9;

function bounds(g: ReturnType<typeof buildDome>) {
  const p = g.getAttribute('position');
  const b = { x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9, z0: 1e9, z1: -1e9 };
  for (let i = 0; i < p.count; i++) {
    b.x0 = Math.min(b.x0, p.getX(i));
    b.x1 = Math.max(b.x1, p.getX(i));
    b.y0 = Math.min(b.y0, p.getY(i));
    b.y1 = Math.max(b.y1, p.getY(i));
    b.z0 = Math.min(b.z0, p.getZ(i));
    b.z1 = Math.max(b.z1, p.getZ(i));
  }
  return b;
}

const hasColor = (g: ReturnType<typeof buildDome>, hex: number): boolean => {
  const c = new Color(hex);
  const a = g.getAttribute('color');
  for (let i = 0; i < a.count; i++)
    if (
      Math.abs(a.getX(i) - c.r) < 1e-5 &&
      Math.abs(a.getY(i) - c.g) < 1e-5 &&
      Math.abs(a.getZ(i) - c.b) < 1e-5
    )
      return true;
  return false;
};

describe('pile geometry', () => {
  it('the dome is a low unit disc footprint with the rim colour at the base', () => {
    const b = bounds(buildDome(RIM, FILL));
    expect(b.x0).toBeCloseTo(-1, 5);
    expect(b.x1).toBeCloseTo(1, 5);
    expect(b.y1).toBeCloseTo(1, 5);
    expect(b.z1).toBeCloseTo(DOME_HEIGHT, 5);
    expect(DOME_HEIGHT).toBeLessThanOrEqual(0.5);
    expect(hasColor(buildDome(RIM, FILL), RIM)).toBe(true);
  });

  it('the pyramid has a diamond footprint (corners on the axes) and four sloping faces', () => {
    const g = buildPyramid(RIM, FILL);
    const b = bounds(g);
    expect(b.x1).toBeCloseTo(PYRAMID_REACH, 5);
    expect(b.x0).toBeCloseTo(-PYRAMID_REACH, 5);
    expect(b.y1).toBeCloseTo(PYRAMID_REACH, 5);
    expect(b.z1).toBeCloseTo(PYRAMID_HEIGHT, 5);
    // every base vertex lies on |x| + |y| = reach: a rotated square, not an axis-aligned one
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++)
      if (Math.abs(p.getZ(i)) < 1e-6)
        expect(Math.abs(p.getX(i)) + Math.abs(p.getY(i))).toBeCloseTo(PYRAMID_REACH, 5);
    expect(hasColor(g, RIM)).toBe(true);
  });

  it('recolours in place for a new palette without new buffers', () => {
    const g = buildDome(RIM, FILL);
    const arr = g.getAttribute('color').array;
    paintPileGeometry(g, 'dome', 0x111111, 0x222222);
    expect(g.getAttribute('color').array).toBe(arr);
    expect(hasColor(g, 0x111111)).toBe(true);
    expect(hasColor(g, RIM)).toBe(false);
  });

  it('sizes the marker like the 2D one: real footprint times sqrt of the stock share, 3 px at least', () => {
    // radius 6 cm = 600 pu at 100 pu per cm
    expect(pileMarkerRadius(600, 100, 1, 0.1)).toBeCloseTo(6, 6);
    expect(pileMarkerRadius(600, 100, 0.25, 0.1)).toBeCloseTo(3, 6);
    expect(pileMarkerRadius(600, 100, 0, 0.4)).toBeCloseTo(0.4, 6);
    expect(pileMarkerRadius(600, 100, 4, 0.1)).toBeCloseTo(6, 6);
  });
});
