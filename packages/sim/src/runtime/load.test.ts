import { describe, expect, it } from 'vitest';
import {
  ALL_SCENARIOS,
  DATA_FILES,
  SCHEMAS,
  SPECIES_SCHEMA,
  TUNING_SCHEMA,
  SCENARIO_SCHEMA,
  type DataFiles,
  type JsonSchema,
  type ScenarioDef,
  type SpeciesDef,
  type Tuning,
} from '@formicarium/data';
import { DATA_HASH } from '../scenario.ts';
import { Activity, CannibalStage } from './species.ts';
import { EventKind, ZoneKind } from './scenario.ts';
import { FOOD_IDS, Nutrient, foodIndex } from './foods.ts';
import { dataHashFor } from './data-hash.ts';
import { loadDefaultRuntime, loadRuntime } from './load.ts';

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const living = () => loadDefaultRuntime('m1-colony');
const SUGAR = foodIndex('sugar');
const PREY = foodIndex('prey');

function withFiles(
  edit: (f: { tuning: Tuning; species: SpeciesDef; scenario: ScenarioDef }) => void,
  id = 'm1-colony',
): DataFiles {
  const tuning = clone(DATA_FILES.tuning);
  const species = clone(DATA_FILES.species[0] as SpeciesDef);
  const scenarios = clone([...ALL_SCENARIOS]);
  const scenario = scenarios.find((s) => s.id === id) as ScenarioDef;
  edit({ tuning, species, scenario });
  return { ...DATA_FILES, tuning, species: [species], scenarios };
}

describe('toy scenarios', () => {
  it('load with no species and the M0 tuning values', () => {
    const rt = loadDefaultRuntime('trail-toy');
    expect(rt.scenario.colonyModel).toBe('toy');
    expect(rt.species).toEqual([]);
    expect(rt.scenario.speciesIndex).toBe(-1);
    expect(rt.scenario.piles).toEqual([]);
    expect(rt.scenario.def.id).toBe('trail-toy');
    expect(rt.tuning.ant.speedUnits).toBe(1229);
    expect(rt.tuning.ant.searchMaxTicks).toBe(9000);
    expect(rt.tuning.fields.foodTrail.halfLifeTicks).toBe(2400);
    expect(rt.tuning.fields.home.halfLifeTicks).toBe(12_000);
    expect(rt.tuning.ant.entranceRadiusPu).toBe(768);
  });
  it('every shipped scenario loads', () => {
    for (const s of ALL_SCENARIOS) expect(() => loadDefaultRuntime(s.id)).not.toThrow();
    expect(() => loadDefaultRuntime('nope')).toThrow(/nope/);
  });
});

describe('living scenario m1-colony: worked examples of N§9', () => {
  const rt = living();
  const sp = rt.species[0]!;
  it('is living and uses the one species', () => {
    expect(rt.scenario.colonyModel).toBe('living');
    expect(sp.id).toBe('lasius_niger');
    expect(rt.scenario.speciesIndex).toBe(0);
  });
  it('daily rates: rest 28 ug/day = 996, queen 130 = 4,622 (Q8 ng per tick, not time-scaled)', () => {
    expect(sp.worker.restNgPerTickQ8).toBe(996);
    expect(sp.queen.restNgPerTickQ8).toBe(4622);
  });
  it('cost over one physiology period, Q12 ng, ratios 1/3/5/8 (ADR-008 a.2)', () => {
    expect(Array.from(sp.activityFactorQ4)).toEqual([16, 48, 80, 128]);
    expect(sp.workerCostQ12[Activity.REST]).toBe(996 * 16 * 10);
    expect(sp.workerCostQ12[Activity.WALK]).toBe(996 * 48 * 10);
    expect(sp.workerCostQ12[Activity.CARRY]).toBe(996 * 80 * 10);
    expect(sp.workerCostQ12[Activity.FIGHT]).toBe(996 * 128 * 10);
    // 38.9 ng per rest visit
    expect(sp.workerCostQ12[Activity.REST]! / 4096).toBeCloseTo(38.9, 1);
    expect(sp.queenRestCostQ12).toBe(4622 * 16 * 10);
  });
  it('stocks: crop 150 ug and reserve 15 ug in ng, no scaling', () => {
    expect(sp.worker.cropCapNg).toBe(150_000);
    expect(sp.worker.reserveCapNg).toBe(15_000);
  });
  it('loads at the balance-pass defaults: sugar k = 2 (300 ug), prey k = 3 (450 ug), others k = 1', () => {
    expect(sp.worker.loadNg[SUGAR]).toBe(300_000);
    expect(sp.worker.loadNg[PREY]).toBe(450_000);
    expect(sp.worker.loadNg[foodIndex('honeydew')]).toBe(150_000);
    expect(sp.worker.loadNg.length).toBe(FOOD_IDS.length);
  });
  it('life-history ticks: egg 6,628, larva 9,942, pupa 9,942, lifespan 239,711', () => {
    expect(sp.brood.eggTicks).toBe(6628);
    expect(sp.brood.larvaTicks).toBe(9942);
    expect(sp.brood.pupaTicks).toBe(9942);
    expect(sp.worker.lifespanPotentialTicks).toBe(239_711);
    expect(sp.queen.lifespanTicks).toBe(4_032_000);
  });
  it('age bands: callow 2,762, nurse end 16,570, forage start 33,140; stall limit 1,657', () => {
    expect(sp.worker.callowTicks).toBe(2762);
    expect(sp.worker.nurseBiasEndTicks).toBe(16_570);
    expect(sp.worker.forageBiasStartTicks).toBe(33_140);
    expect(sp.brood.larvaStallLimitTicks).toBe(1657);
  });
  it('life-history totals: 118.1 ug of prey per worker, 59.1 ug larval sugar, 3.07 ug per egg', () => {
    expect(sp.brood.proteinPerWorkerNg).toBe(118_137);
    expect(sp.brood.larvaSugarPerWorkerNg).toBe(59_068);
    expect(sp.queen.proteinPerEggNg).toBe(3068);
  });
  it('life-history rates: eggs and hazard as Q32 per tick (N9.3)', () => {
    expect(sp.queen.eggBasePerTickQ32 / 4294967296).toBeCloseTo(0.001811, 6);
    expect(sp.queen.eggsPerWorkerPerTickQ32 / 4294967296).toBeCloseTo(7.242e-5, 8);
    expect(sp.queen.eggMaxPerTickQ32 / 4294967296).toBeCloseTo(0.1811, 4);
    expect(sp.worker.outsideHazardQ32 / 4294967296).toBeCloseTo(9.053e-6, 9); // 0.005 per real day (M1.9)
    expect(sp.worker.insideHazardQ32).toBe(0);
  });
  it('speed 3 cm/s = 1,229 units; size 4 mm = 80 x 0.05 mm; brood jitter 0.1 = 26 (Q8)', () => {
    expect(sp.worker.speedUnits).toBe(1229);
    expect(sp.worker.size005Mm).toBe(80);
    expect(sp.queen.size005Mm).toBe(180);
    expect(sp.brood.stageJitterQ8).toBe(26);
    expect(sp.worker.lifespanJitterQ8).toBe(77);
  });
  it('cannibalism order is egg, young larva, old larva', () => {
    expect(Array.from(sp.brood.cannibalismOrder)).toEqual([
      CannibalStage.EGG,
      CannibalStage.LARVA_YOUNG,
      CannibalStage.LARVA_OLD,
    ]);
  });
  it('pheromone half-lives in ticks (behaviour)', () => {
    expect(sp.pheromoneHalfLifeTicks).toEqual({ foodTrail: 2400, home: 12_000, noEntry: 1800 });
  });
  it('design class values of tuning.colony', () => {
    const c = rt.tuning.colony;
    expect(c.deathCueDelayTicks).toBe(600);
    expect(c.policyRampTicks).toBe(7200);
    expect(c.queenLayingSatietyWindowTicks).toBe(3600);
    expect(c.corpseDecayTicks).toBe(14_400);
    expect(c.sourceFeedTicks).toBe(300);
    expect(c.larvaFeedBoutTicks).toBe(100);
    expect(c.trophallaxisBoutTicks).toBe(100);
    expect(c.undertakerPickupTicks).toBe(30);
    expect(c.larvaFeedPortionNg).toBe(15_000);
    expect(c.trophallaxisMinTransferNg).toBe(2000);
    expect(c.trophallaxisTransferQ8).toBe(128);
    expect(c.reserveRefillThresholdQ8).toBe(128);
    expect(c.slowBelowReserveQ8).toBe(51);
    expect(c.taskQuitQ16).toBe(459);
    expect(c.forageQuitQ16).toBe(6554);
    expect(c.orphanAfterTicks).toBe(3000);
    expect(c.famineClearPortions).toBe(20);
    expect(c.famineFeedMinProgressQ16).toBe(52_429); // 0.8 of the larval stage (D3.3, 0.7 left P2a at 0.20)
    expect(c.contactRadiusPu).toBe(154);
    expect(c.middenMinDistancePu).toBe(7680);
    // working decision of the forage-need lane: 2 game days (ADR a.4 default 1 let a brood-heavy start run dry)
    expect(c.storeBufferTicks).toBe(14_400);
    expect(c.queenCropCapNg).toBe(130_000);
    expect(Array.from(c.loadMultiplier)).toEqual([1, 1, 2, 3, 1, 1]); // M1.9 balance log
  });
  it('nest, zones, founders, piles', () => {
    const s = rt.scenario;
    expect(s.nest?.wPu).toBe(40 * 256);
    expect(s.nest?.zones.map((z) => z.kind)).toEqual([
      ZoneKind.ENTRY,
      ZoneKind.BROOD,
      ZoneKind.QUEEN,
      ZoneKind.STORE,
    ]);
    expect(s.nest?.middenOffsetYPu).toBe(-50 * 256);
    expect(s.founders).toMatchObject({ queens: 1, workers: 10, eggs: 10, larvae: 10, pupae: 5 });
    expect(s.founders?.workerAgeMinTicks).toBe(2762);
    expect(s.founders?.workerAgeMaxTicks).toBe(49_710);
    expect(s.piles).toHaveLength(6);
    const sugar = s.piles[0]!;
    expect(sugar).toMatchObject({
      food: SUGAR,
      nutrient: Nutrient.SUGAR,
      stockNg: 93_750_000,
      capNg: 93_750_000,
      renewNgPerTickQ8: 1_666_667,
    });
    expect(s.piles[3]).toMatchObject({
      food: PREY,
      nutrient: Nutrient.PREY,
      renewNgPerTickQ8: 800_000,
    });
    expect(s.events).toEqual([]);
  });
  it('events convert their trigger and payload', () => {
    const files = withFiles(({ scenario }) => {
      scenario.events = [
        { kind: 'cutNutrient', atGameDays: 2, nutrient: 'sugar' },
        { kind: 'removeQueen', whenWorkersAtLeastCount: 1000, colony: 0 },
        { kind: 'addPile', atGameDays: 0.5, pile: clone(scenario.piles![0]!) },
      ];
    });
    const ev = loadRuntime(files, 'm1-colony').scenario.events;
    expect(ev.map((e) => e.kind)).toEqual([
      EventKind.CUT_NUTRIENT,
      EventKind.REMOVE_QUEEN,
      EventKind.ADD_PILE,
    ]);
    expect(ev[0]).toMatchObject({ atTick: 14_400, nutrient: Nutrient.SUGAR });
    expect(ev[1]).toMatchObject({ atTick: -1, whenWorkersAtLeast: 1000 });
    expect(ev[2]?.atTick).toBe(3600);
    expect(ev[2]?.pile?.stockNg).toBe(93_750_000);
  });
});

describe('conversion classes follow the time basis, not the other way round', () => {
  it('a season of 14 days (Y = 56) doubles life-history ticks and keeps stocks and daily rates', () => {
    const a = loadRuntime(DATA_FILES, 'm1-colony').species[0]!;
    const b = loadRuntime(DATA_FILES, 'm1-colony', { daysPerSeason: 14 }).species[0]!;
    expect(b.brood.eggTicks).toBe(13_256);
    expect(b.brood.proteinPerWorkerNg).toBe(236_274);
    expect(b.queen.eggBasePerTickQ32).toBe(Math.round(a.queen.eggBasePerTickQ32 / 2));
    expect(b.worker.cropCapNg).toBe(a.worker.cropCapNg);
    expect(b.worker.restNgPerTickQ8).toBe(a.worker.restNgPerTickQ8);
    expect(b.worker.loadNg[SUGAR]).toBe(a.worker.loadNg[SUGAR]);
    expect(b.pheromoneHalfLifeTicks).toEqual(a.pheromoneHalfLifeTicks);
  });
});

describe('load multiplier k (ADR-005 6.3)', () => {
  it('k = 120 on sugar gives 18 mg per trip (N5.2, 150 ug base); other foods keep their own k', () => {
    const files = withFiles(({ tuning }) => {
      tuning.colony.loadMultiplier.sugarRatio = 120;
    });
    const sp = loadRuntime(files, 'm1-colony').species[0]!;
    expect(sp.worker.loadNg[SUGAR]).toBe(18_000_000);
    expect(sp.worker.loadNg[PREY]).toBe(450_000);
    expect(sp.worker.loadNg[foodIndex('honeydew')]).toBe(150_000);
  });
  it('a fractional k such as 2.5 rounds to whole ng', () => {
    const files = withFiles(({ tuning }) => {
      tuning.colony.loadMultiplier.preyRatio = 2.5;
    });
    expect(loadRuntime(files, 'm1-colony').species[0]!.worker.loadNg[PREY]).toBe(375_000);
  });
  it('k outside 1..120 fails naming the key', () => {
    for (const k of [0.5, 121]) {
      const files = withFiles(({ tuning }) => {
        tuning.colony.loadMultiplier.sugarRatio = k;
      });
      expect(() => loadRuntime(files, 'm1-colony')).toThrow(/loadMultiplier\.sugarRatio/);
    }
  });
});

describe('loader assertions (ADR-005 section 5) fail loudly and name the field', () => {
  it('a resting cost below 16 ng per physiology period', () => {
    const files = withFiles(({ species }) => {
      species.castes.worker.metabolismRestUgSugarPerRealDay = 1;
    });
    expect(() => loadRuntime(files, 'm1-colony')).toThrow(/metabolismRestUgSugarPerRealDay.*16 ng/);
  });
  it('a larval portion below 1,000 ng', () => {
    const files = withFiles(({ tuning }) => {
      tuning.colony.larvaFeedPortionUgPrey = 0.5;
    });
    expect(() => loadRuntime(files, 'm1-colony')).toThrow(/larvaFeedPortionUgPrey/);
  });
  it('a speed beyond Uint16 and an Int32 overflow', () => {
    const fast = withFiles(({ species }) => {
      species.castes.worker.speedCmS = 200;
    });
    expect(() => loadRuntime(fast, 'm1-colony')).toThrow(/speedCmS/);
    const big = withFiles(({ species }) => {
      species.castes.worker.cropCapacityUgSugar = 3_000_000;
    });
    expect(() => loadRuntime(big, 'm1-colony')).toThrow(/cropCapacityUgSugar/);
  });
  it('a tick count of 0', () => {
    const files = withFiles(({ tuning }) => {
      tuning.colony.deathCueDelaySec = 0.01;
    });
    expect(() => loadRuntime(files, 'm1-colony')).toThrow(/deathCueDelaySec/);
  });
  it('an orphan delay under one tick, a famine clear level of 0 portions', () => {
    const a = withFiles(({ tuning }) => {
      tuning.colony.orphanAfterSec = 0.01;
    });
    expect(() => loadRuntime(a, 'm1-colony')).toThrow(/orphanAfterSec/);
    const b = withFiles(({ tuning }) => {
      tuning.colony.famineClearPortionsCount = 0;
    });
    expect(() => loadRuntime(b, 'm1-colony')).toThrow(/famineClearPortionsCount/);
  });
  it('a laying rate of one or more per tick', () => {
    const files = withFiles(({ species }) => {
      species.castes.queen.eggMaxRatePerRealDay = 1000;
    });
    expect(() => loadRuntime(files, 'm1-colony')).toThrow(/eggMaxRatePerRealDay/);
  });
});

describe('dataHashFor (ADR-005 section 8)', () => {
  it('the legacy DATA_HASH of the M0 sim is the golden scenario hash', () => {
    expect(DATA_HASH).toBe(dataHashFor('trail-toy'));
  });
  it('Runtime carries the hash of its scenario', () => {
    expect(loadDefaultRuntime('two-sources').dataHash).toBe(dataHashFor('two-sources'));
  });
  it('differs between scenarios and between toy and living', () => {
    const hs = new Set(ALL_SCENARIOS.map((s) => dataHashFor(s.id)));
    expect(hs.size).toBe(ALL_SCENARIOS.length);
  });
  it('adding a scenario does not change any other hash', () => {
    const extra: ScenarioDef = { ...clone(ALL_SCENARIOS[0] as ScenarioDef), id: 'extra' };
    const files: DataFiles = { ...DATA_FILES, scenarios: [...DATA_FILES.scenarios, extra] };
    for (const s of ALL_SCENARIOS) expect(dataHashFor(s.id, files)).toBe(dataHashFor(s.id));
  });
  it('a toy hash ignores the colony block; a living hash does not', () => {
    const files = withFiles(({ tuning }) => {
      tuning.colony.thresholdBaseQ8 = 99;
    });
    expect(dataHashFor('trail-toy', files)).toBe(dataHashFor('trail-toy'));
    expect(dataHashFor('m1-colony', files)).not.toBe(dataHashFor('m1-colony'));
  });
  it('a species name or citation edit does not change the hash; a value edit does', () => {
    const named = withFiles(({ species }) => {
      species.commonName = 'Renamed';
      species.sources['/castes/worker/speedCmS'] = { keys: ['spec'], conf: 'gen', verify: false };
    });
    expect(dataHashFor('m1-colony', named)).toBe(dataHashFor('m1-colony'));
    const edited = withFiles(({ species }) => {
      species.castes.worker.speedCmS = 2.5;
    });
    expect(dataHashFor('m1-colony', edited)).not.toBe(dataHashFor('m1-colony'));
  });
});

// ---- loader coverage: every x-class field reaches the Runtime through the loader ----

interface ClassField {
  file: 'species' | 'tuning' | 'scenario';
  pointer: string;
  schema: JsonSchema;
}

function classFields(file: ClassField['file'], doc: JsonSchema, data: unknown): ClassField[] {
  const out: ClassField[] = [];
  const walk = (schema: JsonSchema, v: unknown, ptr: string): void => {
    const s =
      schema.$ref === undefined ? schema : (doc.$defs?.[schema.$ref.slice(8)] as JsonSchema);
    if (s['x-class'] !== undefined && typeof v === 'number')
      out.push({ file, pointer: ptr, schema: s });
    if (Array.isArray(v)) {
      if (v.length > 0 && s.items !== undefined) walk(s.items, v[0], `${ptr}/0`);
      return;
    }
    if (v === null || typeof v !== 'object') return;
    for (const k of Object.keys(s.properties ?? {}))
      if (k in (v as object))
        walk(
          (s.properties as Record<string, JsonSchema>)[k] as JsonSchema,
          (v as Record<string, unknown>)[k],
          `${ptr}/${k}`,
        );
  };
  walk(doc, data, '');
  return out;
}

function snapshot(rt: unknown): string {
  return JSON.stringify(rt, (k, v: unknown) => {
    if (k === 'def' || k === 'dataHash') return undefined;
    if (ArrayBuffer.isView(v)) return Array.from(v as unknown as ArrayLike<number>);
    return v;
  });
}

function setPointer(root: unknown, pointer: string, value: number): void {
  const parts = pointer.slice(1).split('/');
  let o = root as Record<string, unknown>;
  for (const p of parts.slice(0, -1)) o = o[p] as Record<string, unknown>;
  o[parts[parts.length - 1] as string] = value;
}

describe('loader coverage: each x-class field is read by the loader', () => {
  const base = withFiles(({ scenario }) => {
    scenario.events = [
      { kind: 'cutNutrient', atGameDays: 2, nutrient: 'sugar' },
      { kind: 'addPile', whenWorkersAtLeastCount: 10, pile: clone(scenario.piles![0]!) },
    ];
  });
  const files = (): DataFiles => ({
    ...base,
    tuning: clone(base.tuning),
    species: clone(base.species),
    scenarios: clone(base.scenarios),
  });
  const scenario = base.scenarios.find((s) => s.id === 'm1-colony') as ScenarioDef;
  const fields: ClassField[] = [
    ...classFields('species', SPECIES_SCHEMA, base.species[0]),
    ...classFields('tuning', TUNING_SCHEMA, base.tuning),
    ...classFields('scenario', SCENARIO_SCHEMA, scenario),
  ];
  const baseline = snapshot(loadRuntime(base, 'm1-colony'));

  it('finds the classified fields of the three files', () => {
    expect(fields.filter((f) => f.file === 'species').length).toBeGreaterThan(20);
    expect(fields.filter((f) => f.file === 'tuning').length).toBeGreaterThan(20);
    expect(fields.filter((f) => f.file === 'scenario').length).toBeGreaterThan(5);
    expect(Object.keys(SCHEMAS)).toHaveLength(7); // M2-D added materials
  });

  it.each(fields.map((f) => [`${f.file}${f.pointer} (${f.schema['x-class']})`, f] as const))(
    '%s',
    (_name, f) => {
      const fs = files();
      const root =
        f.file === 'species'
          ? fs.species[0]
          : f.file === 'tuning'
            ? fs.tuning
            : fs.scenarios.find((s) => s.id === 'm1-colony');
      const cur = f.pointer
        .slice(1)
        .split('/')
        .reduce((o: unknown, k) => (o as Record<string, unknown>)[k], root) as number;
      const min = f.schema.minimum ?? -Infinity;
      const max = f.schema.maximum ?? Infinity;
      const isInt = f.schema.type === 'integer';
      const candidates = [cur * 2, cur / 2, cur + 1, cur - 1, min, max].map((c) =>
        isInt ? Math.round(c) : c,
      );
      const next = candidates.find((c) => c !== cur && c >= min && c <= max && Number.isFinite(c));
      expect(next, 'a perturbation inside the schema range').toBeDefined();
      setPointer(root, f.pointer, next as number);
      let changed: boolean;
      try {
        changed = snapshot(loadRuntime(fs, 'm1-colony')) !== baseline;
      } catch {
        changed = true; // the loader read the value and its assertion refused it
      }
      expect(changed).toBe(true);
    },
  );
});
