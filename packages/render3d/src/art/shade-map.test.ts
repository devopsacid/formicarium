import { describe, expect, it } from 'vitest';
import { FeatureKind, type TerrainObject } from '@formicarium/protocol';
import { sceneLight } from './lighting.ts';
import { moundSoup, MOUND_CREST, MOUND_INNER, MOUND_OUTER } from './mound-geometry.ts';
import {
  CANOPY_MAX_CM,
  CANOPY_REACH,
  CANOPY_STRENGTH,
  PILE_SHADE,
  SHADOW_MAX_CM,
  fillShadeMap,
  shadowDirection,
  stampCapsule,
  stampPileShade,
} from './shade-map.ts';
import { TRUNK_CUT_CM } from '../props.ts';
import { blockColors, fixtureColor, tableRing } from './block-colors.ts';
import {
  ART_DEPTH_CM,
  ART_GAIN,
  ART_H,
  ART_W,
  TOPSOIL_CM,
  bakeArtTexture,
} from './soil-texture.ts';
import { SKIRT_CM } from './terrain-shader.ts';

const TW = 100;
const TH = 100;
const CELL = 2;
const obj = (kind: number, o: Partial<TerrainObject> = {}): TerrainObject => ({
  kind,
  x: 100 * 256,
  y: 100 * 256,
  x2: 100 * 256,
  y2: 100 * 256,
  radiusPu: 6 * 256,
  heightHq: 400, // 10 cm
  variant: 0,
  ...o,
});
const at = (m: Uint8Array, xCm: number, yCm: number): number =>
  m[Math.floor(yCm / CELL) * TW + Math.floor(xCm / CELL)] as number;

describe('shade map', () => {
  const sun = sceneLight('light', 0, 'medium').sunDir;

  it('stamps a capsule: full inside, fading over the soft rim, never lighter than before', () => {
    const m = new Uint8Array(TW * TH);
    stampCapsule(m, TW, TH, CELL, 40, 40, 80, 40, 6, 0.5);
    expect(at(m, 60, 41)).toBe(128);
    expect(at(m, 60, 47)).toBeGreaterThan(0);
    expect(at(m, 60, 47)).toBeLessThan(128);
    expect(at(m, 60, 60)).toBe(0);
    stampCapsule(m, TW, TH, CELL, 40, 40, 80, 40, 6, 0.2);
    expect(at(m, 60, 41)).toBe(128);
  });

  it('casts away from the sun: down and to the right of the map, by the height', () => {
    const m = new Uint8Array(TW * TH);
    fillShadeMap([obj(FeatureKind.STONE)], 1, sun, TW, TH, CELL, m);
    expect(at(m, 101, 101)).toBeGreaterThan(150); // under the stone
    // the sun is in the upper left (scene x -, y +): the shadow reaches the lower right only
    expect(at(m, 109, 109)).toBeGreaterThan(60);
    expect(at(m, 91, 91)).toBeLessThan(at(m, 109, 109) / 2);
    expect(at(m, 60, 60)).toBe(0);
    // a tall stump's shadow is capped
    fillShadeMap([obj(FeatureKind.LOG, { heightHq: 12000 })], 1, sun, TW, TH, CELL, m);
    const far = 100 + SHADOW_MAX_CM / Math.SQRT2 + 14;
    expect(at(m, far, far)).toBe(0);
  });

  it('a cut tree tells its crown by a dappled shade round the stump, light and bounded', () => {
    const tree = obj(FeatureKind.TRUNK, { heightHq: 12000, radiusPu: 12 * 256, variant: 77 });
    const m = new Uint8Array(TW * TH);
    fillShadeMap([tree], 1, sun, TW, TH, CELL, m);
    const stump = new Uint8Array(TW * TH);
    fillShadeMap([{ ...tree, kind: FeatureKind.LOG }], 1, sun, TW, TH, CELL, stump);
    const reach = Math.min(CANOPY_MAX_CM, 12 * CANOPY_REACH);
    let extra = 0;
    const levels = new Set<number>();
    for (let y = 0; y < TH; y++)
      for (let x = 0; x < TW; x++) {
        const i = y * TW + x;
        if (m[i]! <= stump[i]!) continue;
        extra++;
        levels.add(m[i]!);
        // the dapple never darkens more than its strength, and stays inside the crown's reach
        expect(m[i]!).toBeLessThanOrEqual(Math.round(255 * CANOPY_STRENGTH));
        expect(Math.hypot((x + 0.5) * CELL - 100, (y + 0.5) * CELL - 100)).toBeLessThan(
          reach * 1.5 + 6,
        );
      }
    // a patchy shade over a good part of the crown, not one flat disc and not nothing
    expect(extra * CELL * CELL).toBeGreaterThan(0.25 * Math.PI * reach * reach);
    expect(levels.size).toBeGreaterThan(8);
    // more of it away from the sun (lower right) than towards it
    let towards = 0;
    let away = 0;
    for (let y = 0; y < TH; y++)
      for (let x = 0; x < TW; x++)
        if (m[y * TW + x]! > stump[y * TW + x]!) {
          if (x + y > 100) away++;
          else towards++;
        }
    expect(away).toBeGreaterThan(towards);
    // deterministic, and a stump (a LOG point) or a low trunk has no crown
    const again = new Uint8Array(TW * TH);
    fillShadeMap([tree], 1, sun, TW, TH, CELL, again);
    expect(again).toEqual(m);
    const low = new Uint8Array(TW * TH);
    fillShadeMap([{ ...tree, heightHq: 400 }], 1, sun, TW, TH, CELL, low);
    const lowStump = new Uint8Array(TW * TH);
    fillShadeMap(
      [{ ...tree, heightHq: 400, kind: FeatureKind.LOG }],
      1,
      sun,
      TW,
      TH,
      CELL,
      lowStump,
    );
    expect(low).toEqual(lowStump);
    expect(TRUNK_CUT_CM).toBeLessThan(300);
  });

  it('a food pile throws a contact patch and a short shadow away from the sun, by its size', () => {
    const dir = shadowDirection(sun);
    expect(Math.hypot(dir[0], dir[1])).toBeCloseTo(1, 6);
    expect(dir[0]).toBeGreaterThan(0); // map x +
    expect(dir[1]).toBeGreaterThan(0); // map y + (down the map)
    expect(dir[2]).toBeCloseTo(1 / Math.tan((52 * Math.PI) / 180), 3);
    const m = new Uint8Array(TW * TH);
    stampPileShade(m, TW, TH, CELL, dir, 100, 100, 10, 5);
    expect(at(m, 101, 101)).toBe(Math.round(255 * PILE_SHADE[1]));
    expect(at(m, 108, 108)).toBeGreaterThan(at(m, 92, 92));
    expect(at(m, 92, 92)).toBeGreaterThan(0);
    expect(at(m, 130, 130)).toBe(0);
    // a pile half eaten (smaller footprint) shades less ground
    const small = new Uint8Array(TW * TH);
    stampPileShade(small, TW, TH, CELL, dir, 100, 100, 5, 2.5);
    const area = (a: Uint8Array): number => a.reduce((n, v) => n + (v > 0 ? 1 : 0), 0);
    expect(area(small)).toBeLessThan(area(m) * 0.6);
  });

  it('follows the thinning of the props and clears what it held', () => {
    const m = new Uint8Array(TW * TH);
    fillShadeMap([obj(FeatureKind.LOG, { x2: 160 * 256 })], 1, sun, TW, TH, CELL, m);
    expect(at(m, 130, 104)).toBeGreaterThan(100);
    fillShadeMap([obj(FeatureKind.LOG, { x2: 160 * 256 })], 0, sun, TW, TH, CELL, m);
    expect(m.every((v) => v === 0)).toBe(true);
    fillShadeMap([obj(FeatureKind.WATER)], 1, sun, TW, TH, CELL, m);
    expect(m.every((v) => v === 0)).toBe(true);
  });
});

describe('block and fixture colours', () => {
  const lum = (h: number): number =>
    0.2126 * ((h >> 16) & 255) + 0.7152 * ((h >> 8) & 255) + 0.0722 * (h & 255);
  it('has a soil side per biome: topsoil darker than subsoil, shade darkens, in both themes', () => {
    for (const theme of ['dark', 'light'] as const)
      for (let biome = 0; biome < 4; biome++) {
        const b = blockColors(theme, biome);
        expect(lum(b.soilTop)).toBeLessThan(lum(b.soilSub));
        expect(lum(b.shade)).toBeLessThan(255);
        expect(b.tableAlpha).toBeGreaterThan(0);
        expect(b.tableAlpha).toBeLessThan(0.7);
      }
    expect(blockColors('light', 9)).toBe(blockColors('light', 0));
  });
  it('colours only the fixtures', () => {
    expect(fixtureColor('light', 'planter')).not.toBe(fixtureColor('dark', 'planter'));
    expect(fixtureColor('light', 'drum')).not.toBeNull();
    expect(fixtureColor('light', 'stone')).toBeNull();
  });
});

describe('entrance mound', () => {
  it('is a low crater round the hole marker: a crest between lip and foot, nothing over the hole', () => {
    const s = moundSoup();
    expect(s.p.length % 9).toBe(0);
    expect(s.p.length / 9).toBeLessThanOrEqual(120);
    let top = 0;
    let topR = 0;
    for (let i = 0; i < s.p.length; i += 3) {
      const r = Math.hypot(s.p[i]!, s.p[i + 1]!);
      expect(r).toBeGreaterThan(MOUND_INNER * 0.8);
      expect(r).toBeLessThan(MOUND_OUTER * 1.2);
      if (s.p[i + 2]! > top) {
        top = s.p[i + 2]!;
        topR = r;
      }
      expect(s.n[i + 2]).toBeGreaterThan(0); // every facet faces up
    }
    expect(top).toBeGreaterThan(0.8);
    expect(top).toBeLessThan(1.3);
    expect(Math.abs(topR - MOUND_CREST)).toBeLessThan(0.5);
    expect(moundSoup()).toEqual(s);
  });
});

describe('baked art texture', () => {
  const t = bakeArtTexture();
  const at = (x: number, y: number, ch: number): number => t[(y * ART_W + x) * 4 + ch] as number;
  const rowOf = (cm: number): number => Math.floor((cm / ART_DEPTH_CM) * ART_H);

  it('is one small RGBA image, the same bytes on every bake', () => {
    expect(t).toHaveLength(ART_W * ART_H * 4);
    expect(ART_W * ART_H * 4).toBeLessThanOrEqual(32768);
    expect(bakeArtTexture()).toEqual(t);
  });

  it('has topsoil above subsoil, with an edge that waves', () => {
    const edge: number[] = [];
    for (let x = 0; x < ART_W; x++) {
      expect(at(x, 0, 0)).toBeGreaterThan(240); // topsoil under the turf
      expect(at(x, rowOf(TOPSOIL_CM + 4), 0)).toBeLessThan(15); // subsoil below it
      let y = 0;
      while (at(x, y, 0) > 127) y++;
      edge.push(y);
    }
    expect(Math.max(...edge) - Math.min(...edge)).toBeGreaterThanOrEqual(2);
    // the block is at most 16 cm of skirt plus relief: well inside one repeat
    expect(ART_DEPTH_CM).toBeGreaterThan(SKIRT_CM * 2);
  });

  it('tiles along the side: the last column meets the first as smoothly as any neighbours', () => {
    let seam = 0;
    let inner = 0;
    for (let y = 0; y < ART_H; y++) {
      seam = Math.max(seam, Math.abs(at(ART_W - 1, y, 0) - at(0, y, 0)));
      for (let x = 1; x < ART_W; x++)
        inner = Math.max(inner, Math.abs(at(x, y, 0) - at(x - 1, y, 0)));
    }
    expect(seam).toBeLessThanOrEqual(inner);
  });

  it('keeps brightness in range, stones out of the topsoil and the blotch noise spread', () => {
    let lo = 255;
    let hi = 0;
    let sum = 0;
    let stones = 0;
    for (let y = 0; y < ART_H; y++)
      for (let x = 0; x < ART_W; x++) {
        const g = (at(x, y, 1) / 255) * ART_GAIN;
        expect(g).toBeGreaterThan(0.75);
        expect(g).toBeLessThanOrEqual(1.1001);
        if (at(x, y, 0) > 250) expect(at(x, y, 2)).toBeLessThan(8);
        if (at(x, y, 2) > 127) stones++;
        lo = Math.min(lo, at(x, y, 3));
        hi = Math.max(hi, at(x, y, 3));
        sum += at(x, y, 3);
      }
    expect(stones).toBeGreaterThan(20);
    expect(stones).toBeLessThan(ART_W * ART_H * 0.2);
    expect(lo).toBeLessThan(10);
    expect(hi).toBeGreaterThan(245);
    expect(sum / (ART_W * ART_H)).toBeGreaterThan(110);
    expect(sum / (ART_W * ART_H)).toBeLessThan(145);
  });
});

describe('table shadow frame', () => {
  it('is eight triangles round the world, facing up, with nothing under the block', () => {
    const W = 600;
    const H = 400;
    const M = 70;
    const { positions: p, index } = tableRing(W, H, M, -16);
    expect(p).toHaveLength(8 * 3);
    expect(index).toHaveLength(8 * 3);
    let area = 0;
    for (let t = 0; t < index.length; t += 3) {
      const [a, b, c] = [index[t]!, index[t + 1]!, index[t + 2]!].map((i) => [
        p[i * 3]!,
        p[i * 3 + 1]!,
      ]);
      const cross = (b![0]! - a![0]!) * (c![1]! - a![1]!) - (b![1]! - a![1]!) * (c![0]! - a![0]!);
      expect(cross).toBeGreaterThan(0); // counter-clockwise seen from above
      area += cross / 2;
      const cx = (a![0]! + b![0]! + c![0]!) / 3;
      const cy = (a![1]! + b![1]! + c![1]!) / 3;
      // scene y is mirrored: the world is x 0..W, y -H..0
      expect(cx > 0 && cx < W && cy < 0 && cy > -H).toBe(false);
    }
    expect(area).toBeCloseTo((W + 2 * M) * (H + 2 * M) - W * H, 6);
    for (let i = 2; i < p.length; i += 3) expect(p[i]).toBe(-16);
  });
});
