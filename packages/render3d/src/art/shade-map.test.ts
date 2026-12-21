import { describe, expect, it } from 'vitest';
import { FeatureKind, type TerrainObject } from '@formicarium/protocol';
import { sceneLight } from './lighting.ts';
import { moundSoup, MOUND_CREST, MOUND_INNER, MOUND_OUTER } from './mound-geometry.ts';
import { SHADOW_MAX_CM, fillShadeMap, stampCapsule } from './shade-map.ts';
import { blockColors, fixtureColor } from './block-colors.ts';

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
    // a tall trunk's shadow is capped
    fillShadeMap([obj(FeatureKind.TRUNK, { heightHq: 12000 })], 1, sun, TW, TH, CELL, m);
    const far = 100 + SHADOW_MAX_CM / Math.SQRT2 + 14;
    expect(at(m, far, far)).toBe(0);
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
