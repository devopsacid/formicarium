import { describe, expect, it, vi } from 'vitest';
import { loadDefaultRuntime, type Runtime } from './runtime/index.ts';
import { createScenarioSim, type Colony } from './scenario.ts';
import { Lane } from './allocation.ts';
import { ForageState, TaskId, Carried } from './tasks.ts';

vi.setConfig({ testTimeout: 60_000 });
const base = loadDefaultRuntime('m1-colony');
const CM = 256;

function tiny(workers: number, pileCm: number, radiusCm: number): Runtime {
  const p = base.scenario.piles[0]!;
  return {
    ...base,
    // the mechanics under test need a long search (the shipped limit is shorter)
    tuning: { ...base.tuning, colony: { ...base.tuning.colony, forageSearchMaxTicks: 9000 } },
    scenario: {
      ...base.scenario,
      founders: {
        ...base.scenario.founders!,
        queens: 0,
        workers,
        eggs: 0,
        larvae: 0,
        pupae: 0,
      },
      piles: [
        {
          ...p,
          xPu: 300 * CM + pileCm * CM,
          yPu: 300 * CM,
          radiusPu: radiusCm * CM,
          renewNgPerTickQ8: 0,
        },
      ],
    },
  };
}
function colonyOf(rt: Runtime, seed = 1): Colony {
  const c = createScenarioSim({ seed, scenario: 'm1-colony', runtime: rt });
  c.tasks!.allocationEnabled = false;
  c.sim.step();
  return c;
}

describe('a forager works across the portal', () => {
  it('leaves the nest, takes one load, comes back and deposits it in the store zone', () => {
    const rt = tiny(1, 25, 12);
    const c = colonyOf(rt);
    const cols = c.sim.world.ants.cols;
    const loadNg = rt.species[0]!.worker.loadNg[rt.scenario.piles[0]!.food] as number;
    expect(loadNg).toBe(300_000); // sugar k = 2 (M1.9), base load 150 ug
    const stock0 = c.tables.pileStock[0] as number;
    c.tasks!.setTask(0, TaskId.FORAGE, ForageState.LEAVE);
    let sawFeed = false;
    const cropCap = rt.species[0]!.worker.cropCapNg;
    expect(cols.layer[0]).toBe(2);

    const seen = { surface: false, carrying: false, unload: false };
    let stockAtPickup = -1;
    let tickDone = -1;
    for (let t = 0; t < 12_000 && tickDone < 0; t++) {
      c.sim.step();
      if (cols.layer[0] === 0) seen.surface = true;
      if (cols.carriedType[0] === Carried.SUGAR_LOAD && !seen.carrying) {
        seen.carrying = true;
        stockAtPickup = c.tables.pileStock[0] as number;
        expect(cols.carriedAmount[0]).toBe(loadNg);
        expect(cols.layer[0]).toBe(0);
      }
      if (cols.taskState[0] === ForageState.FEED_AT_SOURCE) sawFeed = true;
      if (cols.taskState[0] === ForageState.UNLOAD && cols.task[0] === TaskId.FORAGE) {
        seen.unload = true;
        expect(cols.layer[0]).toBe(2);
      }
      if (cols.task[0] === TaskId.IDLE && seen.carrying) tickDone = t;
    }
    expect(seen).toEqual({ surface: true, carrying: true, unload: true });
    expect(tickDone).toBeGreaterThan(0);
    // one load, plus what the forager drank at the source to fill its crop
    const drunk = stock0 - stockAtPickup - loadNg;
    expect(drunk).toBeGreaterThan(0);
    expect(drunk).toBeLessThanOrEqual(cropCap);
    expect(c.tables.pileStock[0]).toBe(stockAtPickup);
    expect(sawFeed).toBe(true);
    expect(c.nests.storeSugar[0]).toBe(loadNg);
    expect(c.nests.storePrey[0]).toBe(0);
    expect(cols.carriedType[0]).toBe(Carried.NONE);
    expect(cols.carriedAmount[0]).toBe(0);
    expect(cols.layer[0]).toBe(2);
    const z = c.nests.zoneAt(0, cols.posX[0] as number, cols.posY[0] as number);
    expect(z).toBe(3); // ended where it unloaded: the store zone
  });

  it('idle workers stay in the nest', () => {
    const c = colonyOf(tiny(5, 25, 12));
    const cols = c.sim.world.ants.cols;
    const before = [...cols.posX.subarray(0, 5)];
    c.sim.run(1000);
    for (let i = 0; i < 5; i++) {
      expect(cols.layer[i]).toBe(2);
      expect(cols.task[i]).toBe(TaskId.IDLE);
      expect(cols.posX[i]).toBe(before[i]);
    }
  });

  it('the temporary rule sends some resting workers out, and they come back', () => {
    const c = createScenarioSim({ seed: 3, scenario: 'm1-colony', runtime: tiny(8, 25, 12) });
    c.sim.run(6000);
    expect(c.nests.storeSugar[0]).toBeGreaterThan(0);
  });
});

describe('foraging traffic of a living colony (response-threshold allocation)', () => {
  it('sends foragers to a store in need, keeps trips going, and lays a trail on the surface', () => {
    const rt = {
      ...base,
      scenario: { ...base.scenario, founders: { ...base.scenario.founders!, workers: 40 } },
    };
    const c = createScenarioSim({ seed: 1, scenario: 'm1-colony', runtime: rt });
    const cols = c.sim.world.ants.cols;
    const perDay: number[] = [];
    let trips = 0;
    const after = c.tasks!.afterTrip;
    c.tasks!.afterTrip = (i, ctx) => {
      if (cols.taskState[i] === ForageState.UNLOAD) trips++; // a loaded trip ends here
      after(i, ctx);
    };
    let chunkSamples = 0;
    for (let d = 0; d < 3; d++) {
      trips = 0;
      for (let t = 0; t < 7200; t++) {
        c.sim.step();
        if (t % 600 === 599 && c.fields.chunkCount > 0) chunkSamples++;
      }
      perDay.push(trips);
    }
    // the allocation sends out what the colony needs, not a fixed share of the workers
    // (an empty store sends many out on day 1, the trips then fall to what the store needs)
    expect(perDay[0]).toBeGreaterThan(10);
    for (const n of perDay) expect(n).toBeGreaterThan(0);
    expect(chunkSamples).toBeGreaterThan(20);
  });
});

describe('a forager drinks from the store on its way out', () => {
  it('crosses to the surface with the fuel level, (cap x 77) >> 8, and takes only that from the store (D3.4)', () => {
    const rt = tiny(1, 25, 12);
    const c = colonyOf(rt);
    const cols = c.sim.world.ants.cols;
    const cap = rt.species[0]!.worker.cropCapNg;
    c.nests.storeSugar[0] = 10 * cap;
    cols.crop[0] = 0;
    cols.reserve[0] = rt.species[0]!.worker.reserveCapNg; // no self-feeding at the store
    c.tasks!.setTask(0, TaskId.FORAGE, ForageState.LEAVE);
    let t = 0;
    while (cols.layer[0] !== 0 && t++ < 5000) c.sim.step();
    expect(cols.layer[0]).toBe(0);
    const fuel = (cap * 77) >> 8;
    expect(rt.tuning.colony.forageFuelFillQ8).toBe(77);
    expect(cols.crop[0]).toBe(fuel);
    expect(c.nests.storeSugar[0]).toBe(10 * cap - fuel);
  });
  it('keeps a crop above the fuel level and withdraws nothing (D3.4)', () => {
    const rt = tiny(1, 25, 12);
    const c = colonyOf(rt);
    const cols = c.sim.world.ants.cols;
    const cap = rt.species[0]!.worker.cropCapNg;
    c.nests.storeSugar[0] = 10 * cap;
    cols.crop[0] = cap - 1000;
    cols.reserve[0] = rt.species[0]!.worker.reserveCapNg;
    c.tasks!.setTask(0, TaskId.FORAGE, ForageState.LEAVE);
    let t = 0;
    while (cols.layer[0] !== 0 && t++ < 5000) c.sim.step();
    expect(cols.layer[0]).toBe(0);
    expect(cols.crop[0]).toBeLessThanOrEqual(cap - 1000);
    expect(c.nests.storeSugar[0]).toBe(10 * cap);
  });
  it('a sugar pile still fills the crop (D3.4)', () => {
    const rt = tiny(1, 25, 12);
    const c = colonyOf(rt);
    const cols = c.sim.world.ants.cols;
    const cap = rt.species[0]!.worker.cropCapNg;
    c.nests.storeSugar[0] = 10 * cap;
    cols.reserve[0] = rt.species[0]!.worker.reserveCapNg;
    c.tasks!.setTask(0, TaskId.FORAGE, ForageState.LEAVE);
    let max = 0;
    for (let t = 0; t < 12_000 && !(cols.task[0] === TaskId.IDLE && t > 100); t++) {
      c.sim.step();
      if ((cols.crop[0] as number) > max) max = cols.crop[0] as number;
    }
    expect(max).toBeGreaterThan(cap - cap / 10);
  });
  it('leaves with what the store has when it holds less than the room', () => {
    const rt = tiny(1, 25, 12);
    const c = colonyOf(rt);
    const cols = c.sim.world.ants.cols;
    c.nests.storeSugar[0] = 0;
    cols.crop[0] = 0;
    cols.reserve[0] = rt.species[0]!.worker.reserveCapNg;
    c.tasks!.setTask(0, TaskId.FORAGE, ForageState.LEAVE);
    let t = 0;
    while (cols.layer[0] !== 0 && t++ < 5000) c.sim.step();
    expect(cols.crop[0]).toBe(0);
  });
});

describe('a forager drinks from the store when it comes back', () => {
  it('re-enters the nest with the fuel level when it ran dry outside (D3.4)', () => {
    const rt = tiny(1, 25, 12);
    const c = colonyOf(rt);
    const cols = c.sim.world.ants.cols;
    const cap = rt.species[0]!.worker.cropCapNg;
    c.nests.storeSugar[0] = 10 * cap;
    cols.reserve[0] = rt.species[0]!.worker.reserveCapNg;
    c.tasks!.setTask(0, TaskId.FORAGE, ForageState.LEAVE);
    let t = 0;
    while (cols.layer[0] !== 0 && t++ < 5000) c.sim.step();
    expect(cols.layer[0]).toBe(0);
    cols.crop[0] = 0; // ran dry outside
    cols.taskState[0] = ForageState.RETURN_EMPTY;
    const before = c.nests.storeSugar[0] as number;
    t = 0;
    while (cols.layer[0] === 0 && t++ < 8000) c.sim.step();
    expect(cols.layer[0]).not.toBe(0);
    expect(cols.crop[0]).toBe((cap * 77) >> 8);
    expect(c.nests.storeSugar[0]).toBe(before - ((cap * 77) >> 8));
  });
});

describe('scouts: a share of the foragers ignore an existing trail for a while', () => {
  /** Foragers seen searching with the scout mark (taskTarget 1), over 3 game-day quarters. */
  function scoutSamples(scoutQ16: number, ignoreTicks: number): { scouts: number; trail: boolean } {
    const rt = tiny(10, 25, 12);
    const colony = { ...rt.tuning.colony, scoutQ16, scoutIgnoreTicks: ignoreTicks };
    const c = createScenarioSim({
      seed: 3,
      scenario: 'm1-colony',
      runtime: { ...rt, tuning: { ...rt.tuning, colony } },
    });
    const cols = c.sim.world.ants.cols;
    // the colony wants food all the time, so that foragers keep leaving once a trail exists
    c.allocation!.freezeStimuli = true;
    c.allocation!.setStimulus(0, Lane.FORAGE, 255);
    let scouts = 0;
    let trail = false;
    for (let t = 0; t < 14_000; t++) {
      c.sim.step();
      if (t % 100 === 0 && c.fields.chunkCount > 0) trail = true;
      if (t % 20 !== 0) continue;
      for (let i = 0; i < c.sim.world.ants.hwm; i++)
        if (
          cols.task[i] === TaskId.FORAGE &&
          cols.taskState[i] === ForageState.SEARCH &&
          cols.taskTarget[i] === 1
        )
          scouts++;
    }
    return { scouts, trail };
  }

  it('with scoutExitProb 0 nobody scouts; with 1 every exit that meets a trail does', () => {
    const none = scoutSamples(0, 3000);
    const all = scoutSamples(65_535, 3000);
    expect(none.scouts).toBe(0);
    expect(all.trail).toBe(true);
    expect(all.scouts).toBeGreaterThan(0);
  });
});

describe('a forager takes a pile by the colony need of its nutrient (trail weight)', () => {
  function run(weightSugarQ8: number): { stock: number; target: number; searching: boolean } {
    const rt = tiny(1, 25, 12);
    const c = colonyOf(rt);
    const cols = c.sim.world.ants.cols;
    c.tasks!.pickupNeedQ8![0] = weightSugarQ8; // colony 0, sugar
    const stock0 = c.tables.pileStock[0] as number;
    c.tasks!.setTask(0, TaskId.FORAGE, ForageState.LEAVE);
    let target = 0;
    for (let t = 0; t < 14_000; t++) {
      c.sim.step();
      if (cols.taskTarget[0] === 2) target = 2;
    }
    return {
      stock: stock0 - (c.tables.pileStock[0] as number),
      target,
      searching: cols.task[0] === TaskId.FORAGE,
    };
  }
  it('takes (almost) nothing from a sugar pile the colony does not need, and keeps going', () => {
    const none = run(0);
    expect(none.stock).toBeLessThan(run(255).stock / 3);
    expect(none.target).toBe(2); // refused sugar mark
  });
  it('takes the load when the weight is full', () => {
    expect(run(255).stock).toBeGreaterThan(0);
  });
});

describe('a forager gives up its search after forageSearchMaxS', () => {
  function emptyReturnTick(searchMaxTicks: number | null): number {
    // no pile in reach: the forager can only search
    const rt = tiny(1, 250, 1);
    const colonyT =
      searchMaxTicks === null
        ? { ...rt.tuning.colony, forageSearchMaxTicks: base.tuning.colony.forageSearchMaxTicks }
        : { ...rt.tuning.colony, forageSearchMaxTicks: searchMaxTicks };
    const c = createScenarioSim({
      seed: 1,
      scenario: 'm1-colony',
      runtime: { ...rt, tuning: { ...rt.tuning, colony: colonyT } },
    });
    c.tasks!.allocationEnabled = false;
    const cols = c.sim.world.ants.cols;
    c.nests.storeSugar[0] = 1e9;
    c.tasks!.setTask(0, TaskId.FORAGE, ForageState.LEAVE);
    for (let t = 0; t < 6000; t++) {
      c.sim.step();
      if (cols.task[0] === TaskId.FORAGE && cols.taskState[0] === ForageState.RETURN_EMPTY)
        return t;
    }
    return -1;
  }
  it('turns for home once the search timer passes the colony limit, not the toy one', () => {
    const t = emptyReturnTick(600);
    expect(t).toBeGreaterThan(550);
    expect(t).toBeLessThan(900);
    // the shipped limit (tuning.colony.forageSearchMaxS) is shorter than the toy's 900 s
    expect(emptyReturnTick(null)).toBeGreaterThan(0);
  });
});
