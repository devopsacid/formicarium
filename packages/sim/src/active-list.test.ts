import { describe, expect, it, vi } from 'vitest';
import { Flag } from './store.ts';
import { createScenarioSim } from './scenario.ts';
import { IdleState, TaskId } from './tasks.ts';

vi.setConfig({ testTimeout: 60_000 });

/**
 * The active list (ants.ts) is built by the decision phase and read by movement and
 * interactions. It must be ascending, within the high-water mark, and a superset of what the
 * full scan would visit (`stepDt > 0` and not a resting IDLE ant) when each phase starts.
 */
describe('active worker list', () => {
  for (const scenario of ['m1-colony', 'm1-colony-lean']) {
    it(`is ascending and covers the full-scan set in ${scenario}`, () => {
      const c = createScenarioSim({ seed: 3, scenario });
      const ants = c.living?.ants ?? null;
      expect(ants).not.toBeNull();
      const sim = c.sim;
      const world = sim.world;
      const cols = world.ants.cols;
      let checked = 0;
      let sawBrood = false;
      sim.phaseHook = (phase, begin) => {
        // phases 5 (movement) and 6 (interactions) read the list
        if (!begin || (phase !== 5 && phase !== 6)) return;
        const list = (ants as NonNullable<typeof ants>).active;
        const inList = new Set<number>();
        let prev = -1;
        for (let k = 0; k < list.count; k++) {
          const i = list.slots[k] as number;
          expect(i).toBeGreaterThan(prev);
          expect(i).toBeLessThan(world.ants.hwm);
          prev = i;
          inList.add(i);
        }
        for (let i = 0; i < world.ants.hwm; i++) {
          if ((cols.stepDt[i] as number) === 0) continue;
          const resting = cols.task[i] === TaskId.IDLE && cols.taskState[i] === IdleState.REST;
          if (!resting) expect(inList.has(i)).toBe(true);
          else if ((cols.flags[i] as number) & Flag.ALIVE) sawBrood = sawBrood || !inList.has(i);
        }
        checked++;
      };
      sim.run(400);
      expect(checked).toBe(800);
      expect(sawBrood).toBe(true);
    });
  }
});
