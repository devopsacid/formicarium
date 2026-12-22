/**
 * Predator data (ADR-015 and its addendum E, lane PRED-S): predators.json, the filled biome
 * `predators` block, the `predatorsSwitch` scenario key and the conditional data hash.
 */
import { describe, expect, it } from 'vitest';
import {
  BIBLIOGRAPHY,
  BIOMES,
  ENV_DATA_FILES,
  ENV_SCHEMAS,
  PREDATORS,
  PREDATOR_SCENARIOS,
  SURFACES,
  TUNING,
  WAR,
  canonicalDataFor,
  dataBytesFor,
  dataFilesFor,
  getBiome,
  getScenario,
  lintSchema,
  validateBiome,
  validatePredators,
  type PredatorsDef,
} from './index.ts';

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const bctx = {
  bibliography: BIBLIOGRAPHY,
  surfaces: SURFACES,
  tuning: TUNING,
  predators: PREDATORS,
};
const ENV_IDS = ['env-garden', 'env-forest', 'env-steppe', 'env-urban'] as const;

describe('predators.json', () => {
  it('has a schema that passes the schema lint and the shipped file validates', () => {
    expect(() => lintSchema(ENV_SCHEMAS.predators)).not.toThrow();
    expect(() => validatePredators(clone(PREDATORS), BIBLIOGRAPHY, WAR)).not.toThrow();
  });
  it('holds the four kinds of the design with their protocol ids', () => {
    expect(PREDATORS.kinds.map((k) => [k.id, k.kindId, k.role])).toEqual([
      ['wolf_spider', 1, 'hunter'],
      ['jumping_spider', 2, 'hunter'],
      ['ground_beetle', 3, 'hunter'],
      ['bird', 4, 'areaEvent'],
    ]);
    expect(PREDATORS.shared.outsideHazardScaleFraction).toBe(0.25);
    expect(PREDATORS.shared.player.maxAliveCount).toBe(3);
    expect(PREDATORS.shared.player.lifetimeGameDays).toBe(0.5);
  });
  it('uses the war alarm field and threshold unchanged (rule test)', () => {
    expect(PREDATORS.shared.alarm.field).toEqual(WAR.alarm.field);
    expect(PREDATORS.shared.alarm.detectUnits).toBe(WAR.alarm.detectUnits);
    const bad = clone(PREDATORS);
    bad.shared.alarm.field.halfLifeS = 9;
    expect(() => validatePredators(bad, BIBLIOGRAPHY, WAR)).toThrow(/alarm/);
    const bad2 = clone(PREDATORS);
    bad2.shared.alarm.detectUnits = 0.2;
    expect(() => validatePredators(bad2, BIBLIOGRAPHY, WAR)).toThrow(/detectUnits/);
  });
  const mutate = (f: (p: PredatorsDef) => void): PredatorsDef => {
    const p = clone(PREDATORS);
    f(p);
    return p;
  };
  it('rejects duplicate kind ids, a role with the wrong keys and bad geometry', () => {
    expect(() =>
      validatePredators(
        mutate((p) => void ((p.kinds[1] as { kindId: number }).kindId = 1)),
        BIBLIOGRAPHY,
        WAR,
      ),
    ).toThrow(/kindId/);
    expect(() =>
      validatePredators(
        mutate((p) => void delete (p.kinds[0] as { handlingS?: number }).handlingS),
        BIBLIOGRAPHY,
        WAR,
      ),
    ).toThrow(/handlingS/);
    expect(() =>
      validatePredators(
        mutate((p) => void delete (p.kinds[3] as { radiusCm?: number }).radiusCm),
        BIBLIOGRAPHY,
        WAR,
      ),
    ).toThrow(/radiusCm/);
    expect(() =>
      validatePredators(
        mutate((p) => void ((p.kinds[0] as { detectRadiusCm: number }).detectRadiusCm = 2)),
        BIBLIOGRAPHY,
        WAR,
      ),
    ).toThrow(/strikeReachCm/);
    expect(() =>
      validatePredators(
        mutate((p) => void ((p.kinds[0] as { relocateMinCm: number }).relocateMinCm = 30)),
        BIBLIOGRAPHY,
        WAR,
      ),
    ).toThrow(/relocate/);
    expect(() =>
      validatePredators(
        mutate((p) => void (p.shared.avoidPatchCellsCount = 2)),
        BIBLIOGRAPHY,
        WAR,
      ),
    ).toThrow(/avoidPatchCellsCount/);
  });
  it('needs a source for every sourced number and a known bibliography key', () => {
    const p = clone(PREDATORS);
    delete (p.kinds[0] as { sources: Record<string, unknown> }).sources['/kinds/0/walkSpeedCmS'];
    expect(() => validatePredators(p, BIBLIOGRAPHY, WAR)).toThrow(/walkSpeedCmS/);
  });
});

describe('biome predators block', () => {
  const area = (id: string): number => {
    const s = ENV_IDS.map((e) => getScenario(e)).find((x) => x.biome === id);
    return ((s?.worldWidthCm ?? 0) * (s?.worldHeightCm ?? 0)) / 10_000;
  };
  const counts = (id: string): Record<string, number> => {
    const out: Record<string, number> = {};
    for (const a of getBiome(id).predators.animals)
      if (a.densityPerSquareMetreCount !== undefined)
        out[a.animal] = Math.round(a.densityPerSquareMetreCount * area(id));
    return out;
  };
  it('spawns the counts of the design (D 4.1)', () => {
    expect(counts('garden')).toEqual({ wolf_spider: 2, jumping_spider: 1, ground_beetle: 2 });
    expect(counts('forest_floor')).toEqual({ wolf_spider: 2, ground_beetle: 4 });
    expect(counts('steppe')).toEqual({ wolf_spider: 2, jumping_spider: 1, ground_beetle: 1 });
    expect(counts('urban')).toEqual({ jumping_spider: 4, ground_beetle: 2 });
  });
  it('carries the budgets and bird visits of the design', () => {
    expect(BIOMES.map((b) => b.predators.killBudgetPerWorkerPerGameDay)).toEqual([
      0.02, 0.02, 0.025, 0.012,
    ]);
    const bird = (id: string) => getBiome(id).predators.animals.find((a) => a.animal === 'bird');
    expect(bird('garden')).toMatchObject({ visitsPerGameDay: 0.333, maxKillsPerVisitCount: 6 });
    expect(bird('steppe')).toMatchObject({ seasonFromGameDays: 2.33, seasonToGameDays: 16.33 });
    expect(bird('forest_floor')).toMatchObject({ maxCanopyShadeFraction: 0.5 });
  });
  it('rejects an unknown animal, a hunter without density, a second area event, too many animals', () => {
    const g = clone(getBiome('garden'));
    g.predators.animals[0] = { ...g.predators.animals[0], animal: 'dragon' } as never;
    expect(() => validateBiome(g, bctx)).toThrow(/dragon/);
    const h = clone(getBiome('garden'));
    delete (h.predators.animals[0] as { densityPerSquareMetreCount?: number })
      .densityPerSquareMetreCount;
    expect(() => validateBiome(h, bctx)).toThrow(/density/);
    const b = clone(getBiome('garden'));
    b.predators.animals.push(clone(b.predators.animals[3]) as never);
    expect(() => validateBiome(b, bctx)).toThrow(/area event|bird/);
    const m = clone(getBiome('garden'));
    (m.predators.animals[0] as { densityPerSquareMetreCount: number }).densityPerSquareMetreCount =
      5;
    expect(() => validateBiome(m, bctx)).toThrow(/at most|spawn|live/);
  });
});

describe('the switch and the data hash', () => {
  it('names the switch of the four environment worlds, not hashed', () => {
    for (const id of ENV_IDS) expect(getScenario(id).predatorsSwitch).toBe('on');
    for (const id of ['env-golden', 'bench-20k-terrain', 'trail-toy', 'm1-colony'])
      expect(getScenario(id).predatorsSwitch ?? 'hidden').toBe('hidden');
    expect(canonicalDataFor(dataFilesFor('env-garden'), 'env-garden')).not.toContain(
      'predatorsSwitch',
    );
  });
  it('flag off hashes the biome predators as an empty array and no predators file', () => {
    const t = canonicalDataFor(ENV_DATA_FILES, 'env-garden');
    expect(t).toContain('"predators":[]');
    expect(t).not.toContain('wolf_spider');
    expect(canonicalDataFor(ENV_DATA_FILES, 'env-garden', { predators: false })).toBe(t);
  });
  it('flag on hashes the real block and the predators file, and differs per biome', () => {
    const on = canonicalDataFor(ENV_DATA_FILES, 'env-garden', { predators: true });
    expect(on).toContain('wolf_spider');
    expect(on).toContain('killBudgetPerWorkerPerGameDay');
    expect(on).toContain('"predators":{"kinds"');
    expect(on).not.toContain('"sources"');
    expect(on).not.toBe(canonicalDataFor(ENV_DATA_FILES, 'env-garden'));
    const bytes = dataBytesFor('env-garden', ENV_DATA_FILES, { predators: true });
    expect(bytes.length).toBe(on.length);
  });
  it('flag on needs a biome scenario', () => {
    expect(() =>
      canonicalDataFor(dataFilesFor('trail-toy'), 'trail-toy', { predators: true }),
    ).toThrow(/biome/);
    expect(() =>
      canonicalDataFor(dataFilesFor('m1-colony'), 'm1-colony', { predators: true }),
    ).toThrow(/biome/);
  });
  it('ships env-predators as a tools scenario outside ENV_SCENARIOS', () => {
    const s = PREDATOR_SCENARIOS.find((x) => x.id === 'env-predators');
    expect(s?.biome).toBe('garden');
    expect(s?.capacityAnts).toBeLessThanOrEqual(4096);
    expect(s?.founders?.workerCount).toBeGreaterThan(10);
    expect(s?.predatorsSwitch ?? 'hidden').toBe('hidden');
    expect(getScenario('env-predators')).toBe(s);
    expect(dataFilesFor('env-predators').scenarios.some((x) => x.id === 'env-predators')).toBe(
      true,
    );
  });
});
