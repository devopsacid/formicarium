import { describe, expect, it, vi } from 'vitest';
import { loadDefaultRuntime } from './runtime/index.ts';
import { createScenarioSim } from './scenario.ts';
import { ForageState, TaskId } from './tasks.ts';
import { due } from './scheduler.ts';

vi.setConfig({ testTimeout: 120_000 });

describe('nest field steer cadence (M3-SPEED-B)', () => {
  it('a LEAVE forager in a nest with several rooms changes heading only on its due ticks', () => {
    const rt = loadDefaultRuntime('bench-20k-nest');
    const n = rt.tuning.ant.nestFieldSteerCadenceTicks;
    expect(n).toBeGreaterThan(1);
    const c = createScenarioSim({
      seed: 3,
      scenario: 'bench-20k-nest',
      antCount: 2000,
      runtime: rt,
    });
    const cols = c.sim.world.ants.cols;
    c.sim.run(60);
    let onTick = 0;
    let offTick = 0;
    for (let k = 0; k < 30; k++) {
      const tick = c.sim.nextTick;
      const slots: number[] = [];
      const before: number[] = [];
      for (let i = 0; i < c.sim.world.ants.hwm; i++) {
        if (cols.task[i] === TaskId.FORAGE && cols.taskState[i] === ForageState.LEAVE) {
          slots.push(i);
          before.push(cols.heading[i] as number);
        }
      }
      c.sim.step();
      slots.forEach((i, j) => {
        const same = cols.task[i] === TaskId.FORAGE && cols.taskState[i] === ForageState.LEAVE;
        if (!same || cols.heading[i] === before[j]) return;
        if (due(i, tick, 1, n)) onTick++;
        else offTick++;
      });
    }
    expect(onTick).toBeGreaterThan(0);
    // a wall bounce may turn an ant off its tick; steering itself must not
    expect(offTick).toBeLessThan(onTick / 10);
  });
});
