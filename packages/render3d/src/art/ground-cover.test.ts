import { describe, expect, it } from 'vitest';
import { FeatureKind } from '@formicarium/protocol';
import {
  CHIP_LIFT_CM,
  COVER_DENSITY,
  COVER_MAX,
  COVER_MESHES,
  COVER_MIN_ZOOM,
  COVER_RULES,
  buildCover,
  chipSoup,
  coverColor,
  coverShown,
  createCoverSet,
  fillCoverTints,
  sprigSoup,
} from './ground-cover.ts';

const TW = 300;
const TH = 300;
const plane = (kind: number): Uint8Array => new Uint8Array(TW * TH).fill(kind);
const SPRIG = COVER_MESHES.indexOf('sprig');
const CHIP = COVER_MESHES.indexOf('chip');

describe('ground cover', () => {
  it('has rules for the four biomes, small enough to leave ants in view', () => {
    expect(COVER_RULES).toHaveLength(4);
    for (const rules of COVER_RULES)
      for (const r of Object.values(rules)) {
        if (r === undefined) continue;
        expect(r.chance).toBeGreaterThan(0);
        expect(r.chance).toBeLessThanOrEqual(0.6);
        expect(r.size[1]).toBeLessThanOrEqual(3.5);
        expect(r.size[0]).toBeGreaterThan(0.3);
      }
    expect(COVER_DENSITY.low).toBe(0);
    expect(COVER_DENSITY.high).toBe(1);
  });

  it('scatters by kind: sprigs on a lawn, chips on leaf litter, nothing on paving or water', () => {
    const set = createCoverSet();
    buildCover(plane(FeatureKind.SHORT_GRASS), TW, TH, 2, () => 5, 0, 1, set);
    expect(set.counts[SPRIG]).toBeGreaterThan(900);
    expect(set.counts[SPRIG]).toBeLessThanOrEqual(COVER_MAX);
    expect(set.counts[CHIP]).toBe(0);
    // a sprig stands on the ground, inside the world, mirrored in y
    const m = set.matrices[SPRIG]!;
    expect(m[12]).toBeGreaterThanOrEqual(0);
    expect(m[12]).toBeLessThanOrEqual(600);
    expect(m[13]).toBeLessThanOrEqual(0);
    expect(m[14]).toBe(5);
    expect(set.kinds[SPRIG]![0]).toBe(FeatureKind.SHORT_GRASS);

    buildCover(plane(FeatureKind.LEAF_LITTER), TW, TH, 2, () => 5, 1, 1, set);
    expect(set.counts[SPRIG]).toBe(0);
    expect(set.counts[CHIP]).toBeGreaterThan(2000);
    expect(set.matrices[CHIP]![14]).toBeCloseTo(5 + CHIP_LIFT_CM, 5);
    expect(CHIP_LIFT_CM).toBeLessThan(0.08); // under the ants

    for (const kind of [FeatureKind.PAVING, FeatureKind.WATER, FeatureKind.WALL]) {
      buildCover(plane(kind), TW, TH, 2, () => 0, 3, 1, set);
      expect(set.counts).toEqual([0, 0]);
    }
  });

  it('thins with the preset, draws none on low, and is the same on every build', () => {
    const a = createCoverSet();
    const b = createCoverSet();
    const lawn = plane(FeatureKind.SHORT_GRASS);
    buildCover(lawn, TW, TH, 2, () => 0, 0, 1, a);
    buildCover(lawn, TW, TH, 2, () => 0, 0, COVER_DENSITY.medium, b);
    expect(b.counts[SPRIG]).toBeLessThan(a.counts[SPRIG]! * 0.5);
    expect(b.counts[SPRIG]).toBeGreaterThan(a.counts[SPRIG]! * 0.3);
    const again = createCoverSet();
    buildCover(lawn, TW, TH, 2, () => 0, 0, 1, again);
    expect(again.counts).toEqual(a.counts);
    expect(again.matrices[SPRIG]!.subarray(0, 160)).toEqual(a.matrices[SPRIG]!.subarray(0, 160));
    buildCover(lawn, TW, TH, 2, () => 0, 0, COVER_DENSITY.low, a);
    expect(a.counts).toEqual([0, 0]);
  });

  it('tints from the biome and theme, varied per instance, without new buffers', () => {
    const set = createCoverSet();
    buildCover(plane(FeatureKind.SHORT_GRASS), TW, TH, 2, () => 0, 0, 1, set);
    const out = COVER_MESHES.map(() => new Float32Array(COVER_MAX * 3));
    fillCoverTints(set, 'light', 0, out);
    const light = out[SPRIG]!.slice(0, 6);
    fillCoverTints(set, 'dark', 0, out);
    expect(out[SPRIG]![1]).toBeLessThan(light[1]!);
    expect(light[1]).not.toBe(light[4]);
    expect(coverColor('light', 0, FeatureKind.SHORT_GRASS)).not.toBe(
      coverColor('light', 2, FeatureKind.SHORT_GRASS),
    );
  });

  it('keeps the cover cheap: two flat triangles a chip, three blades a sprig, both wound upwards', () => {
    const chip = chipSoup();
    expect(chip.p.length / 9).toBe(2);
    for (let i = 2; i < chip.n.length; i += 3) expect(chip.n[i]).toBe(1);
    const sprig = sprigSoup();
    expect(sprig.p.length / 9).toBe(3);
    for (const s of [chip, sprig]) {
      for (const c of s.c) expect(c > 0.4 && c < 1.6).toBe(true);
      for (let i = 0; i < s.n.length; i += 3) {
        expect(Math.hypot(s.n[i]!, s.n[i + 1]!, s.n[i + 2]!)).toBeCloseTo(1, 5);
        expect(s.n[i + 2]).toBeGreaterThan(0.9);
      }
    }
    // the chip's two halves are counter-clockwise seen from above (front faces up)
    for (let t = 0; t < 2; t++) {
      const [ax, ay, , bx, by, , cx, cy] = chip.p.slice(t * 9, t * 9 + 9) as number[];
      expect((bx! - ax!) * (cy! - ay!) - (by! - ay!) * (cx! - ax!)).toBeGreaterThan(0);
    }
    // a sprig stands up from the ground and stays inside its unit radius
    const tips = [0, 1, 2].map((i) => sprig.p.slice(i * 9 + 6, i * 9 + 9));
    for (const [x, y, z] of tips) {
      expect(Math.hypot(x!, y!)).toBeLessThanOrEqual(1);
      expect(z).toBeGreaterThan(0.5);
    }
  });

  it('is drawn only when the camera is close enough to see it', () => {
    expect(coverShown(COVER_MIN_ZOOM - 0.01)).toBe(false);
    expect(coverShown(COVER_MIN_ZOOM)).toBe(true);
    // the smallest sprig (1 cm) is at least 1.5 px there, and the default whole-world view is below it
    expect(COVER_MIN_ZOOM).toBeGreaterThanOrEqual(1.5);
    expect(COVER_MIN_ZOOM).toBeLessThanOrEqual(2.5);
  });
});
