import { describe, expect, it } from 'vitest';
import { BIOME_IDS, FeatureKind, type TerrainObject } from '@formicarium/protocol';
import { contrastRatio } from '@formicarium/render/colony-palette';
import { terrainPalette } from '@formicarium/render/terrain-colors';
import { PALETTES } from '@formicarium/render/tokens';
import { QUALITY_PRESETS } from '../lod.ts';
import { MATRIX_FLOATS, PROP_MESHES, buildProps, countProps, type PropSet } from '../props.ts';
import { minHeapGrowth } from '../test-heap.ts';
import { buildAntMeshData } from './ant-mesh.ts';
import {
  BIOME_LIGHT,
  FLAT_LIT,
  litFactor,
  moundViewScale,
  sceneLight,
  SUN_SHARE,
} from './lighting.ts';
import { propSoup } from './prop-geometry.ts';
import { blockColors } from './block-colors.ts';
import { MARK_SHADE_POWER, SHADE_STRENGTH, markShadeTint } from './shade-map.ts';
import { ANT_VS } from '../shaders.ts';
import { PROP_TINT_SPREAD, fillPropTints } from './prop-tints.ts';
import { TERRAIN_FS, TERRAIN_GRAIN, WATER_FS } from './terrain-shader.ts';

const THEMES = ['dark', 'light'] as const;
const scale = (c: number, k: number): number => {
  const ch = (v: number): number => Math.min(255, Math.round(v * k));
  return (ch((c >> 16) & 255) << 16) | (ch((c >> 8) & 255) << 8) | ch(c & 255);
};
const BLOCKING = new Set<number>([FeatureKind.WALL, FeatureKind.WATER, FeatureKind.TRUNK]);

describe('scene light', () => {
  it('lights flat ground with the theme factor in every biome and preset', () => {
    for (const theme of THEMES)
      BIOME_IDS.forEach((_, b) => {
        for (const p of QUALITY_PRESETS) {
          const l = sceneLight(theme, b, p);
          expect(Math.hypot(...l.sunDir)).toBeCloseTo(1, 6);
          expect(l.sunDir[2]).toBeGreaterThan(0.5); // above the horizon, never grazing
          expect(litFactor(l, [0, 0, 1])).toBeCloseTo(FLAT_LIT[theme], 3);
          // sun share sets the shading contrast: a slope facing away keeps the sky part only
          expect(litFactor(l, [0.7, -0.7, 0.14])).toBeCloseTo(
            FLAT_LIT[theme] * (1 - SUN_SHARE[p]),
            2,
          );
          expect(l.detail).toBe(p === 'low' ? 0 : 1);
        }
      });
    expect(FLAT_LIT.dark).toBeLessThanOrEqual(1);
    expect(FLAT_LIT.light).toBeGreaterThanOrEqual(1);
  });

  it('keeps ants 4.5:1 and the trail and colony colours 3:1 on flat lit ground in 3D', () => {
    for (const theme of THEMES) {
      const p = PALETTES[theme];
      const marks =
        theme === 'dark'
          ? [p.phHome, p.phNoEntry, p.colonyA, p.colonyB, p.phFood]
          : [p.phHome, p.phNoEntry, p.colonyA, p.colonyB];
      BIOME_IDS.forEach((_, b) =>
        terrainPalette(theme, b).forEach((c, kind) => {
          if (BLOCKING.has(kind) || kind === FeatureKind.CRACK) return;
          const lit = scale(c, FLAT_LIT[theme]);
          expect(contrastRatio(p.ant, lit)).toBeGreaterThanOrEqual(4.5);
          for (const m of marks) expect(contrastRatio(m, lit)).toBeGreaterThanOrEqual(3);
        }),
      );
    }
  });

  it('keeps ants 4.5:1 and the trail and colony colours 3:1 inside a prop shadow, at every depth', () => {
    const tint = (hex: number, t: readonly number[]): number => {
      const ch = (v: number, k: number): number => Math.min(255, Math.round(v * k));
      return (
        (ch((hex >> 16) & 255, t[0]!) << 16) |
        (ch((hex >> 8) & 255, t[1]!) << 8) |
        ch(hex & 255, t[2]!)
      );
    };
    let worstBefore = 99;
    for (const theme of THEMES) {
      const p = PALETTES[theme];
      const marks =
        theme === 'dark'
          ? [p.phHome, p.phNoEntry, p.colonyA, p.colonyB, p.phFood]
          : [p.phHome, p.phNoEntry, p.colonyA, p.colonyB];
      BIOME_IDS.forEach((_, b) => {
        const shade = blockColors(theme, b).shade;
        const full = [16, 8, 0].map((sh) => ((shade >> sh) & 255) / 255);
        const mark = markShadeTint(theme, shade, [0, 0, 0]);
        if (theme === 'dark') expect(mark).toEqual([1, 1, 1]);
        else mark.forEach((v, k) => expect(v).toBeCloseTo(Math.pow(full[k]!, MARK_SHADE_POWER), 6));
        // the shaders mix towards the tints by the shade value: 0 (open ground) .. 1 (the darkest stamp)
        for (const depth of [0, 0.25, 0.5, 0.75, 1]) {
          const at = (t: readonly number[], k = 1): number[] =>
            t.map((v) => (1 + (v - 1) * depth) * k);
          terrainPalette(theme, b).forEach((c, kind) => {
            if (BLOCKING.has(kind) || kind === FeatureKind.CRACK) return;
            const ground = tint(c, at(full, FLAT_LIT[theme]));
            expect(contrastRatio(tint(p.ant, at(mark)), ground)).toBeGreaterThanOrEqual(4.5);
            for (const m of marks) {
              expect(contrastRatio(tint(m, at(mark)), ground)).toBeGreaterThanOrEqual(3);
              if (theme === 'light' && depth === 1)
                worstBefore = Math.min(worstBefore, contrastRatio(m, ground));
            }
          });
        }
      });
    }
    // the rule is needed: with untinted marks the light theme fell under 3:1 in a full shadow
    expect(worstBefore).toBeLessThan(3);
    for (const s of Object.values(SHADE_STRENGTH))
      for (const v of s) expect(v).toBeLessThanOrEqual(1);
    // the ant shader and the terrain shader both apply it
    expect(TERRAIN_FS).toContain('o.rgb * mark');
    expect(TERRAIN_FS).toContain('dn.rgb * mark');
    expect(ANT_VS).toContain('uMarkShade, fract(iAnt.w)');
    expect(ANT_VS).not.toContain('uShade');
  });

  it('has a mound view scale per biome in 1..3 (ADR-012 G7)', () => {
    expect(BIOME_LIGHT).toHaveLength(BIOME_IDS.length);
    BIOME_IDS.forEach((_, b) => {
      expect(moundViewScale(b)).toBeGreaterThanOrEqual(1);
      expect(moundViewScale(b)).toBeLessThanOrEqual(3);
    });
    expect(moundViewScale(1)).toBeGreaterThan(moundViewScale(0)); // the wood-ant mound is the hero
  });
});

describe('terrain shader art', () => {
  it('has a grain entry for every kind, gentle enough to keep the contrast band', () => {
    expect(TERRAIN_GRAIN).toHaveLength(19);
    for (const [amp, perCm] of TERRAIN_GRAIN) {
      expect(amp).toBeGreaterThan(0);
      expect(amp).toBeLessThanOrEqual(0.15);
      expect(perCm).toBeGreaterThan(0.3);
    }
  });

  it('declares the uniforms the layer feeds and no texture beyond the five it binds', () => {
    for (const u of [
      'uPalette[19]',
      'uGrain[19]',
      'uDetail',
      'uDetailFar',
      'uSunDir',
      'uOverlay',
      'uShade',
      'uArt',
      'uSoilTop',
      'uSoilSub',
    ])
      expect(TERRAIN_FS).toContain(u);
    for (const u of ['uWaterTint', 'uWaterDeep', 'uWaterShore', 'cameraPosition'])
      expect(WATER_FS).toContain(u);
    // feature, overlay, density, the props' ground shade and the baked art texture (the height
    // is the vertex shader's)
    expect((TERRAIN_FS.match(/sampler2D/g) ?? []).length).toBe(5);
    // noise budget: the warp (2), the blotch fallback hash and the grain; the soil cut and the
    // blotches are texture fetches (a software rasteriser runs both sides of every branch)
    expect((TERRAIN_FS.match(/vnoise\(/g) ?? []).length - 1).toBe(3);
    expect(WATER_FS).toContain('mix(0.4, 0.8, t)'); // the 2D water alpha range
  });
});

const tris = (m: string): number => propSoup(m as (typeof PROP_MESHES)[number]).p.length / 9;

describe('prop geometry', () => {
  it('stays low-poly, finite and fully shaded', () => {
    const budget: Record<string, number> = {
      stone: 80,
      log: 42,
      root: 30,
      trunk: 70,
      cards: 7,
      wall: 10,
      frond: 28,
      planter: 150,
      drum: 110,
    };
    for (const mesh of PROP_MESHES) {
      const s = propSoup(mesh);
      expect(s.p.length % 9).toBe(0);
      expect(s.n.length).toBe(s.p.length);
      expect(s.c.length).toBe(s.p.length);
      expect(tris(mesh), mesh).toBeLessThanOrEqual(budget[mesh] as number);
      for (const v of s.p) expect(Number.isFinite(v)).toBe(true);
      for (let i = 0; i < s.n.length; i += 3)
        expect(Math.hypot(s.n[i]!, s.n[i + 1]!, s.n[i + 2]!)).toBeCloseTo(1, 4);
      for (const c of s.c) {
        expect(c).toBeGreaterThan(0.4);
        expect(c).toBeLessThan(1.6);
      }
    }
  });

  it('keeps the unit conventions of writePropMatrix', () => {
    const box = (mesh: (typeof PROP_MESHES)[number]): number[] => {
      const p = propSoup(mesh).p;
      const lo = [Infinity, Infinity, Infinity];
      const hi = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < p.length; i++) {
        lo[i % 3] = Math.min(lo[i % 3]!, p[i]!);
        hi[i % 3] = Math.max(hi[i % 3]!, p[i]!);
      }
      return [...lo, ...hi];
    };
    const [sx0, , , sx1, , sz1] = box('stone');
    expect(sx1! - sx0!).toBeLessThan(2.4);
    expect(sz1).toBeLessThan(1.2);
    const [lx0, , , lx1] = box('log');
    expect(lx0).toBeCloseTo(-0.5, 6);
    expect(lx1).toBeCloseTo(0.5, 6);
    const [, , tz0, , , tz1] = box('trunk');
    expect(tz0).toBeCloseTo(0, 6);
    expect(tz1).toBeCloseTo(1, 6);
    const [, , cz0, , , cz1] = box('cards');
    expect(cz0).toBe(0);
    expect(cz1).toBeLessThanOrEqual(1);
    expect(box('wall')).toEqual([-0.5, -1, -0.5, 0.5, 1, 0.5]);
  });

  it('is deterministic', () => {
    expect(propSoup('stone')).toEqual(propSoup('stone'));
  });
});

describe('ant mesh', () => {
  it('has head, mesosoma, petiole, gaster, six legs, two antennae and the crumb within 120 triangles', () => {
    const m = buildAntMeshData();
    expect(m.indices.length / 3).toBeLessThanOrEqual(120);
    expect(m.indices.length / 3).toBeGreaterThanOrEqual(100);
    let maxX = -Infinity;
    let minX = Infinity;
    let maxY = 0;
    for (let i = 0; i < m.positions.length; i += 3) {
      maxX = Math.max(maxX, m.positions[i]!);
      minX = Math.min(minX, m.positions[i]!);
      maxY = Math.max(maxY, Math.abs(m.positions[i + 1]!));
    }
    expect(maxX - minX).toBeGreaterThan(0.9);
    expect(maxX - minX).toBeLessThan(1.15);
    expect(maxY).toBeGreaterThan(0.35); // legs splay out wider than the body
    for (let i = 0; i < m.normals.length; i += 3)
      expect(Math.hypot(m.normals[i]!, m.normals[i + 1]!, m.normals[i + 2]!)).toBeCloseTo(1, 4);
    // no degenerate triangle
    for (let t = 0; t < m.indices.length; t += 3) {
      const [a, b, c] = [m.indices[t]!, m.indices[t + 1]!, m.indices[t + 2]!];
      expect(a !== b && b !== c && a !== c).toBe(true);
    }
  });
});

const obj = (kind: number, i: number): TerrainObject => ({
  kind,
  x: (10 + i) * 256,
  y: (20 + i) * 256,
  x2: (14 + i) * 256,
  y2: (20 + i) * 256,
  radiusPu: 512,
  heightHq: 200,
  variant: (i * 37) & 255,
});

describe('prop tints', () => {
  const objects = [
    FeatureKind.STONE,
    FeatureKind.TALL_GRASS,
    FeatureKind.PLANT,
    FeatureKind.LOG,
    FeatureKind.WATER,
    FeatureKind.STONE,
    FeatureKind.TRUNK,
    FeatureKind.ROOT,
    FeatureKind.WALL,
    FeatureKind.TALL_GRASS,
  ].map(obj);
  const caps = countProps(objects);

  it('writes one colour per instance buildProps keeps, in the same order and counts', () => {
    for (const density of [0.25, 0.5, 1]) {
      const set: PropSet = {
        counts: PROP_MESHES.map(() => 0),
        matrices: caps.map((c) => new Float32Array(c * MATRIX_FLOATS)),
      };
      buildProps(objects, density, () => 0, set);
      const out = caps.map((c) => new Float32Array(c * 3));
      const counts = fillPropTints(
        objects,
        density,
        'dark',
        0,
        out,
        PROP_MESHES.map(() => 0),
      );
      expect(counts).toEqual(set.counts);
      for (const a of out) for (const v of a) expect(v >= 0 && v <= 1).toBe(true);
    }
  });

  it('follows theme and biome, and varies per object within the spread', () => {
    const run = (theme: 'dark' | 'light', biome: number): Float32Array[] => {
      const out = caps.map((c) => new Float32Array(c * 3));
      fillPropTints(
        objects,
        1,
        theme,
        biome,
        out,
        PROP_MESHES.map(() => 0),
      );
      return out;
    };
    const stone = PROP_MESHES.indexOf('stone');
    const d = run('dark', 0)[stone] as Float32Array;
    const l = run('light', 0)[stone] as Float32Array;
    const s = run('dark', 2)[stone] as Float32Array;
    expect(l[0]).toBeGreaterThan(d[0] as number);
    expect(s[0]).not.toBe(d[0]);
    expect(d[0]).not.toBe(d[3]); // two stones, two variants
    expect(Math.abs((d[0] as number) / (d[3] as number) - 1)).toBeLessThan(5 * PROP_TINT_SPREAD);
  });

  it('allocates nothing when it rewrites the colours', () => {
    const out = caps.map((c) => new Float32Array(c * 3));
    const counts = PROP_MESHES.map(() => 0);
    expect(
      minHeapGrowth(() => fillPropTints(objects, 1, 'light', 1, out, counts), 20_000),
    ).toBeLessThan(64 * 1024);
  });
});
