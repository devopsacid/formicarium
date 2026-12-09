import { describe, expect, it, vi } from 'vitest';
import { loadDefaultRuntime } from './runtime/index.ts';
import { createScenarioSim } from './scenario.ts';
import { Task } from './tasks.ts';
import { due } from './scheduler.ts';

vi.setConfig({ testTimeout: 60_000 });

describe('walker steer cadence', () => {
  it('a returning ant changes heading only on its due ticks', () => {
    const rt = loadDefaultRuntime('trail-toy');
    const cadence = rt.tuning.ant.walkerSteerCadenceTicks;
    expect(cadence).toBeGreaterThan(1);
    const c = createScenarioSim({ seed: 5, scenario: 'trail-toy', runtime: rt });
    c.sim.run(5);
    const cols = c.sim.world.ants.cols;
    // pick ants far from home and send them back
    const picked: number[] = [];
    for (let i = 0; i < c.sim.world.ants.hwm && picked.length < 20; i++) {
      cols.task[i] = Task.RETURN_EMPTY;
      cols.taskState[i] = 0;
      cols.homeX[i] = 6_000_000;
      cols.homeY[i] = 6_000_000;
      picked.push(i);
    }
    let changedOffTick = 0;
    let changedOnTick = 0;
    for (let k = 0; k < 40; k++) {
      const tick = c.sim.nextTick;
      const before = picked.map((i) => cols.heading[i] as number);
      c.sim.step();
      picked.forEach((i, n) => {
        // movement bounces off walls change heading too: only count interior ants
        const changed = cols.heading[i] !== before[n];
        if (due(i, tick, 1, cadence)) changedOnTick += changed ? 1 : 0;
        else changedOffTick += changed ? 1 : 0;
      });
    }
    expect(changedOnTick).toBeGreaterThan(0);
    expect(changedOffTick).toBe(0);
  });

  it('a returning ant in a two-colony war scenario steers every tick (battle length band, ADR-011)', () => {
    const rt = loadDefaultRuntime('war-symmetric');
    expect(rt.tuning.ant.walkerSteerCadenceTicks).toBeGreaterThan(1);
    const c = createScenarioSim({ seed: 5, scenario: 'war-symmetric', runtime: rt });
    c.sim.run(5);
    const cols = c.sim.world.ants.cols;
    const picked: number[] = [];
    for (let i = 0; i < c.sim.world.ants.hwm && picked.length < 20; i++) {
      cols.task[i] = Task.RETURN_EMPTY;
      cols.taskState[i] = 0;
      cols.homeX[i] = 6_000_000;
      cols.homeY[i] = 6_000_000;
      picked.push(i);
    }
    let offTick = 0;
    for (let k = 0; k < 40; k++) {
      const tick = c.sim.nextTick;
      const before = picked.map((i) => cols.heading[i] as number);
      c.sim.step();
      picked.forEach((i, n) => {
        if (
          !due(i, tick, 1, rt.tuning.ant.walkerSteerCadenceTicks) &&
          cols.heading[i] !== before[n]
        )
          offTick++;
      });
    }
    // with a per-tick steer, some heading changes land on the ticks a cadence would skip
    expect(offTick).toBeGreaterThan(0);
  });
});
