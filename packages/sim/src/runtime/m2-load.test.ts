/**
 * M2-D runtime conversion (ADR-006 section 15): materials, nest tuning, species founding block,
 * the M2 scenario blocks and the rain and vibration events, converted once at load (ADR-005
 * section 5). Legacy scenarios load as before and keep their data hashes.
 */
import { ALL_SCENARIOS, DATA_FILES, M2_DATA_FILES, type DataFiles } from '@formicarium/data';
import { describe, expect, it } from 'vitest';
import { dataHashFor } from './data-hash.ts';
import { loadDefaultRuntime, loadRuntime } from './load.ts';
import { EventKind, NestMode, ZoneKind } from './scenario.ts';

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/**
 * Data hashes of every shipped scenario. They were those of main before M2-D; they move only
 * when a data file changes (PERF-JS step 4 added `ant.walkerSteerCadenceTicks`, 2026-12-09).
 */
const LEGACY_DATA_HASH: Record<string, string> = {
  'trail-toy': '77efe079',
  'two-sources': '5ac5c19f',
  'two-sources-ratio15': '53c34f11',
  'two-sources-ratio3': '3448b9f0',
  'two-sources-ratio12': '9b639d06',
  'two-sources-equal': 'd0622d0e',
  'bench-20k': 'a9eea920',
  'tutorial-meadow': 'a04a0b4f',
  'm1-colony': '7fbfe974',
  'm1-colony-lean': 'bafb87b1',
  'm1-sugar-cut': '63b50e85',
  'm1-protein-cut': 'b2646d6',
  'm1-queen-removed': 'd19b750d',
  'bench-20k-living': '22abbe89',
  'war-symmetric': '8a4c78d7',
  'war-symmetric-watch': '6b822403',
  'war-outnumbered': 'd4c192b',
  'war-outnumbered-watch': 'b3952d4a',
  'war-pavement': '85429bfa',
  'war-pavement-watch': '1e72de70',
  'war-duel': 'de92747e',
  'war-arena-2to1': '9cf91e92',
  'war-bench-10k': '125bf231',
  'tutorial-duel': 'd357071f',
};

describe('legacy scenarios load unchanged', () => {
  it('every legacy data hash is the one of main before M2-D', () => {
    expect(ALL_SCENARIOS.map((s) => s.id)).toEqual(Object.keys(LEGACY_DATA_HASH));
    for (const s of ALL_SCENARIOS)
      expect((dataHashFor(s.id) >>> 0).toString(16), s.id).toBe(LEGACY_DATA_HASH[s.id]);
  });
  it('a legacy living scenario keeps its chamber and has no M2 block', () => {
    const rt = loadDefaultRuntime('m1-colony');
    expect(rt.scenario.nest).not.toBeNull();
    expect(rt.scenario.nest?.zones).toHaveLength(4);
    expect(rt.scenario.nestM2).toBeNull();
  });
  it('a toy scenario has no nest at all', () => {
    const rt = loadDefaultRuntime('trail-toy');
    expect(rt.scenario.nest).toBeNull();
    expect(rt.scenario.nestM2).toBeNull();
  });
  it('the runtime always carries the converted materials and nest tuning', () => {
    const rt = loadDefaultRuntime('trail-toy');
    expect(rt.materials.grainDigTicks).toHaveLength(16);
    expect(rt.tuning.nest.soil.grainsPerCell).toBe(8);
  });
});

describe('materials (ids fixed by ADR-006 3.1)', () => {
  const m = loadDefaultRuntime('m2-nest').materials;
  it('indexes by material id with 16 slots; reserved ids are inert', () => {
    for (const a of [m.grainDigTicks, m.spanDryCells, m.spanMoistCells, m.spanWetCells])
      expect(a).toHaveLength(16);
    for (let id = 9; id < 16; id++) {
      expect(m.diggable[id]).toBe(0);
      expect(m.grainDigTicks[id]).toBe(0);
    }
  });
  it('dig times are ticks: round(s x 10)', () => {
    expect([1, 2, 3, 4, 7].map((id) => m.grainDigTicks[id])).toEqual([20, 40, 15, 10, 80]);
    expect(m.grainDigTicks[0]).toBe(0);
    expect(m.grainDigTicks[6]).toBe(0);
  });
  it('spans are whole cells per moisture class', () => {
    expect([m.spanDryCells[1], m.spanMoistCells[1], m.spanWetCells[1]]).toEqual([5, 8, 4]);
    expect([m.spanDryCells[3], m.spanMoistCells[3], m.spanWetCells[3]]).toEqual([2, 5, 3]);
  });
  it('flags are bytes by id', () => {
    expect(Array.from(m.diggable.slice(0, 9))).toEqual([0, 1, 1, 1, 1, 0, 0, 0, 0]);
    expect(Array.from(m.anchor.slice(0, 9))).toEqual([0, 0, 0, 0, 0, 1, 1, 1, 1]);
    expect(Array.from(m.passableWhenDug.slice(0, 9))).toEqual([1, 1, 1, 1, 1, 0, 0, 1, 0]);
  });
  it('moisture dig factors are Q8 by id and class (dry, moist, wet)', () => {
    expect(Array.from(m.digFactorQ8.slice(1 * 3, 1 * 3 + 3))).toEqual([384, 256, 320]);
    expect(Array.from(m.digFactorQ8.slice(2 * 3, 2 * 3 + 3))).toEqual([768, 256, 512]);
  });
  it('drainage is pu per environment update: round(cm x 256 x period / 7200)', () => {
    // 50-tick update: topsoil 20 cm/gd = 35.6 pu, clay 7.1, sand 142.2, loose 71.1
    expect([1, 2, 3, 4].map((id) => m.drainagePuPerUpdate[id])).toEqual([36, 7, 142, 71]);
  });
  it('heat store is Q8 of the ratio', () => {
    expect(m.heatStoreQ8[1]).toBe(256);
    expect(m.heatStoreQ8[2]).toBe(307);
    expect(m.heatStoreQ8[6]).toBe(512);
  });
  it('the update period of the climate section feeds the drainage conversion', () => {
    const files: DataFiles = clone(M2_DATA_FILES);
    files.tuning.climate.environmentPeriodTicks = 100;
    const rt = loadRuntime(files, 'm2-nest');
    expect(rt.materials.drainagePuPerUpdate[3]).toBe(284);
  });
});

describe('nest tuning in runtime units', () => {
  const t = loadDefaultRuntime('m2-nest').tuning.nest;
  it('soil and dig', () => {
    expect(t.soil.entranceMinSpacingCells).toBe(8);
    expect(t.soil.moundHalfWidthCells).toBe(40);
    expect(t.soil.roomMinWidthCells).toBe(3);
    expect(t.soil.roomMinCells).toBe(16);
    expect(t.dig.refSizeTenthMm).toBe(40);
    expect(t.dig.sizeFactorMinQ8).toBe(128);
    expect(t.dig.sizeFactorMaxQ8).toBe(384);
    expect(t.dig.sizeExponentQ8).toBe(256);
    expect(t.dig.cellsPerDigger).toBe(1);
    expect(t.dig.foragerBiasQ8).toBe(128);
    expect(t.dig.moundRadiusPu).toBe(768);
    expect(t.dig.autoMarkCellsPerWindow).toBe(4);
    expect(t.dig.autoMarkCellsMax).toBe(48);
    expect(t.dig.autoTunnelCells).toBe(6);
    expect([t.dig.autoRoomBlockWidthCells, t.dig.autoRoomBlockHeightCells]).toEqual([6, 4]);
    expect(t.dig.expandAboveQ16).toBe(4588);
  });
  it('collapse', () => {
    expect(t.collapse.moistThresholdQ8).toBe(102);
    expect(t.collapse.rainWetDepthCells).toBe(10);
    expect(t.collapse.rainCheckTicks).toBe(720);
    expect(t.collapse.vibrationSpanQ8).toBe(256);
  });
  it('water: diel class, per environment update and per physiology visit', () => {
    expect(t.water.rainGroundwaterRisePu).toBe(40 * 256);
    // 5 cm per game hour = 1,280 pu per 300 ticks = 213 pu per 50-tick update (numbers file 8.2)
    expect(t.water.groundwaterRisePuPerUpdate).toBe(213);
    // 1 row per game hour: 50 / 300 rows per update, Q16
    expect(t.water.clayPondRowsPerUpdateQ16).toBe(Math.round((50 / 300) * 65536));
    // 0.05 per game hour, 10-tick visit: 0.05 x 10 / 300 per visit, Q32
    expect(t.water.drownPerVisitQ32).toBe(Math.round((0.05 * 10 * 4294967296) / 300));
    expect(t.water.broodDrownPerVisitQ32).toBe(Math.round((0.1 * 10 * 4294967296) / 300));
  });
  it('climate', () => {
    expect(t.climate.environmentPeriodTicks).toBe(50);
    expect(t.climate.dailyDampingDepthCm).toBe(12);
    expect(t.climate.deepCoolingCQ8).toBe(8 * 256);
    expect(t.climate.broodOptimumCQ8).toBe(28 * 256);
    expect(t.climate.humidityBaseQ8).toEqual([160, 230, 250]);
    expect(t.climate.humidityDepthGainQ8).toBe(512);
    expect(t.climate.broodHumidityMinQ8).toBe(153);
    expect(t.climate.airCellsPerEntranceCm2).toBe(2000);
    expect(t.climate.co2LoadGainQ8).toBe(64 * 256);
    expect(t.climate.co2ExitGainQ8).toBe(64);
    expect(t.climate.co2OnsetQ8).toBe(128);
    expect(t.climate.co2MinSpeedQ8).toBe(192);
    expect(t.climate.broodMoveQ16).toBe(6554);
    expect(t.climate.queenMinStayTicks).toBe(1800);
    expect(t.climate.queenWalkTimeoutTicks).toBe(3000);
    expect(t.climate.queenHungryQ8).toBe(192);
    expect(t.climate.queenFeedHorizonTicks).toBe(1080);
    expect(t.climate.forageTrailMinLoadQ8).toBe(256);
  });
  it('founding and tunnel', () => {
    expect(t.founding.pickTimeoutTicks).toBe(1200);
    expect(t.founding.hazardPerVisitQ32).toBe(Math.round((0.002 * 10 * 4294967296) / 300));
    expect(t.founding.sealCells).toBe(2);
    expect(t.tunnel.antsPerCmWidth).toBe(5);
  });
});

describe('species founding block in runtime units', () => {
  const f = loadDefaultRuntime('m2-nest').species[0]!.founding;
  it('geometry and stocks', () => {
    expect([f.shaftDepthCells, f.chamberWidthCells, f.chamberHeightCells]).toEqual([10, 4, 4]);
    expect(f.reserveNg).toBe(1_250_000);
    expect(f.proteinNg).toBe(750_000);
    expect(f.eggBatch).toBe(12);
  });
  it('time classes: first egg is life history, walking is a speed, the rest are ratios in Q8', () => {
    // 2 real days: 2 x 28 x 7200 / 365 = 1,104.7 -> 1,105 ticks (numbers file 3.3)
    expect(f.firstEggTicks).toBe(1105);
    expect(f.queenWalkSpeedUnits).toBe(614);
    expect(f.naniticCount).toBe(10);
    expect(f.naniticSizeQ8).toBe(179);
    expect(f.naniticMassQ16).toBe(Math.round(0.7 * 0.7 * 0.7 * 65536));
    expect(f.naniticLifespanQ8).toBe(179);
    expect(f.naniticsToOpen).toBe(3);
    expect(f.queenDigQ8).toBe(384);
    expect(f.queenMetabolismQ8).toBe(192);
    expect(f.broodDurationQ8).toBe(213);
  });
  it('ceilingSpanQ8 is on the species', () => {
    expect(loadDefaultRuntime('m2-nest').species[0]!.ceilingSpanQ8).toBe(256);
  });
});

describe('M2 scenarios in runtime units', () => {
  it('m2-founding: founding mode, section in cells, landing in pu, soil bands as Q16 thresholds', () => {
    const s = loadDefaultRuntime('m2-founding').scenario;
    expect(s.nest).toBeNull();
    const n = s.nestM2!;
    expect(n.mode).toBe(NestMode.FOUNDING);
    expect([n.sectionW, n.sectionD, n.maxNests]).toEqual([256, 200, 2]);
    expect([n.landingXPu, n.landingYPu]).toEqual([128 * 256, 300 * 256]);
    expect(n.carve).toEqual([]);
    expect(n.entranceX).toEqual([]);
    const soil = n.soil;
    expect(soil.bands.map((b) => b.toDepth)).toEqual([25, 60, 200]);
    // order topsoil, clay, sand, loose; cumulative Q16; the last threshold is exactly 65,536
    expect(soil.bands[0]!.cumQ16).toEqual([60293, 62259, 65536, 65536]);
    for (const b of soil.bands) expect(b.cumQ16[3]).toBe(65536);
    expect(soil.groundwaterDepth).toBe(150);
    expect(soil.moistureBaseQ8).toBe(154);
    expect(soil.stoneCount).toBe(Math.round((6 * 256 * 200) / 10000));
    expect([soil.stoneRadiusMinPu, soil.stoneRadiusMaxPu]).toEqual([256, 6 * 256]);
    expect(soil.rootCount).toBe(Math.round((2 * 256) / 100));
    expect([soil.rootLengthMin, soil.rootLengthMax, soil.rootMaxDepth]).toEqual([10, 40, 50]);
  });
  it('m2-nest: six rain events converted to ticks', () => {
    const ev = loadDefaultRuntime('m2-nest').scenario.events;
    expect(ev).toHaveLength(6);
    expect(ev.every((e) => e.kind === EventKind.RAIN)).toBe(true);
    expect(ev[0]).toMatchObject({ atTick: 3 * 7200, durationTicks: 1440, intensityQ8: 102 });
    expect(ev[2]).toMatchObject({ atTick: 12 * 7200, durationTicks: 2160, intensityQ8: 256 });
  });
  it('m2-rain-collapse: prebuilt carve with tags, entrances, one rain at tick 100', () => {
    const s = loadDefaultRuntime('m2-rain-collapse').scenario;
    const n = s.nestM2!;
    expect(n.mode).toBe(NestMode.PREBUILT);
    expect([n.sectionW, n.sectionD]).toEqual([128, 64]);
    expect([n.anchorXPu, n.anchorYPu]).toEqual([236 * 256, 300 * 256]);
    expect(n.carve[1]).toEqual({ x: 10, y: 4, w: 12, h: 4, tag: ZoneKind.BROOD });
    expect(n.carve.map((c) => c.tag)).toEqual([
      ZoneKind.GENERAL,
      ZoneKind.BROOD,
      ZoneKind.GENERAL,
      ZoneKind.QUEEN,
      ZoneKind.GENERAL,
      ZoneKind.STORE,
    ]);
    expect(n.entranceX).toEqual([10, 50, 90]);
    expect(s.events).toHaveLength(1);
    expect(s.events[0]).toMatchObject({ kind: EventKind.RAIN, atTick: 100 });
  });
  it('bench-20k-nest: 512 x 200 prebuilt section, 20,000 workers, 12 tagged rooms', () => {
    const s = loadDefaultRuntime('bench-20k-nest').scenario;
    expect([s.nestM2!.sectionW, s.nestM2!.sectionD]).toEqual([512, 200]);
    expect(s.founders?.workers).toBe(20000);
    expect(s.nestM2!.carve.filter((c) => c.tag !== ZoneKind.GENERAL && c.w >= 3)).toHaveLength(12);
  });
  it('a vibration event carries its nest row', () => {
    const files: DataFiles = clone(M2_DATA_FILES);
    const sc = files.scenarios.find((x) => x.id === 'm2-rain-collapse')!;
    sc.events = [{ kind: 'vibration', atGameDays: 1, nest: 1 }];
    const e = loadRuntime(files, 'm2-rain-collapse').scenario.events[0]!;
    expect(e).toMatchObject({ kind: EventKind.VIBRATION, nest: 1, atTick: 7200 });
  });
  it('founding scenarios load their species and have no chamber', () => {
    for (const id of ['m2-founding', 'm2-nest', 'm2-rain-collapse', 'bench-20k-nest']) {
      const rt = loadDefaultRuntime(id);
      expect(rt.species).toHaveLength(1);
      expect(rt.scenario.colonyModel).toBe('living');
      expect(rt.scenario.nest).toBeNull();
    }
  });
  it('data hashes of the M2 scenarios exist, differ and change with materials', () => {
    const ids = ['m2-founding', 'm2-nest', 'm2-rain-collapse', 'bench-20k-nest'];
    const hashes = ids.map((id) => dataHashFor(id));
    expect(new Set(hashes).size).toBe(4);
    const files: DataFiles = clone(M2_DATA_FILES);
    files.materials.materials.sand.spanWetCm = 2;
    expect(dataHashFor('m2-nest', files)).not.toBe(dataHashFor('m2-nest'));
    expect((dataHashFor('m1-colony', files) >>> 0).toString(16)).toBe(
      LEGACY_DATA_HASH['m1-colony'],
    );
  });
  it('the shipped DATA_FILES cannot load an M2 scenario but M2_DATA_FILES can', () => {
    expect(() => loadRuntime(DATA_FILES, 'm2-nest')).toThrow(/unknown scenario/);
    expect(() => loadRuntime(M2_DATA_FILES, 'm2-nest')).not.toThrow();
  });
});

describe('loader assertions name the field', () => {
  it('a dig time that rounds to zero ticks is refused', () => {
    const files: DataFiles = clone(M2_DATA_FILES);
    files.materials.materials.loose.grainDigS = 0.04;
    expect(() => loadRuntime(files, 'm2-nest')).toThrow(/materials\.loose\.grainDigS/);
  });
  it('a queen hunger fraction under one half is refused', () => {
    const files: DataFiles = clone(M2_DATA_FILES);
    files.tuning.climate.queenHungryCapFraction = 0.4;
    expect(() => loadRuntime(files, 'm2-nest')).toThrow(/queenHungryCapFraction/);
  });
  it('a queen feeding horizon under one nurse search period is refused', () => {
    const files: DataFiles = clone(M2_DATA_FILES);
    files.tuning.colony.nurseFindPeriodTicks = 2000;
    expect(() => loadRuntime(files, 'm2-nest')).toThrow(/queenFeedHorizon/);
  });
  it('the trail minimum load is on in the M2 bundle and off in a legacy scenario', () => {
    expect(loadDefaultRuntime('m2-nest').tuning.ant.forageTrailMinLoadQ8).toBe(256);
    expect(loadDefaultRuntime('m1-colony').tuning.ant.forageTrailMinLoadQ8).toBe(0);
    expect(loadDefaultRuntime('trail-toy').tuning.ant.forageTrailMinLoadQ8).toBe(0);
  });
  it('the nest field steer cadence is the data value in the M2 bundle and 1 in a legacy scenario', () => {
    const n = M2_DATA_FILES.tuning.climate.nestFieldSteerCadenceTicks;
    expect(loadDefaultRuntime('m2-nest').tuning.ant.nestFieldSteerCadenceTicks).toBe(n);
    expect(loadDefaultRuntime('m1-colony').tuning.ant.nestFieldSteerCadenceTicks).toBe(1);
    expect(loadDefaultRuntime('trail-toy').tuning.ant.nestFieldSteerCadenceTicks).toBe(1);
  });
  it('a trail minimum load outside 0.5 to 1 is refused', () => {
    for (const bad of [0.49, 1.01]) {
      const files: DataFiles = clone(M2_DATA_FILES);
      files.tuning.climate.forageTrailMinLoadFraction = bad;
      expect(() => loadRuntime(files, 'm2-nest')).toThrow(/forageTrailMinLoadFraction/);
    }
  });
  it('a walking speed beyond Uint16 is refused', () => {
    const files: DataFiles = clone(M2_DATA_FILES);
    files.species[0]!.foundingParams.queenWalkSpeedCmS = 200;
    expect(() => loadRuntime(files, 'm2-nest')).toThrow(/queenWalkSpeedCmS/);
  });
});
