import { describe, expect, it } from 'vitest';
import {
  BIBLIOGRAPHY,
  FOODS,
  SPECIES,
  SPECIES_SCHEMA,
  TUNING,
  getScenario,
  resolvePointer,
  ruleActivityFactorsOrdered,
  ruleActivityTemps,
  ruleAntCountWithinCapacity,
  ruleAntSpeedFitsUint16,
  ruleCannibalismOrder,
  ruleColonyModelBlocks,
  ruleEggRates,
  ruleEmergenceNearPile,
  ruleEvents,
  ruleFieldTypeIdsDistinct,
  ruleFoodComposition,
  ruleFounders,
  ruleLoadFitsCrop,
  ruleMiddenDistance,
  ruleNestSizing,
  ruleNestZones,
  rulePileCount,
  rulePilesCoherent,
  rulePlacementsInsideWorld,
  ruleScenarioReferences,
  ruleSources,
  ruleTrophallaxisBands,
  ruleWorkerAgeBands,
  sourcedPointers,
  type FoodsDef,
  type ScenarioDef,
  type SpeciesDef,
  type Tuning,
} from './index.ts';

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const living = (): ScenarioDef => clone(getScenario('m1-colony'));
const species = (): SpeciesDef => clone(SPECIES[0] as SpeciesDef);
const tuning = (): Tuning => clone(TUNING);

describe('tuning rules', () => {
  it('pass for the shipped data', () => {
    ruleFieldTypeIdsDistinct(tuning());
    ruleAntSpeedFitsUint16(tuning());
    ruleTrophallaxisBands(tuning());
  });
  it('typeIds must be distinct', () => {
    const t = tuning();
    t.fields.types.home.typeId = t.fields.types.foodTrail.typeId;
    expect(() => ruleFieldTypeIdsDistinct(t)).toThrow(/distinct/);
  });
  it('the toy speed must fit Uint16 speed units', () => {
    const t = tuning();
    t.ant.speedCmS = 16;
    ruleAntSpeedFitsUint16(t);
    t.ant.speedCmS = 160.1; // beyond the schema range, as a guard if the range is ever widened
    expect(() => ruleAntSpeedFitsUint16(t)).toThrow(/Uint16/);
  });
  it('solicit band lies below the offer band, slow below refill', () => {
    const t = tuning();
    t.colony.trophallaxisSolicitBelowFillFraction = 0.7;
    expect(() => ruleTrophallaxisBands(t)).toThrow(/Solicit/);
    const u = tuning();
    u.colony.slowBelowReserveFraction = 0.6;
    expect(() => ruleTrophallaxisBands(u)).toThrow(/slowBelow/);
  });
});

describe('scenario rules', () => {
  it('antCount must fit capacityAnts', () => {
    const s = living();
    s.antCount = s.capacityAnts + 1;
    expect(() => ruleAntCountWithinCapacity(s)).toThrow(/antCount/);
  });
  it('entrances and piles lie inside the world, entrance colony exists', () => {
    const s = living();
    s.piles![2]!.xCm = s.worldWidthCm + 1;
    expect(() => rulePlacementsInsideWorld(s)).toThrow(/piles\[2\]/);
    const t = living();
    t.entrances[0]!.colony = 3;
    expect(() => rulePlacementsInsideWorld(t)).toThrow(/entrances\[0\]\.colony/);
    const u = clone(getScenario('trail-toy'));
    u.foodPiles[0]!.xCm = 5000;
    expect(() => rulePlacementsInsideWorld(u)).toThrow(/foodPiles\[0\]/);
  });
  it('at most 64 piles in total', () => {
    const s = living();
    s.piles = Array.from({ length: 65 }, () => clone(s.piles![0]!));
    expect(() => rulePileCount(s)).toThrow(/64/);
  });
  it('emergence.nearPile indexes a food pile', () => {
    const s = clone(getScenario('two-sources'));
    s.emergence!.nearPile = 2;
    expect(() => ruleEmergenceNearPile(s)).toThrow(/nearPile/);
  });
  describe('colony model blocks', () => {
    it('accept the shipped toy and living scenarios', () => {
      ruleColonyModelBlocks(clone(getScenario('trail-toy')));
      ruleColonyModelBlocks(living());
    });
    it('a toy scenario cannot carry living blocks', () => {
      const s = clone(getScenario('trail-toy'));
      s.nest = living().nest!;
      expect(() => ruleColonyModelBlocks(s)).toThrow(/nest.*living/);
    });
    it('a living scenario needs species, nest, founders and piles, and no toy piles', () => {
      for (const k of ['species', 'nest', 'founders', 'piles'] as const) {
        const s = living();
        delete s[k];
        expect(() => ruleColonyModelBlocks(s)).toThrow(new RegExp(k));
      }
      const s = living();
      s.foodPiles = clone(getScenario('trail-toy')).foodPiles.slice(0, 1);
      expect(() => ruleColonyModelBlocks(s)).toThrow(/foodPiles/);
    });
    it('antCount equals the founder workers; one colony', () => {
      const s = living();
      s.antCount = 11;
      expect(() => ruleColonyModelBlocks(s)).toThrow(/founders.workerCount/);
    });
  });
  describe('nest', () => {
    it('zones lie inside the chamber and do not overlap; the four main zones exist', () => {
      ruleNestZones(living());
      const out = living();
      out.nest!.zones![0]!.widthCm = 100;
      expect(() => ruleNestZones(out)).toThrow(/outside the chamber/);
      const over = living();
      over.nest!.zones![1] = { ...over.nest!.zones![0]! };
      expect(() => ruleNestZones(over)).toThrow(/overlaps/);
      const missing = living();
      missing.nest!.zones = missing.nest!.zones!.filter((z) => z.kind !== 'store');
      expect(() => ruleNestZones(missing)).toThrow(/store zone/);
      const portal = living();
      portal.nest!.portalXCm = 99;
      expect(() => ruleNestZones(portal)).toThrow(/portalXCm/);
    });
    it('chamber area covers capacity x nestAreaPerEntityCm2', () => {
      ruleNestSizing(living(), tuning());
      const s = living();
      s.nest!.chamberWidthCm = 5;
      s.nest!.chamberHeightCm = 5;
      expect(() => ruleNestSizing(s, tuning())).toThrow(/area/);
    });
    it('the midden lies at least middenMinDistanceFromEntranceCm from the entrance', () => {
      ruleMiddenDistance(living(), tuning());
      const s = living();
      s.nest!.middenOffsetXCm = 3;
      s.nest!.middenOffsetYCm = 4;
      expect(() => ruleMiddenDistance(s, tuning())).toThrow(/midden/);
    });
  });
  it('founders: age range ordered, entities fit the capacity', () => {
    ruleFounders(living());
    const s = living();
    s.founders!.workerAgeMinRealDays = 100;
    expect(() => ruleFounders(s)).toThrow(/workerAgeMin/);
    const t = living();
    t.founders!.eggCount = 100000;
    expect(() => ruleFounders(t)).toThrow(/capacityAnts/);
  });
  it('piles: stock within the cap, a renewing pile has a cap', () => {
    rulePilesCoherent(living());
    const s = living();
    s.piles![0]!.stockUg = s.piles![0]!.capUg! + 1;
    expect(() => rulePilesCoherent(s)).toThrow(/stockUg/);
    const t = living();
    delete t.piles![0]!.capUg;
    expect(() => rulePilesCoherent(t)).toThrow(/capUg/);
  });
  describe('events', () => {
    const ev = (e: Record<string, unknown>): ScenarioDef => {
      const s = living();
      s.events = [e as unknown as NonNullable<ScenarioDef['events']>[number]];
      return s;
    };
    it('accept a well-formed event of each kind', () => {
      ruleEvents(ev({ kind: 'cutNutrient', whenWorkersAtLeastCount: 1000, nutrient: 'sugar' }));
      ruleEvents(ev({ kind: 'removeQueen', atGameDays: 3, colony: 0 }));
      ruleEvents(ev({ kind: 'addPile', atGameDays: 1, pile: clone(living().piles![0]!) }));
    });
    it('need exactly one trigger and the fields of their kind', () => {
      expect(() => ruleEvents(ev({ kind: 'removeQueen', colony: 0 }))).toThrow(/one trigger/);
      expect(() =>
        ruleEvents(
          ev({ kind: 'removeQueen', colony: 0, atGameDays: 1, whenWorkersAtLeastCount: 5 }),
        ),
      ).toThrow(/one trigger/);
      expect(() => ruleEvents(ev({ kind: 'cutNutrient', atGameDays: 1 }))).toThrow(/nutrient/);
      expect(() =>
        ruleEvents(ev({ kind: 'cutNutrient', atGameDays: 1, nutrient: 'prey', colony: 0 })),
      ).toThrow(/colony.*not used/);
      expect(() => ruleEvents(ev({ kind: 'removeQueen', atGameDays: 1, colony: 4 }))).toThrow(
        /not a colony/,
      );
    });
  });
  it('the species a scenario names must exist', () => {
    const s = living();
    ruleScenarioReferences(s, { species: SPECIES });
    s.species = 'formica_rufa';
    expect(() => ruleScenarioReferences(s, { species: SPECIES })).toThrow(/formica_rufa/);
  });
});

describe('species rules', () => {
  it('activity temperatures are ordered', () => {
    ruleActivityTemps(species());
    const s = species();
    s.activity.minTempC = 30;
    expect(() => ruleActivityTemps(s)).toThrow(/minTempC/);
  });
  it('activity ratios increase from rest to fight', () => {
    ruleActivityFactorsOrdered(species());
    const s = species();
    s.activityFactor.carryRatio = 2;
    expect(() => ruleActivityFactorsOrdered(s)).toThrow(/activityFactor/);
  });
  it('age bands: callow < nurse end < forage start < lifespan', () => {
    ruleWorkerAgeBands(species());
    const s = species();
    s.castes.worker.nurseBiasEndRealDays = 70;
    expect(() => ruleWorkerAgeBands(s)).toThrow(/nurseBiasEndRealDays/);
    const t = species();
    t.castes.worker.callowRealDays = 30;
    expect(() => ruleWorkerAgeBands(t)).toThrow(/callow/);
  });
  it('the real load fits the crop; the reserve is not larger than the crop', () => {
    ruleLoadFitsCrop(species());
    const s = species();
    s.castes.worker.sugarLoadUgSugar = 250;
    expect(() => ruleLoadFitsCrop(s)).toThrow(/sugarLoad/);
  });
  it('the egg base rate does not exceed the maximum', () => {
    ruleEggRates(species());
    const s = species();
    s.castes.queen.eggBaseRatePerRealDay = 200;
    expect(() => ruleEggRates(s)).toThrow(/eggBase/);
  });
  it('the cannibalism order has no repeats', () => {
    ruleCannibalismOrder(species());
    const s = species();
    s.brood.cannibalismOrder = ['egg', 'egg'];
    expect(() => ruleCannibalismOrder(s)).toThrow(/repeat/);
  });
});

describe('food rules', () => {
  const foods = (): FoodsDef => clone(FOODS);
  it('prey needs a protein fraction; sugar foods used in M1 need a sugar fraction', () => {
    ruleFoodComposition(foods());
    const a = foods();
    delete a.foods.prey.preyProteinFraction;
    expect(() => ruleFoodComposition(a)).toThrow(/prey/);
    const b = foods();
    delete b.foods.honeydew.sugarFraction;
    expect(() => ruleFoodComposition(b)).toThrow(/honeydew/);
    const c = foods();
    c.foods.sugar.preyProteinFraction = 0.5;
    expect(() => ruleFoodComposition(c)).toThrow(/sugar food has no preyProteinFraction/);
  });
});

describe('source coverage', () => {
  it('resolves JSON Pointers', () => {
    const v = { a: { b: [1, 2], c: 0 } };
    expect(resolvePointer(v, '/a/c')).toBe(0);
    expect(resolvePointer(v, '/a/b')).toEqual([1, 2]);
    expect(resolvePointer(v, '/a/x')).toBeUndefined();
    expect(resolvePointer(v, 'a')).toBeUndefined();
  });
  it('the species has a source for every x-sourced number', () => {
    expect(sourcedPointers(SPECIES_SCHEMA, species()).length).toBeGreaterThan(40);
    ruleSources(SPECIES_SCHEMA, species(), BIBLIOGRAPHY, 'species');
  });
  it('rejects a missing source, an unresolved pointer and an unknown key', () => {
    const a = species();
    delete a.sources['/castes/worker/speedCmS'];
    expect(() => ruleSources(SPECIES_SCHEMA, a, BIBLIOGRAPHY, 'species')).toThrow(
      /no source for \/castes\/worker\/speedCmS/,
    );
    const b = species();
    b.sources['/castes/worker/nope'] = { keys: ['spec'], conf: 'des', verify: false };
    expect(() => ruleSources(SPECIES_SCHEMA, b, BIBLIOGRAPHY, 'species')).toThrow(
      /does not resolve/,
    );
    const c = species();
    c.sources['/castes/worker/speedCmS'] = { keys: ['nobody1999'], conf: 'des', verify: true };
    expect(() => ruleSources(SPECIES_SCHEMA, c, BIBLIOGRAPHY, 'species')).toThrow(/nobody1999/);
  });
});
