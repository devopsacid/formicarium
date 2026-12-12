import { describe, expect, it } from 'vitest';
import { FeatureKind, type TerrainObject } from '@formicarium/protocol';
import {
  MATRIX_FLOATS,
  PROP_MESHES,
  buildProps,
  countProps,
  keepProp,
  propMeshOf,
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
    writePropMatrix('log', obj(FeatureKind.LOG, { x2: 140 * 256, y2: 50 * 256 }), 0, 0, m, 0);
    expect(m[0]).toBeCloseTo(40);
    expect(m[1]).toBeCloseTo(0);
    expect(m[12]).toBeCloseTo(120); // the midpoint
    expect(m[13]).toBeCloseTo(-50);
    // radius scales the other two axes
    expect(Math.hypot(m[4]!, m[5]!, m[6]!)).toBeCloseTo(2);
    expect(Math.hypot(m[8]!, m[9]!, m[10]!)).toBeCloseTo(2);
  });

  it('a log on a slope tilts along it', () => {
    writePropMatrix('log', obj(FeatureKind.LOG, { x2: 140 * 256 }), 0, 10, m, 0);
    expect(m[2]).toBeGreaterThan(0);
    expect(m[14]).toBeCloseTo(5);
  });

  it('trunk stands on the ground at its height', () => {
    writePropMatrix('trunk', obj(FeatureKind.TRUNK, { heightHq: 4000 }), 3, 3, m, 0);
    expect(m[10]).toBeCloseTo(100);
    expect(m[14]).toBe(3);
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
    expect(countProps(objects)).toEqual([1, 1, 0, 0, 1, 0]);
    buildProps(objects, 1, () => 2, set);
    expect(set.counts).toEqual([1, 1, 0, 0, 1, 0]);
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
});
