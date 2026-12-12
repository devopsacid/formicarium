import { describe, expect, it } from 'vitest';
import {
  FEATURE_KIND_COUNT,
  FIXTURE_TERRAIN,
  TERRAIN_CHUNK_AREA,
  TERRAIN_CHUNK_CELLS,
  FeatureKind,
} from '@formicarium/protocol';
import { PALETTES, type CanvasTheme } from './tokens.ts';
import { contrastRatio } from './colony-palette.ts';
import { BIOME_IDS } from '@formicarium/protocol';
import {
  SHADE_MAX,
  SHADE_MIN,
  TERRAIN_COLORS,
  TERRAIN_PALETTES,
  WATER_COLORS,
  PROP_COLORS,
  propColor,
  CELL_VARIANT,
  cellVariant,
  terrainPalette,
  waterColors,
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

const THEMES = ['dark', 'light'] as const;
/** Kinds an ant never stands on: their colours are free of the band. */
const BLOCKING = new Set<number>([FeatureKind.WALL, FeatureKind.WATER, FeatureKind.TRUNK]);
const scale = (c: number, k: number): number => {
  const ch = (v: number): number => Math.min(255, Math.round(v * k));
  return (ch((c >> 16) & 255) << 16) | (ch((c >> 8) & 255) << 8) | ch(c & 255);
};
/** P2 meanings that must keep 3:1 on every walkable ground (ux-direction 8.2, environments 1.6). */
const MEANINGS: Record<CanvasTheme, (keyof (typeof PALETTES)['dark'])[]> = {
  dark: [
    'phFood',
    'phHome',
    'phNoEntry',
    'phAlarm',
    'colonyA',
    'colonyB',
    'food',
    'prey',
    'foodEdge',
    'preyEdge',
  ],
  // light: the food-trail glow and the pile fills are the known P2 limit (their rims carry them)
  light: ['phHome', 'phNoEntry', 'phAlarm', 'colonyA', 'colonyB', 'foodEdge', 'preyEdge'],
};
const walkable = (
  fn: (theme: CanvasTheme, biome: number, kind: number, c: number) => void,
): void => {
  for (const theme of THEMES)
    BIOME_IDS.forEach((_, b) => {
      terrainPalette(theme, b).forEach((c, kind) => {
        if (!BLOCKING.has(kind)) fn(theme, b, kind, c);
      });
    });
};
const lab = (rgb: number): [number, number, number] => {
  const lin = (v: number): number => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const r = lin((rgb >> 16) & 255);
  const g = lin((rgb >> 8) & 255);
  const b = lin(rgb & 255);
  const f = (t: number): number => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
};
const deltaE = (a: number, b: number): number => {
  const p = lab(a);
  const q = lab(b);
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
};
const hueOf = (rgb: number): number => {
  const [, a, b] = lab(rgb);
  return ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
};

describe('terrain colours', () => {
  it('has one colour per feature kind for every biome in both themes, distinct within a palette', () => {
    for (const theme of THEMES) {
      expect(TERRAIN_PALETTES[theme]).toHaveLength(BIOME_IDS.length);
      BIOME_IDS.forEach((_, b) => {
        const pal = terrainPalette(theme, b);
        expect(pal).toHaveLength(FEATURE_KIND_COUNT);
        expect(new Set(pal).size).toBe(FEATURE_KIND_COUNT);
        for (const c of pal) expect(c >= 0 && c <= 0xffffff).toBe(true);
      });
      expect(TERRAIN_COLORS[theme]).toBe(terrainPalette(theme, 0));
      expect(terrainPalette(theme, 9)).toBe(terrainPalette(theme, 0));
      expect(terrainColor(theme, FeatureKind.SAND, 2)).toBe(
        terrainPalette(theme, 2)[FeatureKind.SAND],
      );
    }
  });

  it('makes each biome its own: the four palettes differ in most walkable kinds', () => {
    for (const theme of THEMES)
      for (let a = 0; a < BIOME_IDS.length; a++)
        for (let b = a + 1; b < BIOME_IDS.length; b++) {
          const pa = terrainPalette(theme, a);
          const pb = terrainPalette(theme, b);
          const differ = pa.filter((c, k) => deltaE(c, pb[k] as number) > 2).length;
          expect(differ, `${theme} ${BIOME_IDS[a]} vs ${BIOME_IDS[b]}`).toBeGreaterThanOrEqual(5);
        }
  });

  it('keeps ants at 4.5:1 on every walkable ground, and 3:1 on its steepest hillshade', () => {
    walkable((theme, b, kind, c) => {
      const ant = PALETTES[theme].ant;
      const at = `${theme} ${BIOME_IDS[b]} kind ${kind}`;
      expect(contrastRatio(ant, c), at).toBeGreaterThanOrEqual(4.5);
      expect(
        contrastRatio(ant, scale(c, SHADE_MIN * (1 - CELL_VARIANT))),
        at,
      ).toBeGreaterThanOrEqual(3);
      expect(
        contrastRatio(ant, scale(c, SHADE_MAX * (1 + CELL_VARIANT))),
        at,
      ).toBeGreaterThanOrEqual(3);
    });
  });

  it('keeps every P2 map meaning at 3:1 on every walkable ground (CRACK joints: ants only)', () => {
    walkable((theme, b, kind, c) => {
      if (kind === FeatureKind.CRACK) return;
      for (const m of MEANINGS[theme])
        expect(
          contrastRatio(PALETTES[theme][m] as number, c),
          `${theme} ${BIOME_IDS[b]} kind ${kind} vs ${m}`,
        ).toBeGreaterThanOrEqual(3);
    });
  });

  it('keeps the light food-trail glow at least as visible as on the P2 reference ground, less 0.2', () => {
    const ref = contrastRatio(PALETTES.light.phFood, PALETTES.light.ground);
    walkable((theme, _b, kind, c) => {
      if (theme !== 'light' || kind === FeatureKind.CRACK) return;
      expect(contrastRatio(PALETTES.light.phFood, c)).toBeGreaterThanOrEqual(ref - 0.2);
    });
  });

  it('leaves the reserved hues free: no ground near sugar, Home green, no-entry pink or prey', () => {
    for (const theme of THEMES)
      BIOME_IDS.forEach((_, b) => {
        terrainPalette(theme, b).forEach((c, kind) => {
          const p = PALETTES[theme];
          for (const m of [p.food, p.phHome, p.phNoEntry, p.prey, p.phFood])
            expect(deltaE(c, m), `${theme} ${BIOME_IDS[b]} kind ${kind}`).toBeGreaterThan(20);
          // vegetation leans olive and yellow-green, never bluish green (CIELAB hue < 135 deg)
          if (
            kind === FeatureKind.SHORT_GRASS ||
            kind === FeatureKind.TALL_GRASS ||
            kind === FeatureKind.MOSS ||
            kind === FeatureKind.PLANT
          )
            expect(hueOf(c)).toBeLessThan(135);
        });
      });
  });

  it('paints water slate or peat grey-brown, never sky blue, deeper is darker', () => {
    for (const theme of THEMES)
      BIOME_IDS.forEach((_, b) => {
        const w = waterColors(theme, b);
        for (const c of [w.shallow, w.deep, w.shore]) {
          expect(deltaE(c, PALETTES[theme].food)).toBeGreaterThan(25);
          const [, a, bb] = lab(c);
          expect(Math.hypot(a, bb)).toBeLessThan(12); // low chroma: a grey, not a blue
        }
        expect(lab(w.deep)[0]).toBeLessThan(lab(w.shallow)[0]);
      });
    expect(WATER_COLORS.dark).toHaveLength(BIOME_IDS.length);
    expect(waterColors('light', -1)).toBe(waterColors('light', 0));
  });

  it('is lighter overall in the light theme', () => {
    const mean = (t: readonly number[]): number =>
      t.reduce((a, c) => a + ((c >> 16) & 255) + ((c >> 8) & 255) + (c & 255), 0) / t.length;
    BIOME_IDS.forEach((_, b) =>
      expect(mean(terrainPalette('light', b))).toBeGreaterThan(mean(terrainPalette('dark', b))),
    );
  });

  it('varies cells by a small, stable hash', () => {
    let lo = 2;
    let hi = 0;
    for (let y = 0; y < 64; y++)
      for (let x = 0; x < 64; x++) {
        const v = cellVariant(x, y);
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
        expect(cellVariant(x, y)).toBe(v);
      }
    expect(lo).toBeGreaterThanOrEqual(1 - CELL_VARIANT);
    expect(hi).toBeLessThanOrEqual(1 + CELL_VARIANT);
    expect(hi - lo).toBeGreaterThan(CELL_VARIANT);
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
    expect(hillshade(-9, -9)).toBe(SHADE_MIN);
    expect(hillshade(9, 9)).toBeLessThanOrEqual(SHADE_MAX);
    expect(hillshade(0.3, 0.3)).toBeGreaterThan(1.05);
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
    const v = cellVariant(30, 30);
    const ch = (s: number): number => Math.round(((c >> s) & 255) * v);
    expect(px(out, 30, 30)).toEqual([ch(16), ch(8), ch(0), 255]);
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
    // without the per-cell variant, cells either side of the border match
    const flat = (q: Uint8Array, x: number, cx: number): number =>
      (px(q, x, 20)[0] as number) / cellVariant(cx * 64 + x, 20);
    expect(Math.abs(flat(a, 63, 0) - flat(b, 0, 1))).toBeLessThan(1);
    expect(Math.abs(flat(a, 62, 0) - flat(a, 10, 0))).toBeLessThan(1);
  });

  it('tints wet environment cells and leaves dry ones alone', () => {
    const p = planes(64, 64, () => 1000, FeatureKind.SHORT_GRASS);
    p.waterHq = new Uint16Array(p.ew * p.eh);
    p.groundHq = new Uint16Array(p.ew * p.eh).fill(1000);
    p.waterHq[0] = 400; // environment cell (0,0): terrain cells 0..7
    const out = new Uint8Array(TERRAIN_CHUNK_AREA * 4);
    buildTerrainChunkRgba(p, 0, 0, 'dark', out);
    const wet = px(out, 3, 3);
    const grass = terrainColor('dark', FeatureKind.SHORT_GRASS);
    const tint = waterColors('dark', 0).deep; // 400 hq is past WATER_DEEP_HQ
    // the wet texel moved from grass towards the water tint
    const d = (q: number[], c: number): number =>
      Math.abs((q[0] as number) - ((c >> 16) & 255)) +
      Math.abs((q[1] as number) - ((c >> 8) & 255)) +
      Math.abs((q[2] as number) - (c & 255));
    expect(d(wet, tint)).toBeLessThan(d(wet, grass));
    const dry = px(out, 8, 3);
    expect(d(dry, grass)).toBeLessThan(12);
  });

  it('keeps the shape of a pond inside one environment cell: only texels below the water surface are tinted', () => {
    const p = planes(64, 64, (i) => (i % 64 < 4 ? 400 : 1000), FeatureKind.SHORT_GRASS);
    p.groundHq = new Uint16Array(p.ew * p.eh).fill(700);
    p.waterHq = new Uint16Array(p.ew * p.eh);
    p.waterHq[0] = 200; // surface 900: cells of height 400 are under it, cells of 1000 are not
    const out = new Uint8Array(TERRAIN_CHUNK_AREA * 4);
    buildTerrainChunkRgba(p, 0, 0, 'dark', out);
    const g = terrainColor('dark', FeatureKind.SHORT_GRASS);
    const off = (q: number[], v: number): number =>
      Math.abs((q[0] as number) - ((g >> 16) & 255) * v) +
      Math.abs((q[1] as number) - ((g >> 8) & 255) * v) +
      Math.abs((q[2] as number) - (g & 255) * v);
    expect(off(px(out, 1, 3), cellVariant(1, 3))).toBeGreaterThan(20); // under the surface: tinted
    expect(off(px(out, 6, 3), cellVariant(6, 3))).toBeLessThan(2);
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

describe('terrain palette per biome in the bake', () => {
  it('paints the same planes in the colours of the biome they carry', () => {
    const a = new Uint8Array(TERRAIN_CHUNK_AREA * 4);
    const b = new Uint8Array(TERRAIN_CHUNK_AREA * 4);
    const p = planes(64, 64, () => 1000, FeatureKind.BARE);
    buildTerrainChunkRgba(p, 0, 0, 'light', a);
    buildTerrainChunkRgba({ ...p, biome: 2 }, 0, 0, 'light', b);
    const want = terrainColor('light', FeatureKind.BARE, 2);
    expect(px(b, 5, 5)[0]).toBe(Math.round(((want >> 16) & 255) * cellVariant(5, 5)));
    expect(px(a, 5, 5)).not.toEqual(px(b, 5, 5));
  });

  it('allocates nothing per call (same buffer, repeated bakes)', () => {
    const out = new Uint8Array(TERRAIN_CHUNK_AREA * 4);
    const p = { ...planes(64, 64, (i) => 1000 + (i % 7) * 30, FeatureKind.MOSS), biome: 1 };
    buildTerrainChunkRgba(p, 0, 0, 'dark', out);
    const first = out.slice();
    for (let i = 0; i < 3; i++) buildTerrainChunkRgba(p, 0, 0, 'dark', out);
    expect(out).toEqual(first);
  });
});

describe('prop colours', () => {
  it('stand out from the ground kind under them and keep the reserved hues free', () => {
    const kinds = [
      FeatureKind.STONE,
      FeatureKind.LOG,
      FeatureKind.ROOT,
      FeatureKind.TALL_GRASS,
      FeatureKind.PLANT,
    ];
    for (const theme of THEMES)
      BIOME_IDS.forEach((_, b) => {
        for (const k of kinds) {
          const c = propColor(theme, b, k);
          const at = `${theme} ${BIOME_IDS[b]} kind ${k}`;
          expect(deltaE(c, terrainColor(theme, k, b)), at).toBeGreaterThan(10);
          const p = PALETTES[theme];
          for (const m of [p.food, p.phHome, p.phNoEntry, p.prey])
            expect(deltaE(c, m), at).toBeGreaterThan(20);
          if (k === FeatureKind.TALL_GRASS || k === FeatureKind.PLANT)
            expect(hueOf(c), at).toBeLessThan(135);
        }
        expect(propColor(theme, b, FeatureKind.TRUNK)).toBe(
          terrainColor(theme, FeatureKind.TRUNK, b),
        );
      });
    expect(PROP_COLORS.light).toHaveLength(BIOME_IDS.length);
  });
});
