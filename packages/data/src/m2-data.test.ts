/**
 * M2-D (ADR-006 section 15): materials.json, the M2 tuning sections, the species founding
 * block, the scenario soil/nest blocks, the rain and vibration events and the four M2 scenarios.
 * Values are those of docs/design/m2-nest-numbers.md (C2) unless a test says placeholder.
 */
import { describe, expect, it } from 'vitest';
import {
  ALL_SCENARIOS,
  BIBLIOGRAPHY,
  DATA_FILES,
  MATERIALS,
  MATERIALS_SCHEMA,
  MATERIAL_NAMES,
  M2_DATA_FILES,
  NEST_SCENARIOS,
  SCENARIOS,
  SCHEMAS,
  TUNING,
  UNIT_SUFFIXES,
  canonicalDataFor,
  checkSchema,
  dataBytesFor,
  getScenario,
  getSpecies,
  lintSchema,
  ruleEvents,
  ruleMaterials,
  ruleNestM2,
  ruleSoilBlock,
  validateMaterials,
  validateScenario,
  validateSpecies,
  validateTuning,
  type DataFiles,
  type MaterialsDef,
  type ScenarioDef,
  type SpeciesDef,
  type Tuning,
} from './index.ts';

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const text = (b: Uint8Array): string => String.fromCharCode(...b);
const ctx = { tuning: TUNING, species: M2_DATA_FILES.species };
const NEST_IDS = ['m2-founding', 'm2-nest', 'm2-rain-collapse', 'bench-20k-nest'];

function numericKeys(o: unknown, out: string[] = []): string[] {
  if (Array.isArray(o)) o.forEach((v) => numericKeys(v, out));
  else if (o !== null && typeof o === 'object') {
    for (const [k, v] of Object.entries(o)) {
      if (typeof v === 'number') out.push(k);
      else numericKeys(v, out);
    }
  }
  return out;
}

describe('materials.json (ADR-006 3.1, numbers file 1)', () => {
  it('has the nine fixed materials with their fixed ids', () => {
    expect(MATERIAL_NAMES).toEqual([
      'air',
      'topsoil',
      'clay',
      'sand',
      'loose',
      'root',
      'stone',
      'wood',
      'bedrock',
    ]);
    MATERIAL_NAMES.forEach((name, id) => expect(MATERIALS.materials[name].materialId).toBe(id));
  });
  it('validates as shipped and its schema is inside the subset', () => {
    expect(() => validateMaterials(clone(MATERIALS), BIBLIOGRAPHY)).not.toThrow();
    expect(() => lintSchema(MATERIALS_SCHEMA)).not.toThrow();
    expect(SCHEMAS.materials).toBe(MATERIALS_SCHEMA);
  });
  it.each([
    ['topsoil', 2, 5, 8, 4, 20, 1.0],
    ['clay', 4, 10, 12, 8, 4, 1.2],
    ['sand', 1.5, 2, 5, 3, 80, 0.9],
    ['loose', 1, 1, 3, 1, 40, 0.6],
    ['stone', 0, 0, 0, 0, 0, 2.0],
  ] as const)(
    '%s: dig time, spans, drainage, heat store as the numbers file 1.1',
    (m, g, d, mo, w, dr, h) => {
      const x = MATERIALS.materials[m];
      expect([x.grainDigS, x.spanDryCm, x.spanMoistCm, x.spanWetCm]).toEqual([g, d, mo, w]);
      expect([x.drainageCmPerGameDay, x.heatStoreRatio]).toEqual([dr, h]);
    },
  );
  it('orders dig times as the spec: loose fastest, clay slowest of the diggable', () => {
    const g = (m: (typeof MATERIAL_NAMES)[number]): number => MATERIALS.materials[m].grainDigS;
    expect(g('loose')).toBeLessThan(g('sand'));
    expect(g('sand')).toBeLessThan(g('topsoil'));
    expect(g('topsoil')).toBeLessThan(g('clay'));
  });
  it('flags: air passable, root and stone and bedrock anchors that cannot be dug', () => {
    expect(MATERIALS.materials.air.passableWhenDugFlag).toBe(true);
    for (const m of ['root', 'stone', 'bedrock'] as const) {
      expect(MATERIALS.materials[m].anchorFlag).toBe(true);
      expect(MATERIALS.materials[m].diggableFlag).toBe(false);
    }
    for (const m of ['topsoil', 'clay', 'sand', 'loose'] as const)
      expect(MATERIALS.materials[m].diggableFlag).toBe(true);
  });
  it('every numeric key carries a unit suffix', () => {
    const bad = numericKeys(MATERIALS).filter((k) => !UNIT_SUFFIXES.some((s) => k.endsWith(s)));
    expect(bad).toEqual([]);
  });
  it('rejects an unknown key, a missing material and a value out of range with the path', () => {
    const a = clone(MATERIALS) as MaterialsDef & { extra?: number };
    a.extra = 1;
    expect(() => validateMaterials(a, BIBLIOGRAPHY)).toThrow(/materials\.extra: is unknown/);
    const b = clone(MATERIALS) as unknown as { materials: Record<string, unknown> };
    delete b.materials['clay'];
    expect(() => validateMaterials(b, BIBLIOGRAPHY)).toThrow(/materials\.clay: is missing/);
    const c = clone(MATERIALS);
    c.materials.sand.spanMoistCm = 99;
    expect(() => validateMaterials(c, BIBLIOGRAPHY)).toThrow(
      /materials\.sand\.spanMoistCm: must be in/,
    );
    const d = clone(MATERIALS);
    d.materials.clay.grainDigS = 99;
    expect(() => validateMaterials(d, BIBLIOGRAPHY)).toThrow(/grainDigS/);
  });
  it('rejects a material whose id is out of its slot', () => {
    const m = clone(MATERIALS);
    m.materials.clay.materialId = 3;
    expect(() => ruleMaterials(m)).toThrow(/materials\.clay\.materialId/);
  });
  it('a diggable material needs a dig time and spans; air is passable and not diggable', () => {
    const m = clone(MATERIALS);
    m.materials.topsoil.grainDigS = 0;
    expect(() => ruleMaterials(m)).toThrow(/topsoil\.grainDigS/);
    const n = clone(MATERIALS);
    n.materials.sand.spanDryCm = 0;
    expect(() => ruleMaterials(n)).toThrow(/sand\.spanDryCm/);
    const o = clone(MATERIALS);
    o.materials.air.diggableFlag = true;
    expect(() => ruleMaterials(o)).toThrow(/air/);
  });
  it('cites a bibliography key that exists, and covers the drainage and heat values', () => {
    const m = clone(MATERIALS);
    m.sources['/materials/clay/heatStoreRatio'] = {
      keys: ['nobody1999'],
      conf: 'gen',
      verify: false,
    };
    expect(() => validateMaterials(m, BIBLIOGRAPHY)).toThrow(/nobody1999/);
    const n = clone(MATERIALS);
    delete n.sources['/materials/sand/drainageCmPerGameDay'];
    expect(() => validateMaterials(n, BIBLIOGRAPHY)).toThrow(/sand\/drainageCmPerGameDay/);
  });
  it('a lint error names a numeric key without its unit suffix', () => {
    const bad = clone(MATERIALS_SCHEMA);
    const def = (bad.$defs as Record<string, { properties: Record<string, unknown> }>)[
      'MaterialDef'
    ] as { properties: Record<string, unknown> };
    def.properties['spanMoist'] = def.properties['spanMoistCm'];
    expect(() => lintSchema(bad)).toThrow(/spanMoist must end with its x-unit Cm/);
  });
});

describe('tuning sections soil, dig, collapse, water, climate, founding, tunnel', () => {
  it('validate as shipped', () => {
    expect(() => validateTuning(clone(TUNING))).not.toThrow();
  });
  it.each([
    ['soil', 'grainsPerCellCount', 8],
    ['soil', 'entranceMinSpacingCm', 8],
    ['soil', 'moundHalfWidthCm', 40],
    ['soil', 'roomMinWidthCount', 3],
    ['soil', 'roomMinCellsCount', 16],
    ['dig', 'refSizeMm', 4],
    ['dig', 'cellsPerDiggerCount', 1],
    ['dig', 'moundRadiusCm', 3],
    ['dig', 'autoMarkCellsPerWindowCount', 4],
    ['dig', 'autoMarkCellsMaxCount', 48],
    ['dig', 'autoTunnelCm', 6],
    ['dig', 'autoRoomBlockWidthCm', 6],
    ['dig', 'autoRoomBlockHeightCm', 4],
    ['dig', 'autoRoomMaxCellsCount', 250],
    ['dig', 'autoRoomGapCm', 2],
    ['dig', 'expandAboveRatio', 0.07],
    ['collapse', 'moistThresholdFraction', 0.4],
    ['collapse', 'rainWetDepthCm', 10],
    ['collapse', 'rainCollapseCheckTicks', 720],
    ['water', 'rainGroundwaterRiseCm', 40],
    ['water', 'groundwaterRiseCmPerGameHour', 5],
    ['water', 'clayPondRowsPerGameHour', 1],
    ['water', 'drownHazardPerGameHour', 0.05],
    ['water', 'broodDrownHazardPerGameHour', 0.1],
    ['climate', 'environmentPeriodTicks', 50],
    ['climate', 'deepCoolingC', 8],
    ['climate', 'broodOptimumC', 28],
    ['climate', 'broodHumidityMinQ8', 153],
    ['climate', 'airCellsPerEntranceCm2', 2000],
    ['climate', 'co2OnsetQ8', 128],
    ['climate', 'co2MinSpeedQ8', 192],
    ['climate', 'broodMoveProb', 0.1],
    ['climate', 'queenMinStayGameDays', 0.25],
    ['climate', 'queenWalkTimeoutS', 300],
    ['climate', 'queenHungryCapFraction', 0.75],
    ['climate', 'queenFeedHorizonGameDays', 0.15],
    ['climate', 'forageTrailMinLoadFraction', 1],
    ['founding', 'foundingPickTimeoutS', 120],
    ['founding', 'foundingHazardPerGameHour', 0.002],
    ['founding', 'foundingSealCellsCount', 2],
    ['tunnel', 'tunnelAntsPerCmWidthCount', 5],
  ] as const)('%s.%s = %s (numbers file)', (section, key, value) => {
    expect((TUNING[section] as unknown as Record<string, number>)[key]).toBe(value);
  });
  it('the nest field steer cadence is an integer from 1 to 5 ticks (the sqrtDt table has 6 entries)', () => {
    const n = TUNING.climate.nestFieldSteerCadenceTicks;
    expect(Number.isInteger(n) && n >= 1 && n <= 5).toBe(true);
    for (const bad of [0, 6, 1.5, -1]) {
      const f = clone(TUNING);
      f.climate.nestFieldSteerCadenceTicks = bad;
      expect(() => validateTuning(f)).toThrow(/tuning\.climate\.nestFieldSteerCadenceTicks/);
    }
  });
  it('every numeric key of the new sections carries a unit suffix', () => {
    const t = TUNING;
    const keys = numericKeys([t.soil, t.dig, t.collapse, t.water, t.climate, t.founding, t.tunnel]);
    expect(keys.length).toBeGreaterThan(30);
    expect(keys.filter((k) => !UNIT_SUFFIXES.some((s) => k.endsWith(s)))).toEqual([]);
  });
  it('rejects values outside the range with the section path', () => {
    const a = clone(TUNING);
    a.soil.grainsPerCellCount = 9;
    expect(() => validateTuning(a)).toThrow(/tuning\.soil\.grainsPerCellCount/);
    const b = clone(TUNING);
    b.collapse.rainCollapseCheckTicks = 0;
    expect(() => validateTuning(b)).toThrow(/tuning\.collapse\.rainCollapseCheckTicks/);
    const c = clone(TUNING);
    c.water.drownHazardPerGameHour = 2;
    expect(() => validateTuning(c)).toThrow(/tuning\.water\.drownHazardPerGameHour/);
    const d = clone(TUNING) as unknown as { founding: Record<string, unknown> };
    delete d.founding['foundingHazardPerGameHour'];
    expect(() => validateTuning(d)).toThrow(
      /tuning\.founding\.foundingHazardPerGameHour: is missing/,
    );
    for (const bad of [0.49, 1.01]) {
      const f = clone(TUNING);
      f.climate.forageTrailMinLoadFraction = bad;
      expect(() => validateTuning(f)).toThrow(/tuning\.climate\.forageTrailMinLoadFraction/);
    }
    const e = clone(TUNING) as unknown as { tunnel: Record<string, unknown> };
    e.tunnel['antsPerCm'] = 5;
    expect(() => validateTuning(e)).toThrow(/tuning\.tunnel\.antsPerCm: is unknown/);
  });
  it('cross-field: size clamp, humidity bases and brood bands are ordered', () => {
    const a = clone(TUNING);
    a.dig.digSizeFactorMinRatio = 1;
    a.dig.digSizeFactorMaxRatio = 1;
    expect(() => validateTuning(a)).toThrow(/dig\.digSizeFactorMinRatio/);
    const b = clone(TUNING);
    b.climate.humidityBaseDryQ8 = 250;
    expect(() => validateTuning(b)).toThrow(/climate\.humidityBaseDryQ8/);
    const c = clone(TUNING);
    c.dig.autoMarkCellsMaxCount = 8;
    c.dig.autoMarkCellsPerWindowCount = 8;
    expect(() => validateTuning(c)).not.toThrow();
    const d: Tuning = clone(TUNING);
    d.dig.autoMarkCellsMaxCount = 8;
    d.dig.autoMarkCellsPerWindowCount = 8;
    d.dig.autoRoomBlockWidthCm = 4;
    d.dig.autoRoomBlockHeightCm = 3; // 12 cells < roomMinCellsCount 16
    expect(() => validateTuning(d)).toThrow(/dig\.autoRoomBlockWidthCm/);
  });
});

describe('species lasius_niger: foundingParams and ceilingSpanRatio', () => {
  const sp = getSpecies('lasius_niger');
  it('keeps founding as the mode (claustral) and adds the block under foundingParams', () => {
    expect(sp.founding).toBe('claustral');
    expect(sp.foundingParams).toBeDefined();
  });
  it.each([
    ['foundingShaftDepthCm', 10],
    ['foundingChamberWidthCm', 4],
    ['foundingChamberHeightCm', 4],
    ['foundingReserveUgSugar', 1250],
    ['foundingProteinUgPrey', 750],
    ['foundingEggBatchCount', 12],
    ['foundingFirstEggRealDays', 2],
    ['naniticCountCount', 10],
    ['naniticSizeRatio', 0.7],
    ['naniticLifespanRatio', 0.7],
    ['naniticsToOpenCount', 3],
    ['queenWalkSpeedCmS', 1.5],
    ['queenDigRatio', 1.5],
    ['foundingQueenMetabolismRatio', 0.75],
    ['foundingBroodDurationRatio', 0.833],
  ] as const)('%s = %s (numbers file 3)', (k, v) => {
    expect((sp.foundingParams as unknown as Record<string, number>)[k]).toBe(v);
  });
  it('ceilingSpanRatio is 1 for the reference species', () => {
    expect(sp.ceilingSpanRatio).toBe(1);
  });
  it('every numeric key of the block carries a unit suffix and has a sources entry', () => {
    const keys = numericKeys(sp.foundingParams);
    expect(keys.filter((k) => !UNIT_SUFFIXES.some((s) => k.endsWith(s)))).toEqual([]);
    for (const k of Object.keys(sp.foundingParams))
      expect(sp.sources[`/foundingParams/${k}`], k).toBeDefined();
    expect(sp.sources['/ceilingSpanRatio']).toBeDefined();
    expect(sp.sources['/foundingParams/foundingBroodDurationRatio']).toMatchObject({
      keys: ['szabo2023', 'tschinkel1993'],
      conf: 'Ln',
    });
  });
  it('rejects a missing block, an unknown key and a value out of range', () => {
    const a = clone(sp) as Partial<SpeciesDef>;
    delete a.foundingParams;
    expect(() => validateSpecies(a, BIBLIOGRAPHY)).toThrow(/foundingParams: is missing/);
    const b = clone(sp);
    b.foundingParams.naniticSizeRatio = 1.4;
    expect(() => validateSpecies(b, BIBLIOGRAPHY)).toThrow(/foundingParams\.naniticSizeRatio/);
    const c = clone(sp);
    (c.foundingParams as unknown as Record<string, number>)['nanitics'] = 1;
    expect(() => validateSpecies(c, BIBLIOGRAPHY)).toThrow(/foundingParams\.nanitics: is unknown/);
    const d = clone(sp);
    delete d.sources['/foundingParams/queenDigRatio'];
    expect(() => validateSpecies(d, BIBLIOGRAPHY)).toThrow(/queenDigRatio/);
  });
  it('the nanitics needed to open cannot exceed the nanitics raised', () => {
    const c = clone(sp);
    c.foundingParams.naniticsToOpenCount = 11;
    expect(() => validateSpecies(c, BIBLIOGRAPHY)).toThrow(/naniticsToOpenCount/);
  });
});

describe('the four M2 scenarios', () => {
  it('load and validate, and are listed in NEST_SCENARIOS only', () => {
    expect(NEST_SCENARIOS.map((s) => s.id)).toEqual(NEST_IDS);
    for (const id of NEST_IDS) {
      expect(
        ALL_SCENARIOS.some((s) => s.id === id),
        id,
      ).toBe(false);
      expect(
        SCENARIOS.some((s) => s.id === id),
        id,
      ).toBe(false);
      expect(() => validateScenario(clone(getScenario(id)), ctx), id).not.toThrow();
    }
  });
  it('M2_DATA_FILES adds them to the shipped data and DATA_FILES stays as it was', () => {
    expect(M2_DATA_FILES.scenarios.map((s) => s.id)).toEqual([
      ...ALL_SCENARIOS.map((s) => s.id),
      ...NEST_IDS,
    ]);
    expect(DATA_FILES.scenarios).toBe(ALL_SCENARIOS);
    expect(M2_DATA_FILES.materials).toBe(MATERIALS);
    expect(DATA_FILES.materials).toBe(MATERIALS);
  });
  it('m2-founding: garden soil, 256 x 200 section, queen only, founding mode, landing at x 128', () => {
    const s = getScenario('m2-founding');
    expect(s.colonyModel).toBe('living');
    expect(s.species).toBe('lasius_niger');
    expect(s.nest?.mode).toBe('founding');
    expect([s.nest?.sectionWidthCm, s.nest?.sectionDepthCm]).toEqual([256, 200]);
    expect(s.nest?.landingXCm).toBe(128);
    expect(s.nest?.maxNestsCount).toBeGreaterThanOrEqual(2);
    expect(s.founders).toMatchObject({
      queenCount: 1,
      workerCount: 0,
      eggCount: 0,
      larvaCount: 0,
      pupaCount: 0,
    });
    expect(s.antCount).toBe(0);
    expect(s.soil?.bands.map((b) => b.toDepthCm)).toEqual([25, 60, 200]);
    expect(s.soil?.bands[0]?.materialWeights).toEqual({ topsoil: 0.92, sand: 0.05, clay: 0.03 });
    expect(s.soil?.groundwaterDepthCm).toBe(150);
    expect(s.soil?.moistureBaseFraction).toBe(0.6);
    expect(s.soil?.stones).toEqual({ perSquareMetreCount: 6, radiusMinCm: 1, radiusMaxCm: 6 });
    expect(s.soil?.roots).toMatchObject({ perMetreCount: 2, lengthMinCm: 10, lengthMaxCm: 40 });
    expect(s.events ?? []).toEqual([]);
  });
  it('m2-nest: the garden section with six scheduled rains of 0.15 to 0.3 game days, one heavy', () => {
    const s = getScenario('m2-nest');
    expect(s.nest?.mode).toBe('founding');
    const rains = (s.events ?? []).filter((e) => e.kind === 'rain');
    expect(rains).toHaveLength(6);
    for (const r of rains) {
      expect(r.durationGameDays).toBeGreaterThanOrEqual(0.15);
      expect(r.durationGameDays).toBeLessThanOrEqual(0.3);
    }
    expect(rains.filter((r) => r.intensityFraction === 1)).toHaveLength(1);
    expect(s.piles?.length).toBeGreaterThan(0);
  });
  it('m2-rain-collapse: 128 x 64 topsoil, three rooms, one rain event at tick 100', () => {
    const s = getScenario('m2-rain-collapse');
    expect(s.nest?.mode).toBe('prebuilt');
    expect([s.nest?.sectionWidthCm, s.nest?.sectionDepthCm]).toEqual([128, 64]);
    expect(s.soil?.bands).toEqual([{ toDepthCm: 64, materialWeights: { topsoil: 1 } }]);
    expect(s.soil?.stones?.perSquareMetreCount).toBe(0);
    expect(s.soil?.roots?.perMetreCount).toBe(0);
    expect(s.soil?.groundwaterDepthCm).toBe(200);
    const rooms = (s.nest?.carve ?? []).filter((c) => c.widthCm > 1);
    expect(rooms.map((c) => [c.widthCm, c.heightCm, c.yCm])).toEqual([
      [12, 4, 4],
      [4, 4, 4],
      [8, 4, 30],
    ]);
    expect((s.nest?.entranceXCm ?? []).length).toBe(3);
    expect(s.events).toHaveLength(1);
    expect(s.events?.[0]).toMatchObject({ kind: 'rain' });
    expect(Math.round((s.events?.[0]?.atGameDays ?? 0) * 7200)).toBe(100);
  });
  it('bench-20k-nest: 512 x 200 section, 20,000 workers, capacity 65,536, 12 tagged rooms', () => {
    const s = getScenario('bench-20k-nest');
    expect([s.nest?.sectionWidthCm, s.nest?.sectionDepthCm]).toEqual([512, 200]);
    expect(s.nest?.mode).toBe('prebuilt');
    expect(s.founders?.workerCount).toBe(20000);
    expect(s.capacityAnts).toBe(65536);
    expect(s.events ?? []).toEqual([]);
    const tagged = (s.nest?.carve ?? []).filter((c) => c.tag !== 'general' && c.widthCm >= 3);
    expect(tagged).toHaveLength(12);
    expect(s.soil?.bands).toEqual([{ toDepthCm: 200, materialWeights: { topsoil: 1 } }]);
  });
});

describe('scenario rules of the M2 blocks', () => {
  const nest = (): ScenarioDef => clone(getScenario('m2-nest'));
  const rain = (): ScenarioDef => clone(getScenario('m2-rain-collapse'));
  it('a soil block needs section sizes, and section keys need a soil block', () => {
    const a = nest();
    delete a.nest?.sectionWidthCm;
    expect(() => validateScenario(a, ctx)).toThrow(/nest\.sectionWidthCm/);
    const b = nest();
    delete b.soil;
    expect(() => validateScenario(b, ctx)).toThrow(/soil.*required/);
    const c = clone(getScenario('m1-colony'));
    (c.nest as { sectionWidthCm?: number }).sectionWidthCm = 256;
    expect(() => validateScenario(c, ctx)).toThrow(/sectionWidthCm/);
  });
  it('rejects a section above 512 x 200 and more than 16 nests, with the path', () => {
    const a = nest();
    (a.nest as { sectionWidthCm: number }).sectionWidthCm = 600;
    expect(() => validateScenario(a, ctx)).toThrow(/nest\.sectionWidthCm: must be in/);
    const b = nest();
    (b.nest as { sectionDepthCm: number }).sectionDepthCm = 201;
    expect(() => validateScenario(b, ctx)).toThrow(/nest\.sectionDepthCm: must be in/);
    const c = nest();
    (c.nest as { maxNestsCount: number }).maxNestsCount = 17;
    expect(() => validateScenario(c, ctx)).toThrow(/nest\.maxNestsCount: must be in/);
  });
  it('founding mode needs a landing point inside the world and a queen-only start', () => {
    const a = nest();
    delete a.nest?.landingXCm;
    expect(() => validateScenario(a, ctx)).toThrow(/landingXCm/);
    const b = nest();
    (b.nest as { landingYCm: number }).landingYCm = b.worldHeightCm + 1;
    expect(() => validateScenario(b, ctx)).toThrow(/landing/);
    const c = nest();
    (c.founders as { workerCount: number }).workerCount = 5;
    c.antCount = 5;
    expect(() => validateScenario(c, ctx)).toThrow(/founders/);
    const d = nest();
    (d.nest as { carve: unknown[] }).carve = [
      { xCm: 1, yCm: 0, widthCm: 4, heightCm: 4, tag: 'queen' },
    ];
    expect(() => validateScenario(d, ctx)).toThrow(/carve/);
  });
  it('prebuilt mode needs carved rooms inside the section and entrances on carved ground cells', () => {
    const a = rain();
    (a.nest?.carve as { widthCm: number }[])[0]!.widthCm = 200;
    expect(() => validateScenario(a, ctx)).toThrow(/carve\[0\].*section/);
    const b = rain();
    (b.nest as { entranceXCm: number[] }).entranceXCm = [100];
    expect(() => validateScenario(b, ctx)).toThrow(/entranceXCm\[0\]/);
    const c = rain();
    delete c.nest?.carve;
    expect(() => validateScenario(c, ctx)).toThrow(/carve/);
    const d = rain();
    (d.nest as { chamberWidthCm: number }).chamberWidthCm = 40;
    expect(() => validateScenario(d, ctx)).toThrow(/chamber/);
  });
  it('legacy chamber fields stay all-or-none and a legacy nest has no M2 keys', () => {
    const a = clone(getScenario('m1-colony'));
    delete a.nest?.portalXCm;
    expect(() => validateScenario(a, ctx)).toThrow(/portalXCm/);
    const b = clone(getScenario('m1-colony'));
    (b.nest as { mode: string }).mode = 'prebuilt';
    expect(() => validateScenario(b, ctx)).toThrow(/nest\.mode/);
  });
  it('soil bands: ascending, covering the section, weights of diggable materials summing to 1', () => {
    const base = nest();
    const run = (f: (s: ScenarioDef) => void): void => {
      const s = clone(base);
      f(s);
      ruleSoilBlock(s);
    };
    expect(() => run(() => undefined)).not.toThrow();
    expect(() => run((s) => ((s.soil?.bands[1] as { toDepthCm: number }).toDepthCm = 20))).toThrow(
      /bands\[1\]\.toDepthCm/,
    );
    expect(() => run((s) => ((s.soil?.bands[2] as { toDepthCm: number }).toDepthCm = 150))).toThrow(
      /section/,
    );
    expect(() =>
      run(
        (s) =>
          ((s.soil?.bands[0] as { materialWeights: Record<string, number> }).materialWeights = {
            topsoil: 0.5,
          }),
      ),
    ).toThrow(/sum to 1/);
    expect(() =>
      run(
        (s) =>
          ((s.soil?.bands[0] as { materialWeights: Record<string, number> }).materialWeights = {
            stone: 1,
          }),
      ),
    ).toThrow(/stone/);
    expect(() => run((s) => ((s.soil!.stones as { radiusMinCm: number }).radiusMinCm = 9))).toThrow(
      /radiusMinCm/,
    );
    expect(() => run((s) => ((s.soil!.roots as { lengthMinCm: number }).lengthMinCm = 50))).toThrow(
      /lengthMinCm/,
    );
  });
  it('rain and vibration events carry their own fields and nothing else', () => {
    const ev = (e: Record<string, unknown>): ScenarioDef => {
      const s = nest();
      s.events = [e as never];
      return s;
    };
    ruleEvents(ev({ kind: 'rain', atGameDays: 3, durationGameDays: 0.2, intensityFraction: 0.5 }));
    ruleEvents(ev({ kind: 'vibration', atGameDays: 3, nest: 0 }));
    expect(() => ruleEvents(ev({ kind: 'rain', atGameDays: 3, intensityFraction: 1 }))).toThrow(
      /durationGameDays/,
    );
    expect(() =>
      ruleEvents(ev({ kind: 'vibration', atGameDays: 3, nest: 0, intensityFraction: 1 })),
    ).toThrow(/intensityFraction.*not used/);
    expect(() => ruleEvents(ev({ kind: 'vibration', atGameDays: 3 }))).toThrow(/nest/);
    expect(() =>
      ruleEvents(
        ev({ kind: 'cutNutrient', atGameDays: 1, nutrient: 'sugar', durationGameDays: 1 }),
      ),
    ).toThrow(/durationGameDays.*not used/);
    const bad = nest();
    bad.events = [{ kind: 'vibration', atGameDays: 3, nest: 5 }];
    expect(() => ruleNestM2(bad)).toThrow(/events\[0\]\.nest/);
    const worse = nest();
    worse.events = [{ kind: 'rain', atGameDays: 3, durationGameDays: 0.2, intensityFraction: 2 }];
    expect(() => validateScenario(worse, ctx)).toThrow(/intensityFraction/);
  });
  it('rain events need a soil block', () => {
    const s = clone(getScenario('m1-colony'));
    s.events = [{ kind: 'rain', atGameDays: 3, durationGameDays: 0.2, intensityFraction: 0.5 }];
    expect(() => validateScenario(s, ctx)).toThrow(/rain.*soil/);
  });
  it('checkSchema still names the path of a wrong enum', () => {
    const s = nest();
    (s.nest as { mode: string }).mode = 'open';
    expect(() => checkSchema(SCHEMAS.scenario, s, 'scenario(m2-nest)')).toThrow(
      /nest\.mode: must be one of/,
    );
  });
});

describe('data hash: legacy bytes do not move (ADR-005 section 8, ADR-006 section 15)', () => {
  it('a legacy living run hashes none of the M2 sections or species keys', () => {
    for (const id of ['m1-colony', 'm1-famine']) {
      if (!ALL_SCENARIOS.some((s) => s.id === id)) continue;
      const t = canonicalDataFor(DATA_FILES, id);
      for (const k of [
        '"soil"',
        '"dig"',
        '"collapse"',
        '"water"',
        '"climate"',
        '"founding":{',
        '"tunnel"',
        'foundingParams',
        'ceilingSpanRatio',
        'grainDigS',
      ])
        expect(t, `${id} ${k}`).not.toContain(k);
      expect(t).toContain('"founding":"claustral"');
    }
  });
  it('editing an M2 section leaves legacy bytes alone and changes the M2 scenarios', () => {
    const t = clone(TUNING);
    t.soil.entranceMinSpacingCm = 9;
    t.dig.autoTunnelCm = 7;
    const files: DataFiles = { ...M2_DATA_FILES, tuning: t };
    for (const s of ALL_SCENARIOS)
      expect(canonicalDataFor(files, s.id), s.id).toBe(canonicalDataFor(M2_DATA_FILES, s.id));
    for (const id of NEST_IDS)
      expect(canonicalDataFor(files, id), id).not.toBe(canonicalDataFor(M2_DATA_FILES, id));
  });
  it('editing materials or the species founding block changes the M2 scenarios only', () => {
    const m = clone(MATERIALS);
    m.materials.clay.spanMoistCm = 11;
    const sp = clone(getSpecies('lasius_niger'));
    sp.foundingParams.foundingShaftDepthCm = 12;
    for (const files of [
      { ...M2_DATA_FILES, materials: m },
      { ...M2_DATA_FILES, species: [sp] },
    ] as DataFiles[]) {
      for (const s of ALL_SCENARIOS)
        expect(canonicalDataFor(files, s.id), s.id).toBe(canonicalDataFor(M2_DATA_FILES, s.id));
      for (const id of NEST_IDS)
        expect(canonicalDataFor(files, id), id).not.toBe(canonicalDataFor(M2_DATA_FILES, id));
    }
  });
  it('an M2 run hashes materials, the new sections and the species block', () => {
    const t = canonicalDataFor(M2_DATA_FILES, 'm2-nest');
    for (const k of ['"materials":', 'grainDigS', '"soil":', '"founding":{', 'foundingParams'])
      expect(t).toContain(k);
    expect(t).not.toContain('"sources"');
  });
  it('the shipped bundle of an M2 scenario is ASCII and dataBytesFor finds it without a bundle', () => {
    for (const id of NEST_IDS) {
      expect(text(dataBytesFor(id))[0]).toBe('{');
      expect(dataBytesFor(id)).toEqual(dataBytesFor(id, M2_DATA_FILES));
    }
  });
  it('adding the M2 scenarios changed no other scenario bytes', () => {
    for (const s of ALL_SCENARIOS)
      expect(canonicalDataFor(M2_DATA_FILES, s.id)).toBe(canonicalDataFor(DATA_FILES, s.id));
  });
});

describe('tuning section disease (numbers file section 7.2)', () => {
  it.each([
    ['corpseInfectiousAfterRealDays', 2],
    ['roomExposurePerCorpsePerRealDay', 0.02],
    ['contactTransmissionFraction', 0.05],
    ['contactInfectionKillFraction', 0.05],
    ['groomingClearFraction', 0.2],
    ['selfGroomClearPerRealDay', 0.5],
    ['allogroomContactsPerRealDay', 8],
    ['nurseBroodGroomClearFraction', 0.3],
    ['exposedCarryRealDays', 1],
    ['infectionLethalRealDays', 3],
    ['infectionKillFraction', 0.6],
  ] as const)('disease.%s = %s', (key, value) => {
    expect((TUNING as unknown as { disease: Record<string, number> }).disease[key]).toBe(value);
  });
  it('rejects a value outside its range with the section path', () => {
    const a = clone(TUNING) as unknown as { disease: Record<string, number> };
    a.disease['infectionKillFraction'] = 0.9;
    expect(() => validateTuning(a)).toThrow(/tuning\.disease\.infectionKillFraction/);
  });
  it('allogroomContactsPerRealDay accepts 0 (off) to 20 and rejects outside', () => {
    for (const v of [0, 20]) {
      const a = clone(TUNING) as unknown as { disease: Record<string, number> };
      a.disease['allogroomContactsPerRealDay'] = v;
      expect(() => validateTuning(a)).not.toThrow();
    }
    for (const v of [-1, 21]) {
      const a = clone(TUNING) as unknown as { disease: Record<string, number> };
      a.disease['allogroomContactsPerRealDay'] = v;
      expect(() => validateTuning(a)).toThrow(/tuning\.disease\.allogroomContactsPerRealDay/);
    }
  });
  it('the contact route is no deadlier than the room route', () => {
    const a = clone(TUNING) as unknown as { disease: Record<string, number> };
    a.disease['contactInfectionKillFraction'] = 0.1;
    a.disease['infectionKillFraction'] = 0.4;
    expect(() => validateTuning(a)).not.toThrow();
  });
});
