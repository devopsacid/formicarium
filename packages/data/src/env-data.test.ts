/**
 * ENV data (ADR-012 sections 2.3, 3 and addendum G1 to G9; lane D-ENV): surfaces.json, the four
 * biome files, materials-env.json, tuning.terrain, the scenario `biome` field and the conditional
 * data hash. Numbers are those of docs/design/environments.md.
 */
import { describe, expect, it } from 'vitest';
import legacyCanonical from './legacy-canonical.json';
import {
  ALL_SCENARIOS,
  BIBLIOGRAPHY,
  BIOMES,
  DATA_FILES,
  ENV_DATA_FILES,
  ENV_SCENARIOS,
  ENV_SCHEMAS,
  MATERIALS,
  MATERIALS_ENV,
  NEST_SCENARIOS,
  SURFACES,
  SURFACE_KIND_NAMES,
  TUNING,
  TUNING_OVERRIDE_ALLOWLIST,
  TUNING_SCHEMA,
  canonicalDataFor,
  dataFilesFor,
  getBiome,
  getScenario,
  lintSchema,
  validateBiome,
  validateMaterialsEnv,
  validateScenario,
  validateSurfaces,
  type BiomeDef,
  type DataFiles,
  type MaterialsEnvDef,
  type ScenarioDef,
  type SurfacesDef,
} from './index.ts';

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const bctx = { bibliography: BIBLIOGRAPHY, surfaces: SURFACES, tuning: TUNING };
/** SHA-256 hex of an ASCII string (the package has no node types; the digests were taken with node:crypto). */
function sha(text: string): string {
  const K = new Uint32Array(64);
  let n = 2;
  for (let i = 0; i < 64; n++) {
    let prime = true;
    for (let d = 2; d * d <= n; d++) if (n % d === 0) prime = false;
    if (prime) K[i++] = Math.floor((n ** (1 / 3) % 1) * 2 ** 32);
  }
  const h = new Uint32Array(8);
  let m = 2;
  for (let i = 0; i < 8; m++) {
    let prime = true;
    for (let d = 2; d * d <= m; d++) if (m % d === 0) prime = false;
    if (prime) h[i++] = Math.floor((m ** 0.5 % 1) * 2 ** 32);
  }
  const bytes = Array.from(text, (c) => c.charCodeAt(0));
  const bits = bytes.length * 8;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) bytes.push(0);
  for (let i = 7; i >= 0; i--) bytes.push(i >= 4 ? 0 : (bits >>> (i * 8)) & 255);
  const rotr = (x: number, k: number): number => (x >>> k) | (x << (32 - k));
  for (let off = 0; off < bytes.length; off += 64) {
    const wv = new Uint32Array(64);
    for (let i = 0; i < 16; i++)
      wv[i] =
        ((bytes[off + i * 4] as number) << 24) |
        ((bytes[off + i * 4 + 1] as number) << 16) |
        ((bytes[off + i * 4 + 2] as number) << 8) |
        (bytes[off + i * 4 + 3] as number);
    for (let i = 16; i < 64; i++) {
      const a = wv[i - 15] as number;
      const b = wv[i - 2] as number;
      const s0 = rotr(a, 7) ^ rotr(a, 18) ^ (a >>> 3);
      const s1 = rotr(b, 17) ^ rotr(b, 19) ^ (b >>> 10);
      wv[i] = ((wv[i - 16] as number) + s0 + (wv[i - 7] as number) + s1) | 0;
    }
    let [a, b, c, d, e, f, g, hh] = Array.from(h);
    for (let i = 0; i < 64; i++) {
      const t1 =
        ((hh as number) +
          (rotr(e as number, 6) ^ rotr(e as number, 11) ^ rotr(e as number, 25)) +
          (((e as number) & (f as number)) ^ (~(e as number) & (g as number))) +
          (K[i] as number) +
          (wv[i] as number)) |
        0;
      const t2 =
        (rotr(a as number, 2) ^ rotr(a as number, 13) ^ rotr(a as number, 22)) +
        (((a as number) & (b as number)) ^
          ((a as number) & (c as number)) ^
          ((b as number) & (c as number)));
      hh = g;
      g = f;
      f = e;
      e = ((d as number) + t1) | 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) | 0;
    }
    [a, b, c, d, e, f, g, hh].forEach((v, i) => {
      h[i] = ((h[i] as number) + (v as number)) | 0;
    });
  }
  return Array.from(h, (v) => v.toString(16).padStart(8, '0')).join('');
}
const biome = (id: string): BiomeDef => clone(getBiome(id));
type Loose = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

describe('ENV schemas', () => {
  it.each(Object.entries(ENV_SCHEMAS))('%s schema is inside the subset', (_n, doc) => {
    expect(() => lintSchema(doc)).not.toThrow();
    expect(doc.title).toBeTruthy();
  });
});

describe('surfaces.json (ADR-012 2.3, G1, G5)', () => {
  it('has the 19 kinds in id order, ids fixed forever', () => {
    expect(SURFACE_KIND_NAMES).toHaveLength(19);
    SURFACE_KIND_NAMES.forEach((name, id) => {
      expect(SURFACES.kinds[name].kindId).toBe(id);
    });
    expect(SURFACE_KIND_NAMES[0]).toBe('BARE');
    expect(SURFACE_KIND_NAMES[18]).toBe('TRUNK');
  });
  it('TRUNK is kind 18: blocks, no nest site, full cover, no infiltration, no sim height (G1)', () => {
    const t = SURFACES.kinds.TRUNK;
    expect(t.kindId).toBe(18);
    expect(t.blocksFlag).toBe(true);
    expect(t.nestSiteFlag).toBe(false);
    expect(t.coverFraction).toBe(1);
    expect(t.infiltrationMmPerGameHour).toBe(0);
    expect(t.heightProfile).toBe('none');
  });
  it('carries the values of environments.md 1.5', () => {
    const k = SURFACES.kinds;
    expect(k.BARE.walkSpeedFraction).toBe(1);
    expect(k.SHORT_GRASS.walkSpeedFraction).toBe(0.85);
    expect(k.TALL_GRASS.walkSpeedFraction).toBe(0.5);
    expect(k.STONE).toMatchObject({ capMaterialId: 6, capDepthCm: 5, heightProfile: 'dome' });
    expect(k.PAVING).toMatchObject({ capMaterialId: 6, capDepthCm: 6, nestSiteFlag: false });
    expect(k.CRACK.nestSiteFlag).toBe(true);
    expect(k.LOG.heightProfile).toBe('cylinder');
    expect(k.WALL.blocksFlag).toBe(true);
    expect(k.WATER.blocksFlag).toBe(true);
    expect(k.DRY_CRUST.infiltrationMmPerGameHour).toBe(3);
    expect(k.SAND.heatOffsetC).toBe(20);
  });
  it('allows a walk factor up to 1.25 and no more (G5)', () => {
    const s = clone(SURFACES);
    s.kinds.FLOOR.walkSpeedFraction = 1.25;
    expect(() => validateSurfaces(s, BIBLIOGRAPHY)).not.toThrow();
    s.kinds.FLOOR.walkSpeedFraction = 1.26;
    expect(() => validateSurfaces(s, BIBLIOGRAPHY)).toThrow(/walkSpeedFraction/);
  });
  it('rejects a changed id, a BARE reference other than 1 and a blocking kind that walks', () => {
    let s = clone(SURFACES);
    s.kinds.MOSS.kindId = 6;
    expect(() => validateSurfaces(s, BIBLIOGRAPHY)).toThrow(/kindId/);
    s = clone(SURFACES);
    s.kinds.BARE.walkSpeedFraction = 1.1;
    expect(() => validateSurfaces(s, BIBLIOGRAPHY)).toThrow(/BARE/);
    s = clone(SURFACES);
    s.kinds.WALL.walkSpeedFraction = 0.5;
    expect(() => validateSurfaces(s, BIBLIOGRAPHY)).toThrow(/blocks/);
    s = clone(SURFACES);
    s.kinds.TRUNK.blocksFlag = false;
    expect(() => validateSurfaces(s, BIBLIOGRAPHY)).toThrow(/TRUNK/);
    s = clone(SURFACES);
    s.kinds.TRUNK.heightProfile = 'cylinder';
    expect(() => validateSurfaces(s, BIBLIOGRAPHY)).toThrow(/TRUNK/);
  });
  it('rejects a cap depth without a cap material, a cap on a blocking kind and an unknown material', () => {
    let s = clone(SURFACES);
    s.kinds.BARE.capDepthCm = 3;
    expect(() => validateSurfaces(s, BIBLIOGRAPHY)).toThrow(/capDepthCm/);
    s = clone(SURFACES);
    s.kinds.STONE.capDepthCm = 0;
    expect(() => validateSurfaces(s, BIBLIOGRAPHY)).toThrow(/capDepthCm/);
    s = clone(SURFACES);
    s.kinds.STONE.capMaterialId = 12;
    expect(() => validateSurfaces(s, BIBLIOGRAPHY)).toThrow(/capMaterialId/);
  });
  it('rejects a missing source and an unknown key', () => {
    const s = clone(SURFACES);
    delete s.sources['/kinds/TRUNK/coverFraction'];
    expect(() => validateSurfaces(s, BIBLIOGRAPHY)).toThrow(/coverFraction/);
    const t = clone(SURFACES) as SurfacesDef & { extra?: number };
    t.extra = 1;
    expect(() => validateSurfaces(t, BIBLIOGRAPHY)).toThrow(/extra/);
  });
});

describe('materials-env.json (G8)', () => {
  it('has THATCH 9, LOESS 10 and GRAVEL 11 with the values of environments.md 2.3', () => {
    const m = MATERIALS_ENV.materials;
    expect(m.thatch.materialId).toBe(9);
    expect(m.loess.materialId).toBe(10);
    expect(m.gravel.materialId).toBe(11);
    expect(m.thatch).toMatchObject({
      grainDigS: 0.8,
      moistureDigFactorWetQ8: 320,
      spanDryCm: 4,
      spanWetCm: 3,
      drainageCmPerGameDay: 60,
      heatStoreRatio: 0.4,
    });
    expect(m.loess).toMatchObject({ grainDigS: 2.5, moistureDigFactorDryQ8: 448, spanDryCm: 14 });
    expect(m.loess.spanWetCm).toBe(2);
    expect(m.gravel).toMatchObject({
      grainDigS: 6,
      drainageCmPerGameDay: 150,
      heatStoreRatio: 1.1,
    });
  });
  it('leaves materials.json (hashed by M2) with its nine materials', () => {
    expect(Object.keys(MATERIALS.materials)).toHaveLength(9);
  });
  it('rejects a wrong id, an undiggable row with a dig time and a missing source', () => {
    let m: MaterialsEnvDef = clone(MATERIALS_ENV);
    m.materials.loess.materialId = 12;
    expect(() => validateMaterialsEnv(m, BIBLIOGRAPHY)).toThrow(/materialId/);
    m = clone(MATERIALS_ENV);
    m.materials.gravel.spanDryCm = 0;
    expect(() => validateMaterialsEnv(m, BIBLIOGRAPHY)).toThrow(/spanDryCm/);
    m = clone(MATERIALS_ENV);
    delete m.sources['/materials/thatch/heatStoreRatio'];
    expect(() => validateMaterialsEnv(m, BIBLIOGRAPHY)).toThrow(/heatStoreRatio/);
  });
});

describe('tuning.terrain (ADR-012 2.4, environments.md 1.5)', () => {
  it('carries the design values', () => {
    const t = TUNING.terrain;
    expect(t.waterBlockDepthMm).toBe(2);
    expect(t.wadeSpeedFraction).toBe(0.4);
    expect(t.surfaceDrownHazardPerGameHour).toBe(0.1);
    expect(t.entranceFloodDepthMm).toBe(2);
    expect(t.evapMmPerGameHour).toBe(0.3);
    expect(t.slopeSpeedUphill.map((p) => p.speedFraction)).toEqual([1, 0.85, 0.7, 0.55]);
    expect(t.slopeSpeedDownhill.map((p) => p.speedFraction)).toEqual([1, 1, 0.9, 0.8]);
  });
  it('is not hashed by any legacy or M2 scenario (see the legacy digests below)', () => {
    for (const s of [...ALL_SCENARIOS, ...NEST_SCENARIOS])
      expect(canonicalDataFor(dataFilesFor(s.id), s.id)).not.toContain('slopeSpeedUphill');
  });
});

describe('the four biome files (ADR-012 3.2)', () => {
  it('are garden, forest_floor, steppe and urban, all playable; there is no garden_warm', () => {
    expect(BIOMES.map((b) => b.id)).toEqual(['garden', 'forest_floor', 'steppe', 'urban']);
    for (const b of BIOMES) expect(b.status).toBe('playable');
    expect(() => getBiome('garden_warm')).toThrow(/unknown biome/);
  });
  it('have the world sizes, temperatures and rain of environments.md 9.1', () => {
    const w = (id: string): [number, number] => [
      getBiome(id).world.worldWidthCm,
      getBiome(id).world.worldHeightCm,
    ];
    expect(w('garden')).toEqual([600, 600]);
    expect(w('forest_floor')).toEqual([1000, 1000]);
    expect(w('steppe')).toEqual([1000, 1000]);
    expect(w('urban')).toEqual([600, 600]);
    expect(BIOMES.map((b) => b.climate.temperatureC)).toEqual([25, 25, 25, 26]);
    expect(BIOMES.map((b) => b.rain.fullIntensityMmPerGameHour)).toEqual([8, 8, 10, 12]);
    expect(BIOMES.map((b) => b.rain.edgeDrainFlag)).toEqual([true, true, true, false]);
    expect(BIOMES.map((b) => b.light.canopyShadeFraction)).toEqual([0.1, 0.7, 0, 0.05]);
  });
  it('urban carries 26 C, the sourced brood optimum of ADR-009 (abril2010)', () => {
    const u = getBiome('urban');
    expect(u.sources['/climate/temperatureC']?.keys).toContain('abril2010');
  });
  it('have a Barcelona or Bratislava monthly table of 12 entries, March first', () => {
    for (const b of BIOMES) {
      expect(b.climate.monthlyAirHighC).toHaveLength(12);
      expect(b.climate.monthlyAirLowC).toHaveLength(12);
      expect(b.climate.monthlyHumidityFraction).toHaveLength(12);
    }
    expect(getBiome('garden').climate.monthlyAirHighC[0]).toBe(11.1);
    expect(getBiome('urban').climate.monthlyAirHighC[0]).toBe(17.4);
  });
  it('rain events are inside the year and the steppe has none in its dry spell (game days 9 to 13)', () => {
    for (const b of BIOMES) {
      expect(b.rain.defaultEvents).toHaveLength(b.rain.rainDaysPerYearCount);
      for (const e of b.rain.defaultEvents) {
        expect(e.atGameDays).toBeGreaterThanOrEqual(0);
        expect(e.atGameDays + e.durationGameDays).toBeLessThanOrEqual(28);
      }
      expect(
        b.rain.defaultEvents.some((e) => e.intensityFraction === 1 || e.intensityFraction === 0.75),
      ).toBe(true);
    }
    const dry = getBiome('steppe').rain.defaultEvents.filter(
      (e) => e.atGameDays >= 9 && e.atGameDays < 13,
    );
    expect(dry).toEqual([]);
  });
  it('step relief (G3, G4): the steppe loess bank and the urban kerb', () => {
    const bank = getBiome('steppe').terrain.relief.steps?.[0];
    expect(bank).toMatchObject({ axis: 'y', heightMm: 300 });
    const kerb = getBiome('urban').terrain.relief.steps?.[0];
    expect(kerb).toMatchObject({ axis: 'y', heightMm: 120, widthCm: 2, lowSide: 'after' });
    expect(kerb?.wobbleAmplitudeCm).toBe(0);
    expect(getBiome('garden').terrain.relief.steps).toBeUndefined();
    // no WALL line rule is the kerb (G4)
    expect(
      getBiome('urban').terrain.rules.some((r) => r.kind === 'WALL' && r.region === 'kerb'),
    ).toBe(false);
  });
  it('forest floor: a clearing region with its own canopy (G2), trunks and piles at trunks (G1)', () => {
    const f = getBiome('forest_floor');
    const clearing = f.regions.find((r) => r.name === 'clearing');
    expect(clearing).toMatchObject({ shape: 'ellipse', canopyShadeFraction: 0 });
    expect(f.light.canopyShadeFraction).toBe(0.7);
    const trunks = f.terrain.rules.find((r) => r.kind === 'TRUNK');
    expect(trunks?.mode).toBe('scatter');
    const honey = f.pileRules.filter((p) => p.nearKind === 'TRUNK');
    expect(honey).toHaveLength(1);
    expect(honey[0]).toMatchObject({ food: 'honeydew', perObjectCount: 1, stockUg: 187500 });
    expect(honey[0]?.pileCount).toBeUndefined();
  });
  it('steppe soil has loess and sand variants, forest and urban carry overrides (G6, G9)', () => {
    const s = getBiome('steppe').soil;
    expect(s.variants?.map((v) => v.name)).toEqual(['loess', 'sand']);
    expect(s.bands).toBeUndefined();
    expect(getBiome('steppe').soil.variants?.[0]?.tuningOverrides?.collapse?.rainWetDepthCm).toBe(
      20,
    );
    expect(getBiome('steppe').soil.variants?.[1]?.tuningOverrides?.collapse?.rainWetDepthCm).toBe(
      30,
    );
    expect(getBiome('forest_floor').tuningOverrides).toEqual({
      water: { rainGroundwaterRiseCm: 30 },
      collapse: { rainWetDepthCm: 8 },
      climate: { moundBonusC: 6 },
    });
    expect(getBiome('garden').tuningOverrides).toBeUndefined();
    expect(getBiome('urban').soil.groundwaterDepthCm).toBe(300);
  });
  it('urban rules include the joints, the kerb step, the house wall and the kitchen floor', () => {
    const rules = getBiome('urban').terrain.rules;
    expect(rules.some((r) => r.mode === 'joints' && r.kind === 'CRACK')).toBe(true);
    expect(rules.some((r) => r.mode === 'line' && r.kind === 'WALL')).toBe(true);
    expect(rules.some((r) => r.kind === 'FLOOR' && r.mode === 'rect')).toBe(true);
  });
  it('every shipped biome revalidates (a stored sources map cites real keys)', () => {
    for (const b of BIOMES) expect(() => validateBiome(clone(b), bctx)).not.toThrow();
  });
});

describe('biome validator rejections', () => {
  it('an unknown surface kind in a rule, in `over` and in nearKind', () => {
    let b = biome('garden');
    (b.terrain.rules[0] as Loose)['kind'] = 'GRASSY';
    expect(() => validateBiome(b, bctx)).toThrow(/GRASSY/);
    b = biome('garden');
    (b.terrain.rules[0] as Loose)['over'] = ['BARE', 'NOPE'];
    expect(() => validateBiome(b, bctx)).toThrow(/NOPE/);
    b = biome('forest_floor');
    const p = b.pileRules.find((r) => r.nearKind !== undefined) as Loose;
    p['nearKind'] = 'TREE';
    expect(() => validateBiome(b, bctx)).toThrow(/TREE/);
  });
  it('a mode without its parameters, and parameters of another mode', () => {
    let b = biome('garden');
    const noise = b.terrain.rules.find((r) => r.mode === 'noise') as Loose;
    delete noise['coverFraction'];
    expect(() => validateBiome(b, bctx)).toThrow(/coverFraction/);
    b = biome('garden');
    const sc = b.terrain.rules.find((r) => r.mode === 'scatter') as Loose;
    sc['jointSpacingCm'] = 40;
    expect(() => validateBiome(b, bctx)).toThrow(/jointSpacingCm/);
    b = biome('garden');
    const sc2 = b.terrain.rules.find((r) => r.mode === 'scatter') as Loose;
    sc2['totalCount'] = 1; // together with perSquareMetreCount
    expect(() => validateBiome(b, bctx)).toThrow(/perSquareMetreCount/);
  });
  it('relief steps: at most 2, width at least 2 cm, an unknown axis', () => {
    let b = biome('steppe');
    const step = clone(b.terrain.relief.steps?.[0]) as NonNullable<
      BiomeDef['terrain']['relief']['steps']
    >[number];
    b.terrain.relief.steps = [step, step, step];
    expect(() => validateBiome(b, bctx)).toThrow(/steps/);
    b = biome('steppe');
    (b.terrain.relief.steps?.[0] as Loose)['widthCm'] = 1;
    expect(() => validateBiome(b, bctx)).toThrow(/widthCm/);
    b = biome('steppe');
    (b.terrain.relief.steps?.[0] as Loose)['axis'] = 'z';
    expect(() => validateBiome(b, bctx)).toThrow(/axis/);
  });
  it('a relief whose lowest height goes below zero', () => {
    const b = biome('garden');
    b.terrain.relief.baseMm = 10;
    expect(() => validateBiome(b, bctx)).toThrow(/height/);
  });
  it('at most 4 relief octaves', () => {
    const b = biome('forest_floor');
    const o = clone(
      b.terrain.relief.octaves[0],
    ) as BiomeDef['terrain']['relief']['octaves'][number];
    b.terrain.relief.octaves = [o, o, o, o, o];
    expect(() => validateBiome(b, bctx)).toThrow(/octaves/);
  });
  it('regions: an inverted rectangle, a duplicate name, the reserved name any, a rule naming no region', () => {
    let b = biome('forest_floor');
    const r = b.regions[0] as Loose;
    r['xMinFraction'] = 0.9;
    r['xMaxFraction'] = 0.1;
    expect(() => validateBiome(b, bctx)).toThrow(/xMinFraction/);
    b = biome('forest_floor');
    b.regions.push(clone(b.regions[0] as BiomeDef['regions'][number]));
    expect(() => validateBiome(b, bctx)).toThrow(/duplicate/);
    b = biome('forest_floor');
    (b.regions[0] as Loose)['name'] = 'any';
    expect(() => validateBiome(b, bctx)).toThrow(/any/);
    b = biome('garden');
    (b.terrain.rules[0] as Loose)['region'] = 'nowhere';
    expect(() => validateBiome(b, bctx)).toThrow(/nowhere/);
    b = biome('forest_floor');
    (b.regions[0] as Loose)['shape'] = 'circle';
    expect(() => validateBiome(b, bctx)).toThrow(/shape/);
  });
  it('tuningOverrides: a key outside the allow-list is unknown (G6)', () => {
    expect([...TUNING_OVERRIDE_ALLOWLIST]).toEqual([
      'water.rainGroundwaterRiseCm',
      'collapse.rainWetDepthCm',
      'climate.moundBonusC',
    ]);
    const b = biome('forest_floor');
    (b.tuningOverrides as Loose)['water']['groundwaterRiseCmPerGameHour'] = 5;
    expect(() => validateBiome(b, bctx)).toThrow(/groundwaterRiseCmPerGameHour/);
    const c = biome('forest_floor');
    (c.tuningOverrides as Loose)['dig'] = { digSizeFactorMinRatio: 1 };
    expect(() => validateBiome(c, bctx)).toThrow(/dig/);
  });
  it('tuningOverrides: a value outside the tuning schema range, and the override inside a variant', () => {
    let b = biome('forest_floor');
    (b.tuningOverrides as Loose)['climate']['moundBonusC'] = 11;
    expect(() => validateBiome(b, bctx)).toThrow(/moundBonusC/);
    b = biome('forest_floor');
    (b.tuningOverrides as Loose)['collapse']['rainWetDepthCm'] = 3;
    expect(() => validateBiome(b, bctx)).toThrow(/rainWetDepthCm/);
    b = biome('steppe');
    ((b.soil.variants as Loose[])[1] as Loose)['tuningOverrides']['collapse']['rainWetDepthCm'] =
      31;
    expect(() => validateBiome(b, bctx)).toThrow(/rainWetDepthCm/);
  });
  it('the schema range of an override equals the tuning schema range of that key', () => {
    const ranges = (doc: Loose, path: string[]): [number, number] => {
      let s = doc;
      for (const p of path) s = (s['properties'] as Loose)[p];
      return [s['minimum'], s['maximum']];
    };
    const def = (n: string): Loose => ((ENV_SCHEMAS.biome as Loose)['$defs'] as Loose)[n];
    const tuningDoc = TUNING_SCHEMA as Loose;
    const overrides = def('BiomeTuningOverridesDef');
    for (const key of TUNING_OVERRIDE_ALLOWLIST) {
      const [sec, leaf] = key.split('.') as [string, string];
      expect(ranges(overrides, [sec, leaf])).toEqual(ranges(tuningDoc, [sec, leaf]));
    }
  });
  it('soil variants: at most 4, weights above 0, and not together with a plain block', () => {
    let b = biome('steppe');
    const v = clone((b.soil.variants as unknown[])[0]);
    b.soil.variants = [v, v, v, v, v] as never;
    expect(() => validateBiome(b, bctx)).toThrow(/variants/);
    b = biome('steppe');
    ((b.soil.variants as Loose[])[0] as Loose)['weightCount'] = 0;
    expect(() => validateBiome(b, bctx)).toThrow(/weightCount/);
    b = biome('steppe');
    (b.soil as Loose)['groundwaterDepthCm'] = 400;
    expect(() => validateBiome(b, bctx)).toThrow(/variants/);
    b = biome('garden');
    delete (b.soil as Loose)['bands'];
    expect(() => validateBiome(b, bctx)).toThrow(/bands/);
  });
  it('soil bands: weights sum to 1, ascending depth, known diggable materials only', () => {
    let b = biome('garden');
    ((b.soil.bands as Loose[])[0] as Loose)['materialWeights']['topsoil'] = 0.5;
    expect(() => validateBiome(b, bctx)).toThrow(/sum to 1/);
    b = biome('garden');
    ((b.soil.bands as Loose[])[1] as Loose)['toDepthCm'] = 10;
    expect(() => validateBiome(b, bctx)).toThrow(/below the band above/);
    b = biome('garden');
    ((b.soil.bands as Loose[])[0] as Loose)['materialWeights'] = { stone: 1 };
    expect(() => validateBiome(b, bctx)).toThrow(/stone/);
  });
  it('soil bands may use thatch, loess and gravel (G8) and the steppe does', () => {
    const w = JSON.stringify(getBiome('steppe').soil.variants);
    expect(w).toContain('loess');
    expect(w).toContain('gravel');
    expect(JSON.stringify(getBiome('urban').soil.bands)).toContain('gravel');
  });
  it('piles: nearKind excludes count and distances; a plain rule needs them; min below max', () => {
    let b = biome('forest_floor');
    (b.pileRules.find((r) => r.nearKind !== undefined) as Loose)['pileCount'] = 2;
    expect(() => validateBiome(b, bctx)).toThrow(/nearKind/);
    b = biome('garden');
    delete (b.pileRules[0] as Loose)['pileCount'];
    expect(() => validateBiome(b, bctx)).toThrow(/pileCount/);
    b = biome('garden');
    (b.pileRules[0] as Loose)['distanceMinCm'] = 500;
    (b.pileRules[0] as Loose)['distanceMaxCm'] = 100;
    expect(() => validateBiome(b, bctx)).toThrow(/distanceMinCm/);
    b = biome('garden');
    (b.pileRules[0] as Loose)['stockUg'] = 1;
    (b.pileRules[0] as Loose)['capUg'] = 0;
    expect(() => validateBiome(b, bctx)).toThrow(/capUg/);
  });
  it('a numeric value that breaks its range, a missing source and an extra key', () => {
    let b = biome('urban');
    b.climate.temperatureC = 80;
    expect(() => validateBiome(b, bctx)).toThrow(/temperatureC/);
    b = biome('urban');
    delete b.sources['/climate/temperatureC'];
    expect(() => validateBiome(b, bctx)).toThrow(/temperatureC/);
    b = biome('urban');
    (b as Loose)['extra'] = 1;
    expect(() => validateBiome(b, bctx)).toThrow(/extra/);
    b = biome('urban');
    b.climate.monthlyAirHighC = [1, 2, 3];
    expect(() => validateBiome(b, bctx)).toThrow(/monthlyAirHighC/);
  });
  it('rain: events sorted, inside the year, and a heavy event', () => {
    const b = biome('garden');
    (b.rain.defaultEvents[0] as Loose)['atGameDays'] = 40;
    expect(() => validateBiome(b, bctx)).toThrow(/defaultEvents/);
  });
});

describe('scenarios with a biome (ADR-012 3.3)', () => {
  const ids = [
    'env-garden',
    'env-forest',
    'env-steppe',
    'env-urban',
    'bench-20k-terrain',
    'env-golden',
  ];
  const sctx = { tuning: TUNING, species: DATA_FILES.species, biomes: BIOMES };
  it('ship as ENV_SCENARIOS, in no legacy list', () => {
    expect(ENV_SCENARIOS.map((s) => s.id)).toEqual(ids);
    for (const s of ENV_SCENARIOS) {
      expect(ALL_SCENARIOS.some((a) => a.id === s.id)).toBe(false);
      expect(NEST_SCENARIOS.some((a) => a.id === s.id)).toBe(false);
      expect(s.species).toBe('lasius_niger');
      expect(s.soil).toBeUndefined();
    }
    expect(getScenario('env-urban').biome).toBe('urban');
    expect(getScenario('env-forest').biome).toBe('forest_floor');
    expect(getScenario('bench-20k-terrain').antCount).toBe(20000);
    expect(ENV_DATA_FILES.scenarios.map((s) => s.id)).toEqual([
      ...ALL_SCENARIOS.map((s) => s.id),
      ...ids,
    ]);
    expect(dataFilesFor('env-steppe')).toBe(ENV_DATA_FILES);
  });
  it('validate against their biome', () => {
    for (const s of ENV_SCENARIOS) expect(() => validateScenario(clone(s), sctx)).not.toThrow();
  });
  it('reject an unknown biome, a biome with a soil block, a toy scenario and another world size', () => {
    const s = clone(getScenario('env-garden'));
    expect(() => validateScenario({ ...s, biome: 'moon' }, sctx)).toThrow(/biome/);
    expect(() =>
      validateScenario({ ...clone(getScenario('m2-nest')), biome: 'garden' }, sctx),
    ).toThrow(/soil/);
    expect(() =>
      validateScenario({ ...clone(getScenario('trail-toy')), biome: 'garden' }, sctx),
    ).toThrow(/biome/);
    expect(() => validateScenario({ ...s, worldWidthCm: 700 }, sctx)).toThrow(/worldWidthCm/);
    const t: ScenarioDef = clone(s);
    (t.nest as Loose)['landingXCm'] = 10;
    expect(() => validateScenario(t, sctx)).toThrow(/landing/);
  });
  it('a nest section deeper than the biome soil bands is rejected', () => {
    const s = clone(getScenario('env-urban'));
    (s.nest as Loose)['sectionDepthCm'] = 220;
    expect(() => validateScenario(s, sctx)).toThrow(/sectionDepthCm|bands/);
  });
});

describe('data hash: legacy scenarios do not move (ADR-012 3.3, G8)', () => {
  it('every legacy canonical JSON is byte-identical (sha-256 recorded before D-ENV)', () => {
    const legacy = legacyCanonical as Record<string, string>;
    const ids = [...ALL_SCENARIOS, ...NEST_SCENARIOS].map((s) => s.id);
    expect(Object.keys(legacy).sort()).toEqual([...ids].sort());
    for (const id of ids) expect(sha(canonicalDataFor(dataFilesFor(id), id))).toBe(legacy[id]);
  });
  it('a legacy run hashes no biome, surfaces, materialsEnv or terrain tuning', () => {
    for (const id of ['trail-toy', 'm1-colony', 'war-duel', 'm2-nest']) {
      const t = canonicalDataFor(dataFilesFor(id), id);
      for (const k of ['"biome"', '"surfaces"', '"materialsEnv"', '"terrain"', 'wadeSpeedFraction'])
        expect(t).not.toContain(k);
    }
  });
  it('a biome run hashes its biome, surfaces, materialsEnv and tuning.terrain, without sources', () => {
    const t = canonicalDataFor(ENV_DATA_FILES, 'env-garden');
    expect(t).toContain('"biome":{');
    expect(t).toContain('"surfaces":{');
    expect(t).toContain('"materialsEnv":{');
    expect(t).toContain('wadeSpeedFraction');
    expect(t).toContain('"materials":{');
    expect(t).not.toContain('"sources"');
    expect(t).not.toContain('"id":"forest_floor"');
  });
  it('edits move only the biome runs that read them', () => {
    const bundle: DataFiles = {
      ...ENV_DATA_FILES,
      scenarios: [...ENV_DATA_FILES.scenarios, ...NEST_SCENARIOS],
    };
    const base = (f: DataFiles, id: string): string => canonicalDataFor(f, id);
    const sur = clone(SURFACES);
    sur.kinds.MOSS.walkSpeedFraction = 0.75;
    const f1: DataFiles = { ...bundle, surfaces: sur };
    expect(base(f1, 'env-garden')).not.toBe(base(bundle, 'env-garden'));
    expect(base(f1, 'm2-nest')).toBe(base(bundle, 'm2-nest'));
    expect(base(f1, 'trail-toy')).toBe(base(bundle, 'trail-toy'));
    const mat = clone(MATERIALS_ENV);
    mat.materials.loess.grainDigS = 3;
    const f2: DataFiles = { ...bundle, materialsEnv: mat };
    expect(base(f2, 'env-steppe')).not.toBe(base(bundle, 'env-steppe'));
    expect(base(f2, 'm2-nest')).toBe(base(bundle, 'm2-nest'));
    const bio = BIOMES.map((b) =>
      b.id === 'steppe' ? { ...clone(b), world: { ...b.world, worldWidthCm: 900 } } : b,
    );
    const f3: DataFiles = { ...bundle, biomes: bio };
    expect(base(f3, 'env-steppe')).not.toBe(base(bundle, 'env-steppe'));
    expect(base(f3, 'env-garden')).toBe(base(bundle, 'env-garden'));
    // a source record is not hashed
    const b2 = BIOMES.map((b) => clone(b));
    (b2[0] as BiomeDef).sources['/climate/temperatureC'] = {
      keys: ['spec'],
      conf: 'des',
      verify: false,
    };
    expect(base({ ...bundle, biomes: b2 }, 'env-garden')).toBe(base(bundle, 'env-garden'));
  });
});
