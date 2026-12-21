import { describe, expect, it } from 'vitest';
import {
  BODY_Z,
  SHADOW_ROWS,
  SHADOW_SEGS,
  SHADOW_VERTS,
  crossFlat,
  handleCueFlat,
  hunterSoups,
  shadowIndex,
  shadowOffset,
  shadowRowOf,
  srgbToLinear,
  stalkCueFlat,
  strikeCueFlat,
  wingFlat,
} from './predator-geometry.ts';

describe('hunter meshes', () => {
  const soups = hunterSoups();

  it('has one soup per hunter kind with whole triangles and a normal and shade per vertex', () => {
    expect(soups).toHaveLength(3);
    for (const s of soups) {
      expect(s.p.length % 9).toBe(0);
      expect(s.n.length).toBe(s.p.length);
      expect(s.c.length).toBe(s.p.length);
    }
  });

  it('stays low-poly (at most 400 triangles each) and finite', () => {
    for (const s of soups) {
      expect(s.p.length / 9).toBeLessThanOrEqual(400);
      expect(s.p.every(Number.isFinite)).toBe(true);
    }
  });

  it('has unit normals and shade factors in the prop range', () => {
    for (const s of soups) {
      for (let i = 0; i < s.n.length; i += 3)
        expect(Math.hypot(s.n[i]!, s.n[i + 1]!, s.n[i + 2]!)).toBeCloseTo(1, 4);
      for (const c of s.c) {
        expect(c).toBeGreaterThanOrEqual(0.7);
        expect(c).toBeLessThanOrEqual(1.15);
      }
    }
  });

  it('is one span long at most, stands on the ground and has its legs spread wide', () => {
    for (const s of soups) {
      let minZ = Infinity;
      let maxX = -Infinity;
      let minX = Infinity;
      let maxY = 0;
      for (let i = 0; i < s.p.length; i += 3) {
        minX = Math.min(minX, s.p[i]!);
        maxX = Math.max(maxX, s.p[i]!);
        maxY = Math.max(maxY, Math.abs(s.p[i + 1]!));
        minZ = Math.min(minZ, s.p[i + 2]!);
      }
      expect(maxX - minX).toBeLessThanOrEqual(1.1);
      expect(minZ).toBeGreaterThanOrEqual(-0.012);
      expect(minZ).toBeLessThanOrEqual(0.02);
      // legs are readable from above: wider than the body alone
      expect(maxY).toBeGreaterThan(0.25);
    }
  });

  it('puts the knees above the body centre line (legs bend up and out)', () => {
    for (const s of soups) {
      let maxZ = 0;
      for (let i = 2; i < s.p.length; i += 3) maxZ = Math.max(maxZ, s.p[i]!);
      expect(maxZ).toBeGreaterThan(BODY_Z);
    }
  });

  it('is mirrored across its axis (left and right legs match)', () => {
    for (const s of soups) {
      let left = 0;
      let right = 0;
      for (let i = 1; i < s.p.length; i += 3) {
        if (s.p[i]! > 0.01) left++;
        else if (s.p[i]! < -0.01) right++;
      }
      expect(Math.abs(left - right) / (left + right)).toBeLessThan(0.1);
    }
  });
});

describe('flat shapes', () => {
  it('are whole triangles on the ground plane', () => {
    for (const f of [stalkCueFlat(), strikeCueFlat(), handleCueFlat(), crossFlat(), wingFlat()]) {
      expect(f.p.length % 9).toBe(0);
      expect(f.p.length).toBeGreaterThan(0);
      for (let i = 2; i < f.p.length; i += 3) expect(f.p[i]).toBe(0);
    }
  });

  it('keep the cues inside the cue canvas (0.85 span)', () => {
    for (const f of [stalkCueFlat(), strikeCueFlat(), handleCueFlat()])
      for (let i = 0; i < f.p.length; i += 3)
        expect(Math.hypot(f.p[i]!, f.p[i + 1]!)).toBeLessThanOrEqual(0.85 + 1e-6);
  });
});

describe('the bird shadow grid', () => {
  it('indexes every vertex and nothing outside', () => {
    const idx = shadowIndex();
    expect(idx.length % 3).toBe(0);
    expect(Math.max(...idx)).toBe(SHADOW_VERTS - 1);
    expect(Math.min(...idx)).toBe(0);
    expect(new Set(idx).size).toBe(SHADOW_VERTS);
    expect(idx.length / 3).toBe(SHADOW_SEGS + (SHADOW_ROWS.length - 2) * SHADOW_SEGS * 2);
  });

  it('places the rows on circles of the row share and ends at the full radius', () => {
    const o = { x: 0, y: 0 };
    shadowOffset(0, o);
    expect(o).toEqual({ x: 0, y: 0 });
    for (let v = 1; v < SHADOW_VERTS; v++) {
      shadowOffset(v, o);
      const row = shadowRowOf(v);
      expect(Math.hypot(o.x, o.y)).toBeCloseTo(SHADOW_ROWS[row]![0], 6);
    }
    expect(SHADOW_ROWS.at(-1)![0]).toBe(1);
    // rows grow outwards and the last is clear
    for (let r = 1; r < SHADOW_ROWS.length; r++)
      expect(SHADOW_ROWS[r]![0]).toBeGreaterThan(SHADOW_ROWS[r - 1]![0]);
    expect(SHADOW_ROWS.at(-1)![2]).toBe(0);
  });
});

it('converts sRGB bytes to linear', () => {
  expect(srgbToLinear(0)).toBe(0);
  expect(srgbToLinear(255)).toBeCloseTo(1, 6);
  expect(srgbToLinear(128)).toBeCloseTo(0.2158, 3);
});
