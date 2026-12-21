import { describe, expect, it } from 'vitest';
import { FeatureKind, type TerrainObject } from '@formicarium/protocol';
import {
  MATRIX_FLOATS,
  PROP_MESHES,
  buildProps,
  countProps,
  LOG_COVER,
  keepMesh,
  URBAN_BIOME,
  keepProp,
  propMeshFor,
  propMeshOf,
  propViewHeight,
  TRUNK_CUT_CM,
  writePropMatrix,
  type PropSet,
} from './props.ts';

const obj = (kind: number, o: Partial<TerrainObject> = {}): TerrainObject => ({
  kind,
  x: 100 * 256,
  y: 50 * 256,
  x2: 100 * 256,
  y2: 50 * 256,
  radiusPu: 2 * 256,
  heightHq: 400, // 10 cm
  variant: 0,
  ...o,
});

describe('propMeshOf', () => {
  it('maps the object kinds to meshes and ignores the rest', () => {
    expect(propMeshOf(FeatureKind.STONE)).toBe('stone');
    expect(propMeshOf(FeatureKind.LOG)).toBe('log');
    expect(propMeshOf(FeatureKind.TRUNK)).toBe('trunk');
    expect(propMeshOf(FeatureKind.PLANT)).toBe('cards');
    expect(propMeshOf(FeatureKind.TALL_GRASS)).toBe('cards');
    expect(propMeshOf(FeatureKind.WALL)).toBe('wall');
    expect(propMeshOf(FeatureKind.WATER)).toBeNull();
  });
});

describe('propMeshFor', () => {
  it('draws point logs as stumps, point walls as drums, and plants as fronds or potted', () => {
    const seg = { x2: 140 * 256 };
    expect(propMeshFor(obj(FeatureKind.LOG, seg), 0)).toBe('log');
    expect(propMeshFor(obj(FeatureKind.LOG), 1)).toBe('trunk');
    expect(propMeshFor(obj(FeatureKind.WALL, seg), 3)).toBe('wall');
    expect(propMeshFor(obj(FeatureKind.WALL), 3)).toBe('drum');
    expect(propMeshFor(obj(FeatureKind.PLANT), 1)).toBe('frond');
    expect(propMeshFor(obj(FeatureKind.PLANT), URBAN_BIOME)).toBe('planter');
    expect(propMeshFor(obj(FeatureKind.TALL_GRASS), URBAN_BIOME)).toBe('cards');
    expect(propMeshFor(obj(FeatureKind.WATER), 0)).toBeNull();
  });
  it("stands the upright meshes on the ground at the object's radius and height", () => {
    const m = new Float32Array(MATRIX_FLOATS);
    for (const mesh of ['drum', 'planter', 'frond'] as const) {
      writePropMatrix(mesh, obj(FeatureKind.PLANT, { heightHq: 800 }), 3, 3, m, 0);
      expect(Math.hypot(m[0]!, m[1]!), mesh).toBeCloseTo(2);
      expect(m[10], mesh).toBeCloseTo(20);
      expect(m[14], mesh).toBe(3);
    }
  });
});

describe('keepProp', () => {
  it('keeps about the density share, deterministically', () => {
    for (const d of [0.25, 0.5, 1]) {
      let k = 0;
      for (let i = 0; i < 4000; i++) if (keepProp(i, d)) k++;
      expect(k / 4000).toBeCloseTo(d, 1);
    }
    expect(keepProp(7, 0.5)).toBe(keepProp(7, 0.5));
  });
});

describe('writePropMatrix', () => {
  const m = new Float32Array(MATRIX_FLOATS);
  it('stone: scaled by radius and height at the mirrored scene position', () => {
    writePropMatrix('stone', obj(FeatureKind.STONE), 1.5, 1.5, m, 0);
    expect([m[0], m[5], m[10]]).toEqual([2, 2, 10]);
    expect([m[12], m[13]]).toEqual([100, -50]);
    expect(m[14]).toBeGreaterThan(1.5);
    expect(m[15]).toBe(1);
  });

  it('log: its +x axis runs from the start to the end point, spanning the length', () => {
    const log = obj(FeatureKind.LOG, { x2: 140 * 256, y2: 50 * 256, heightHq: 160 });
    writePropMatrix('log', log, 0, 0, m, 0);
    expect(m[0]).toBeCloseTo(40);
    expect(m[1]).toBeCloseTo(0);
    expect(m[12]).toBeCloseTo(120); // the midpoint
    expect(m[13]).toBeCloseTo(-50);
    // the radius (2 cm) scales the other two axes, a little over so the mesh covers its ridge
    const side = Math.hypot(m[4]!, m[5]!, m[6]!);
    expect(side).toBeGreaterThan(2);
    expect(side).toBeLessThan(3.2);
    expect(Math.hypot(m[8]!, m[9]!, m[10]!)).toBeCloseTo(2 * LOG_COVER);
  });

  it('a log on a slope tilts along it, and lies on the ground under its ridge', () => {
    // the ends sample the top of the log's own ridge (4 cm tall): the axis is half of that lower
    const log = obj(FeatureKind.LOG, { x2: 140 * 256, heightHq: 160 });
    writePropMatrix('log', log, 0, 10, m, 0);
    expect(m[2]).toBeGreaterThan(0);
    expect(m[14]).toBeCloseTo(5 - 2);
  });

  it('a trunk stands on the ground, cut off low: a 1 m (or 4 m) tree is a stump of TRUNK_CUT_CM', () => {
    writePropMatrix('trunk', obj(FeatureKind.TRUNK, { heightHq: 4000 }), 3, 3, m, 0);
    expect(m[10]).toBeCloseTo(TRUNK_CUT_CM);
    expect(m[14]).toBe(3);
    writePropMatrix('trunk', obj(FeatureKind.TRUNK, { heightHq: 16000 }), 3, 3, m, 0);
    expect(m[10]).toBeCloseTo(TRUNK_CUT_CM);
    // a stump that is lower than the cut keeps its own height, and no other prop is cut
    writePropMatrix('trunk', obj(FeatureKind.LOG, { heightHq: 240 }), 3, 3, m, 0);
    expect(m[10]).toBeCloseTo(6);
    expect(propViewHeight('trunk', 300)).toBe(TRUNK_CUT_CM);
    expect(propViewHeight('wall', 300)).toBe(300);
    expect(propViewHeight('drum', 80)).toBe(80);
    // low enough to stay in the frame and under the HUD at the default camera, tall enough to read
    expect(TRUNK_CUT_CM).toBeGreaterThanOrEqual(8);
    expect(TRUNK_CUT_CM).toBeLessThanOrEqual(16);
  });
});

describe('buildProps', () => {
  const objects = [
    obj(FeatureKind.STONE),
    obj(FeatureKind.LOG, { x2: 120 * 256 }),
    obj(FeatureKind.PLANT),
    obj(FeatureKind.WATER),
  ];
  const make = (): PropSet => {
    const n = countProps(objects);
    return {
      counts: PROP_MESHES.map(() => 0),
      matrices: n.map((c) => new Float32Array(c * MATRIX_FLOATS)),
    };
  };
  it('counts and fills the meshes, sampling the terrain under each end', () => {
    const set = make();
    // stone, log, and the PLANT as a clump of broad leaves (`frond`)
    expect(countProps(objects)).toEqual([1, 1, 0, 0, 0, 0, 1, 0, 0]);
    buildProps(objects, 1, () => 2, set);
    expect(set.counts).toEqual([1, 1, 0, 0, 0, 0, 1, 0, 0]);
    expect(set.matrices[0]![14]).toBeGreaterThan(2);
  });
  it('thins with the density and never overruns', () => {
    const set = make();
    buildProps(objects, 0, () => 0, set);
    expect(set.counts.every((c) => c === 0)).toBe(true);
    const small: PropSet = {
      counts: PROP_MESHES.map(() => 0),
      matrices: PROP_MESHES.map(() => new Float32Array(0)),
    };
    buildProps(objects, 1, () => 0, small);
    expect(small.counts.every((c) => c === 0)).toBe(true);
  });
  it('thins only the greenery: stones and logs are ridges of the height map and always drawn', () => {
    const many = [
      ...Array.from({ length: 40 }, () => obj(FeatureKind.TALL_GRASS)),
      ...Array.from({ length: 10 }, () => obj(FeatureKind.STONE)),
      obj(FeatureKind.LOG, { x2: 120 * 256 }),
    ];
    const n = countProps(many);
    const set: PropSet = {
      counts: PROP_MESHES.map(() => 0),
      matrices: n.map((c) => new Float32Array(c * MATRIX_FLOATS)),
    };
    buildProps(many, 0.25, () => 0, set);
    expect(set.counts[PROP_MESHES.indexOf('stone')]).toBe(10);
    expect(set.counts[PROP_MESHES.indexOf('log')]).toBe(1);
    const cards = set.counts[PROP_MESHES.indexOf('cards')]!;
    expect(cards).toBeGreaterThan(4);
    expect(cards).toBeLessThan(16);
    expect(keepMesh('trunk', 3, 0.25)).toBe(true);
    expect(keepMesh('trunk', 3, 0)).toBe(false);
  });
});
