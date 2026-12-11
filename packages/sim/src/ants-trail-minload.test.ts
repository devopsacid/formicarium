import { describe, expect, it, vi } from 'vitest';
import { PheromoneType } from '@formicarium/protocol';
import { loadDefaultRuntime, type Runtime } from './runtime/index.ts';
import { createScenarioSim } from './scenario.ts';
import { Carried, ForageState, TARGET_TABLE, TaskId } from './tasks.ts';

vi.setConfig({ testTimeout: 60_000 });
const base = loadDefaultRuntime('m1-colony');
const CM = 256;

function withMinLoad(q8: number): Runtime {
  const p = base.scenario.piles[0]!;
  return {
    ...base,
    tuning: {
      ...base.tuning,
      nest: {
        ...base.tuning.nest,
        climate: { ...base.tuning.nest.climate, forageTrailMinLoadQ8: q8 },
      },
    },
    scenario: {
      ...base.scenario,
      founders: { ...base.scenario.founders!, queens: 0, workers: 1, eggs: 0, larvae: 0, pupae: 0 },
      piles: [{ ...p, xPu: 320 * CM, yPu: 300 * CM, radiusPu: 12 * CM, renewNgPerTickQ8: 0 }],
    },
  };
}

/** Food-trail chunks after a forager that carries `carried` ng walks home on the surface. */
function trailChunks(q8: number, carriedOfFull: number): number {
  const rt = withMinLoad(q8);
  const c = createScenarioSim({ seed: 1, scenario: 'm1-colony', runtime: rt });
  c.tasks!.allocationEnabled = false;
  c.sim.step();
  const cols = c.sim.world.ants.cols;
  const full = rt.species[0]!.worker.loadNg[rt.scenario.piles[0]!.food] as number;
  c.tasks!.setTask(0, TaskId.FORAGE, ForageState.RETURN_LOAD);
  cols.layer[0] = 0;
  cols.posX[0] = 320 * CM;
  cols.posY[0] = 300 * CM;
  cols.homeX[0] = -20 * CM;
  cols.homeY[0] = 0;
  cols.carriedType[0] = Carried.SUGAR_LOAD;
  cols.carriedAmount[0] = Math.round(full * carriedOfFull);
  cols.taskTarget[0] = TARGET_TABLE + 0;
  for (let t = 0; t < 40; t++) c.sim.step();
  return c.fields.fieldChunkCount(c.fields.fieldIndex(0, PheromoneType.FoodTrail));
}

describe('S10a: a forager lays food trail only for a full load (numbers file 20.2)', () => {
  it('a full load lays trail with the rule on', () => {
    expect(trailChunks(256, 1)).toBeGreaterThan(0);
  });
  it('0.99 of a load lays none with the rule on', () => {
    expect(trailChunks(256, 0.99)).toBe(0);
  });
  it('0.99 of a load lays trail with the rule off (legacy value 0)', () => {
    expect(trailChunks(0, 0.99)).toBeGreaterThan(0);
  });
  it('a threshold of 0.5 lets 0.6 of a load lay trail and stops 0.4', () => {
    expect(trailChunks(128, 0.6)).toBeGreaterThan(0);
    expect(trailChunks(128, 0.4)).toBe(0);
  });
});
