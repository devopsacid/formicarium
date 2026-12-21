import { Color } from 'three';
import { describe, expect, it } from 'vitest';
import {
  DOME_HEIGHT,
  JOINT_SHADE,
  LEG_SHADE,
  LEG_Z,
  PREY_BODY,
  PREY_FLOOR_SHADE,
  PREY_FLOOR_Z,
  PREY_HEIGHT,
  PREY_REACH,
  PREY_RIM,
  PREY_SEGMENTS,
  buildDome,
  buildPrey,
  paintPileGeometry,
  pileMarkerRadius,
} from './pile-geometry.ts';

const RIM = 0xd6efff;
const FILL = 0x56b4e9;

/** Bounds of a pile shape. */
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

  it('the prey marker is a flat diamond (corners on the axes) with the rim colour as its band', () => {
    const g = buildPrey(RIM, FILL);
    const b = bounds(g);
    expect(b.x1).toBeCloseTo(PREY_REACH, 5);
    expect(b.x0).toBeCloseTo(-PREY_REACH, 5);
    expect(b.y1).toBeCloseTo(PREY_REACH, 5);
    expect(b.y0).toBeCloseTo(-PREY_REACH, 5);
    expect(b.z1).toBeLessThanOrEqual(PREY_HEIGHT);
    expect(b.z1).toBeGreaterThan(PREY_HEIGHT * 0.9);
    expect(PREY_HEIGHT).toBeLessThanOrEqual(0.5);
    // every vertex at ground level lies on |x| + |y| = reach: a rotated square, not an axis-aligned one
    const p = g.getAttribute('position');
    const c = g.getAttribute('color');
    const rim = new Color(RIM);
    let band = 0;
    for (let i = 0; i < p.count; i++) {
      const d = Math.abs(p.getX(i)) + Math.abs(p.getY(i));
      if (Math.abs(p.getZ(i)) < 1e-6) expect(d).toBeCloseTo(PREY_REACH, 5);
      // nothing of the insect leaves the diamond: the footprint is the 2D marker's
      expect(d).toBeLessThanOrEqual(PREY_REACH + 1e-6);
      if (Math.abs(c.getX(i) - rim.r) < 1e-5 && Math.abs(c.getZ(i) - rim.b) < 1e-5) {
        band++;
        expect(d).toBeGreaterThanOrEqual(PREY_REACH * (1 - PREY_RIM) - 1e-6);
      }
    }
    expect(band).toBe(4 * 6);
    // the mat inside the band is the fill colour darkened, and rises a little to its middle
    const mat = new Color(FILL);
    let mats = 0;
    for (let i = 0; i < p.count; i++)
      if (
        Math.abs(c.getX(i) - mat.r * PREY_FLOOR_SHADE) < 1e-5 &&
        Math.abs(c.getY(i) - mat.g * PREY_FLOOR_SHADE) < 1e-5 &&
        p.getZ(i) <= PREY_FLOOR_Z + 1e-6
      )
        mats++;
    expect(mats).toBeGreaterThanOrEqual(4 * 6);
  });

  it('the dome is a lit drop: darker away from the light, with one glint near the top', () => {
    const g = buildDome(RIM, FILL);
    const p = g.getAttribute('position');
    const c = g.getAttribute('color');
    const lum = (i: number): number => 0.2126 * c.getX(i) + 0.7152 * c.getY(i) + 0.0722 * c.getZ(i);
    let lit = 0;
    let shaded = 0;
    let glint = 0;
    const fill = new Color(FILL);
    const fillLum = 0.2126 * fill.r + 0.7152 * fill.g + 0.0722 * fill.b;
    for (let i = 0; i < p.count; i += 3) {
      const z = (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3;
      if (z < 0.1 || z > 0.4) {
        if (z > 0.3 && lum(i) > fillLum * 1.6) glint++;
        continue;
      }
      const x = (p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3;
      const y = (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3;
      // the light comes from -x, +y (the upper left of the map in scene space)
      if (-x + y > 0.5) lit += lum(i);
      else if (-x + y < -0.5) shaded += lum(i);
      if (lum(i) > fillLum * 1.6) glint++;
    }
    expect(lit).toBeGreaterThan(shaded * 1.15);
    expect(glint).toBeGreaterThan(0);
  });

  it('the prey is a dead caterpillar: a segmented body, a dark head to the east and short legs', () => {
    const g = buildPrey(RIM, FILL);
    const p = g.getAttribute('position');
    const c = g.getAttribute('color');
    const fill = new Color(FILL);
    const lum = (i: number): number => 0.2126 * c.getX(i) + 0.7152 * c.getY(i) + 0.0722 * c.getZ(i);
    const fillLum = 0.2126 * fill.r + 0.7152 * fill.g + 0.0722 * fill.b;
    // the back of the body: its highest vertices along x swell at each segment and pinch between
    const rings = PREY_SEGMENTS * 2;
    const profile = Array.from({ length: rings + 1 }, () => 0);
    for (let i = 0; i < p.count; i++) {
      const k = ((p.getX(i) - PREY_BODY[0]) / (PREY_BODY[1] - PREY_BODY[0])) * rings;
      if (Math.abs(k - Math.round(k)) > 1e-4 || k < -0.5 || k > rings + 0.5) continue;
      if (lum(i) < fillLum * 0.25 || p.getZ(i) <= LEG_Z + 1e-6) continue; // head, legs, mat
      profile[Math.round(k)] = Math.max(profile[Math.round(k)]!, p.getZ(i));
    }
    let humps = 0;
    for (let i = 1; i + 1 < profile.length; i++)
      if (profile[i]! > profile[i - 1]! && profile[i]! > profile[i + 1]!) humps++;
    expect(humps).toBe(PREY_SEGMENTS);
    expect(Math.max(...profile)).toBeGreaterThan(PREY_HEIGHT * 0.9);
    // the lit back shows the pure fill colour, never lighter (no white: the hue is the cue), and
    // the joints are dark grooves
    let brightest = 0;
    for (let i = 0; i < p.count; i++)
      if (p.getZ(i) > PREY_HEIGHT * 0.8) brightest = Math.max(brightest, lum(i));
    expect(brightest).toBeGreaterThan(fillLum * 0.9);
    for (let i = 0; i < c.count; i++) {
      if (p.getZ(i) <= PREY_FLOOR_Z * 0.8 + 1e-6) continue; // the rim band may be a pale colour
      expect(c.getX(i)).toBeLessThanOrEqual(fill.r + 1e-5);
    }
    expect(JOINT_SHADE).toBeLessThan(0.6);
    // legs: a pair under every segment, lying just above the mat, short, in the dark shade
    let legs = 0;
    for (let i = 0; i < p.count; i += 3) {
      if (![0, 1, 2].every((v) => Math.abs(p.getZ(i + v) - LEG_Z) < 1e-6)) continue;
      legs++;
      expect(c.getX(i)).toBeCloseTo(fill.r * LEG_SHADE, 5);
      expect(Math.abs(p.getY(i + 2) - p.getY(i))).toBeLessThan(0.25);
    }
    expect(legs).toBe(PREY_SEGMENTS * 2);
    // the head: darker than the body, past the neck, on the east side
    let head = 0;
    for (let i = 0; i < p.count; i++)
      if (p.getX(i) > PREY_BODY[1] + 0.02 && p.getZ(i) > LEG_Z + 0.02) {
        head++;
        expect(lum(i)).toBeLessThan(fillLum * 0.5);
      }
    expect(head).toBeGreaterThan(12);
    expect(p.count / 3).toBeLessThanOrEqual(190);
  });

  it('repaints the prey in place too', () => {
    const g = buildPrey(RIM, FILL);
    const arr = g.getAttribute('color').array;
    paintPileGeometry(g, 'prey', 0x111111, 0x222222);
    expect(g.getAttribute('color').array).toBe(arr);
    expect(hasColor(g, 0x111111)).toBe(true);
    expect(hasColor(g, RIM)).toBe(false);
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
