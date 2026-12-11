import { describe, expect, it } from 'vitest';
import {
  FEATURE_KIND_COUNT,
  FIXTURE_TERRAIN,
  TERRAIN_CHUNK_AREA,
  TERRAIN_CHUNK_CELLS,
  FeatureKind,
} from '@formicarium/protocol';
import {
  TERRAIN_COLORS,
  WATER_ALPHA_MAX,
  WATER_ALPHA_MIN,
  WATER_DEEP_HQ,
  buildTerrainChunkRgba,
  hillshade,
  terrainColor,
  waterAlpha,
  type TerrainPlanes,
} from './terrain-colors.ts';

const planes = (tw: number, th: number, fill: (i: number) => number, kind = 0): TerrainPlanes => ({
  tw,
  th,
  heightHq: Uint16Array.from({ length: tw * th }, (_, i) => fill(i)),
  feature: new Uint8Array(tw * th).fill(kind),
  ew: Math.ceil(tw / 8),
  eh: Math.ceil(th / 8),
  waterHq: null,
  groundHq: null,
});
const px = (a: Uint8Array, x: number, y: number): number[] => {
  const o = (y * TERRAIN_CHUNK_CELLS + x) * 4;
  return [a[o] as number, a[o + 1] as number, a[o + 2] as number, a[o + 3] as number];
};
const lum = (c: number[]): number => (c[0] as number) + (c[1] as number) + (c[2] as number);

describe('terrain colours', () => {
  it('has one colour per feature kind in both themes, and they are all distinct per theme', () => {
    for (const theme of ['dark', 'light'] as const) {
      expect(TERRAIN_COLORS[theme]).toHaveLength(FEATURE_KIND_COUNT);
      expect(new Set(TERRAIN_COLORS[theme]).size).toBe(FEATURE_KIND_COUNT);
    }
  });

  it('keeps water bluer than the ground and grass greener than soil in both themes', () => {
    for (const theme of ['dark', 'light'] as const) {
      const w = terrainColor(theme, FeatureKind.WATER);
      expect(w & 255).toBeGreaterThan((w >> 16) & 255);
      const g = terrainColor(theme, FeatureKind.SHORT_GRASS);
      expect((g >> 8) & 255).toBeGreaterThan((g >> 16) & 255);
    }
  });

  it('is lighter overall in the light theme', () => {
    const mean = (t: readonly number[]): number =>
      t.reduce((a, c) => a + ((c >> 16) & 255) + ((c >> 8) & 255) + (c & 255), 0) / t.length;
    expect(mean(TERRAIN_COLORS.light)).toBeGreaterThan(mean(TERRAIN_COLORS.dark));
  });

  it('gives an unknown kind magenta instead of throwing', () => {
    expect(terrainColor('dark', 40)).toBe(0xff00ff);
    expect(terrainColor('dark', -1)).toBe(0xff00ff);
  });

  it('shades flat ground 1, slopes facing the light up and slopes facing away down, within bounds', () => {
    expect(hillshade(0, 0)).toBeCloseTo(1, 10);
    // light comes from the upper left: ground rising to the right/down faces it
    expect(hillshade(0.05, 0.05)).toBeGreaterThan(1);
    expect(hillshade(-0.05, -0.05)).toBeLessThan(1);
    expect(hillshade(-9, -9)).toBeGreaterThanOrEqual(0.55);
    expect(hillshade(9, 9)).toBeLessThanOrEqual(1.45);
  });

  it('maps depth to a tint opacity: none when dry, rising with depth and capped', () => {
    expect(waterAlpha(0)).toBe(0);
    expect(waterAlpha(1)).toBeGreaterThanOrEqual(WATER_ALPHA_MIN);
    expect(waterAlpha(WATER_DEEP_HQ / 2)).toBeGreaterThan(waterAlpha(1));
    expect(waterAlpha(60_000)).toBe(WATER_ALPHA_MAX);
  });
});

describe('terrain chunk texels', () => {
  it('paints a flat chunk with the plain kind colour, opaque', () => {
    const out = new Uint8Array(TERRAIN_CHUNK_AREA * 4);
    buildTerrainChunkRgba(
      planes(64, 64, () => 1000, FeatureKind.SAND),
      0,
      0,
      'dark',
      out,
    );
    const c = terrainColor('dark', FeatureKind.SAND);
    expect(px(out, 30, 30)).toEqual([(c >> 16) & 255, (c >> 8) & 255, c & 255, 255]);
  });

  it('is transparent beyond the world edge', () => {
    const out = new Uint8Array(TERRAIN_CHUNK_AREA * 4).fill(9);
    buildTerrainChunkRgba(
      planes(70, 66, () => 0),
      1,
      1,
      'dark',
      out,
    );
    expect(px(out, 5, 1)[3]).toBe(255); // cell (69, 65) is in the world
    expect(px(out, 6, 1)[3]).toBe(0);
    expect(px(out, 5, 2)[3]).toBe(0);
  });

  it('shades a ramp: a face towards the light is lighter than one away from it', () => {
    const out = new Uint8Array(TERRAIN_CHUNK_AREA * 4);
    // a hill along x: rises to the middle, falls after
    const p = planes(64, 64, (i) => {
      const x = i % 64;
      return 5000 + (x < 32 ? x : 64 - x) * 40;
    });
    buildTerrainChunkRgba(p, 0, 0, 'dark', out);
    expect(lum(px(out, 16, 10))).toBeGreaterThan(lum(px(out, 48, 10))); // rising east = facing the light
    expect(lum(px(out, 8, 10))).toBeGreaterThan(lum(px(out, 56, 10)));
  });

  it('reads the neighbour chunk across the border (no seam on a uniform slope)', () => {
    const p = planes(128, 64, (i) => 5000 + (i % 128) * 30);
    const a = new Uint8Array(TERRAIN_CHUNK_AREA * 4);
    const b = new Uint8Array(TERRAIN_CHUNK_AREA * 4);
    buildTerrainChunkRgba(p, 0, 0, 'dark', a);
    buildTerrainChunkRgba(p, 1, 0, 'dark', b);
    expect(px(a, 63, 20)).toEqual(px(b, 0, 20));
    expect(px(a, 62, 20)).toEqual(px(a, 10, 20));
  });

  it('tints wet environment cells and leaves dry ones alone', () => {
    const p = planes(64, 64, () => 1000, FeatureKind.SHORT_GRASS);
    p.waterHq = new Uint16Array(p.ew * p.eh);
    p.groundHq = new Uint16Array(p.ew * p.eh).fill(1000);
    p.waterHq[0] = 400; // environment cell (0,0): terrain cells 0..7
    const out = new Uint8Array(TERRAIN_CHUNK_AREA * 4);
    buildTerrainChunkRgba(p, 0, 0, 'dark', out);
    const wet = px(out, 3, 3);
    const dry = px(out, 20, 20);
    expect(wet[2]).toBeGreaterThan(dry[2] as number);
    expect(wet[0]).toBeLessThan(dry[0] as number);
    expect(px(out, 8, 3)).toEqual(dry);
  });

  it('keeps the shape of a pond inside one environment cell: only texels below the water surface are tinted', () => {
    const p = planes(64, 64, (i) => (i % 64 < 4 ? 400 : 1000), FeatureKind.SHORT_GRASS);
    p.groundHq = new Uint16Array(p.ew * p.eh).fill(700);
    p.waterHq = new Uint16Array(p.ew * p.eh);
    p.waterHq[0] = 200; // surface 900: cells of height 400 are under it, cells of 1000 are not
    const out = new Uint8Array(TERRAIN_CHUNK_AREA * 4);
    buildTerrainChunkRgba(p, 0, 0, 'dark', out);
    expect(px(out, 1, 3)[2]).toBeGreaterThan(px(out, 6, 3)[2] as number);
    expect(px(out, 6, 3)).toEqual(px(out, 20, 20));
  });

  it('rejects a wrong buffer size', () => {
    expect(() =>
      buildTerrainChunkRgba(
        planes(64, 64, () => 0),
        0,
        0,
        'dark',
        new Uint8Array(4),
      ),
    ).toThrow();
    void FIXTURE_TERRAIN;
  });
});
