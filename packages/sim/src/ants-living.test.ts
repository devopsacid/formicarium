import { describe, expect, it, vi } from 'vitest';
import { loadDefaultRuntime, type Runtime } from './runtime/index.ts';
import { createScenarioSim, type Colony } from './scenario.ts';
import { ForageState, TaskId, Carried } from './tasks.ts';

vi.setConfig({ testTimeout: 60_000 });
const base = loadDefaultRuntime('m1-colony');
const CM = 256;

function tiny(workers: number, pileCm: number, radiusCm: number): Runtime {
  const p = base.scenario.piles[0]!;
  return {
    ...base,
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
  c.tasks!.temporaryRuleEnabled = false;
  c.sim.step();
  return c;
}

describe('a forager works across the portal', () => {
  it('leaves the nest, takes one load, comes back and deposits it in the store zone', () => {
    const rt = tiny(1, 25, 12);
    const c = colonyOf(rt);
    const cols = c.sim.world.ants.cols;
    const loadNg = rt.species[0]!.worker.loadNg[rt.scenario.piles[0]!.food] as number;
    expect(loadNg).toBe(100_000);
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
    c.tasks!.temporaryRuleEnabled = true;
    c.sim.run(6000);
    expect(c.nests.storeSugar[0]).toBeGreaterThan(0);
  });
});

describe('foraging traffic of a living colony (temporary allocation rule)', () => {
  it('sustains trips over three game days and lays a trail on the surface', () => {
    const rt = {
      ...base,
      scenario: { ...base.scenario, founders: { ...base.scenario.founders!, workers: 40 } },
    };
    const c = createScenarioSim({ seed: 1, scenario: 'm1-colony', runtime: rt });
    c.tasks!.temporaryRuleEnabled = true;
    const loadNg = 100_000;
    const perDay: number[] = [];
    let prev = 0;
    let chunkSamples = 0;
    for (let d = 0; d < 3; d++) {
      for (let t = 0; t < 7200; t++) {
        c.sim.step();
        if (t % 600 === 599 && c.fields.chunkCount > 0) chunkSamples++;
      }
      const total = (c.nests.storeSugar[0] as number) + (c.nests.storePrey[0] as number);
      perDay.push((total - prev) / loadNg);
      prev = total;
    }
    for (const trips of perDay) expect(trips / 40).toBeGreaterThan(0.5);
    expect(chunkSamples).toBeGreaterThan(20);
  });
});
