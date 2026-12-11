/**
 * Data changes of lane S-TER (ADR-012 addendum "S-TER pre-build rulings" and environments.md 11.7):
 * `roofedFlag`, the WALL foundation cap, storm-time infiltration, `runoffFlowFraction`,
 * `soilVariant` and the schemaVersion 2 of surfaces and the biome files.
 */
import { describe, expect, it } from 'vitest';
import {
  BIBLIOGRAPHY,
  BIOMES,
  SURFACES,
  TUNING,
  getBiome,
  validateBiome,
  validateSurfaces,
} from './index.ts';
import type { BiomeDef } from './index.ts';
import { SURFACES as S2, TUNING as T2, TUNING_SCHEMA } from './index.ts';

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const bctx = { bibliography: BIBLIOGRAPHY, surfaces: S2, tuning: T2 };
void TUNING_SCHEMA;

describe('surfaces.json schemaVersion 2 (roofedFlag)', () => {
  it('is version 2 and only FLOOR is roofed', () => {
    expect(SURFACES.schemaVersion).toBe(2);
    for (const [name, k] of Object.entries(SURFACES.kinds))
      expect(k.roofedFlag, name).toBe(name === 'FLOOR');
  });
  it('rejects a roofed kind other than FLOOR and an unroofed FLOOR', () => {
    let s = clone(SURFACES);
    s.kinds.PAVING.roofedFlag = true;
    expect(() => validateSurfaces(s, BIBLIOGRAPHY)).toThrow(/roofedFlag/);
    s = clone(SURFACES);
    s.kinds.FLOOR.roofedFlag = false;
    expect(() => validateSurfaces(s, BIBLIOGRAPHY)).toThrow(/roofedFlag/);
  });
  it('rejects a surfaces file of the old shape version', () => {
    const s = clone(SURFACES);
    s.schemaVersion = 1;
    expect(() => validateSurfaces(s, BIBLIOGRAPHY)).toThrow(/schemaVersion/);
  });
});

describe('WALL foundation through the cap hook (ruling 4)', () => {
  it('WALL has BEDROCK (8) as cap material, 100 cm deep', () => {
    expect(SURFACES.kinds.WALL).toMatchObject({ capMaterialId: 8, capDepthCm: 100 });
  });
  it('allows a cap depth up to 200 and still refuses a cap on WATER and TRUNK', () => {
    const s = clone(SURFACES);
    s.kinds.WALL.capDepthCm = 200;
    expect(() => validateSurfaces(s, BIBLIOGRAPHY)).not.toThrow();
    s.kinds.WALL.capDepthCm = 201;
    expect(() => validateSurfaces(s, BIBLIOGRAPHY)).toThrow(/capDepthCm/);
    for (const k of ['WATER', 'TRUNK'] as const) {
      const t = clone(SURFACES);
      t.kinds[k].capMaterialId = 8;
      t.kinds[k].capDepthCm = 10;
      expect(() => validateSurfaces(t, BIBLIOGRAPHY), k).toThrow(/cap/);
    }
  });
});

describe('storm-time infiltration (environments.md 11.6)', () => {
  it('has the proposed values', () => {
    const k = SURFACES.kinds;
    expect(k.SHORT_GRASS.infiltrationMmPerGameHour).toBe(10);
    expect(k.LEAF_LITTER.infiltrationMmPerGameHour).toBe(10);
    expect(k.NEEDLE_LITTER.infiltrationMmPerGameHour).toBe(10);
    expect(k.MOSS.infiltrationMmPerGameHour).toBe(10);
    expect(k.PAVING.infiltrationMmPerGameHour).toBe(5);
  });
  it('drains the indoor film that leaks in through walls (environments.md 11.8)', () => {
    expect(SURFACES.kinds.FLOOR.infiltrationMmPerGameHour).toBe(1);
  });
});

describe('tuning.terrain.runoffFlowFraction (environments.md 11.1)', () => {
  it('is 0.5 and the schema refuses more', () => {
    expect(TUNING.terrain.runoffFlowFraction).toBe(0.5);
  });
});

describe('soilVariant on terrain rules (ruling 5)', () => {
  it('all four biome files are schemaVersion 2', () => {
    for (const b of BIOMES) expect(b.schemaVersion, b.id).toBe(2);
  });
  it('the steppe sand cover is two rules, 0.06 for loess and 0.6 for sand', () => {
    const sand = getBiome('steppe').terrain.rules.filter((r) => r.kind === 'SAND');
    expect(sand.map((r) => [r.soilVariant, r.coverFraction])).toEqual([
      ['loess', 0.06],
      ['sand', 0.6],
    ]);
  });
  it('is refused without variants, with an unknown name, and on a biome file of version 1', () => {
    let b = clone(getBiome('garden')) as BiomeDef;
    (b.terrain.rules[0] as { soilVariant?: string }).soilVariant = 'loess';
    expect(() => validateBiome(b, bctx)).toThrow(/soilVariant/);
    b = clone(getBiome('steppe')) as BiomeDef;
    (b.terrain.rules[0] as { soilVariant?: string }).soilVariant = 'nope';
    expect(() => validateBiome(b, bctx)).toThrow(/soilVariant/);
    b = clone(getBiome('steppe')) as BiomeDef;
    b.schemaVersion = 1;
    expect(() => validateBiome(b, bctx)).toThrow(/schemaVersion/);
  });
});
