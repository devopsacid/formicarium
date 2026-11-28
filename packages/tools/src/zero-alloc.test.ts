/** The real agent's tick path allocates (almost) nothing per tick, at 1x and at 10x far steps. */
import { getHeapStatistics } from 'node:v8';
import { describe, expect, it } from 'vitest';
import { createScenarioSim, SystemId } from '@formicarium/sim';

/** Cost of one `getHeapStatistics()` call on the heap it measures (it allocates its result). */
const SAMPLER_BYTES = 600;

/** Median and 90th percentile of extra heap bytes per tick (JIT code objects cause rare spikes). */
function allocatedPerTick(reduced: boolean, ticks: number): { median: number; p90: number } {
  const c = createScenarioSim({ seed: 1, scenario: 'bench-20k', antCount: 5000 });
  if (reduced) {
    c.sim.applyIntent({
      kind: 'focus',
      layer: 0,
      cx0: 0,
      cy0: 0,
      cx1: 3,
      cy1: 3,
      tick: 50,
      seq: 1,
    });
    c.sim.applyIntent({ kind: 'speed', level: 10, tick: 50, seq: 2 });
  }
  let last = 0;
  const samples: number[] = [];
  let sampling = false;
  c.sim.register('publish', {
    id: SystemId.SPAWN,
    run: () => {
      const used = getHeapStatistics().used_heap_size;
      if (sampling) samples.push(Math.max(0, used - last - SAMPLER_BYTES));
      last = used;
    },
  });
  c.sim.run(900); // warm-up: JIT, first deposits and chunk allocations, first checkpoint hashes
  sampling = true;
  c.sim.run(ticks);
  samples.sort((a, b) => a - b);
  return {
    median: samples[samples.length >> 1] as number,
    p90: samples[Math.floor(samples.length * 0.9)] as number,
  };
}

describe('zero allocation in the agent tick path', () => {
  it('allocates (almost) nothing per tick for 5,000 ants, at 1x and at 10x', () => {
    for (const reduced of [false, true]) {
      const r = allocatedPerTick(reduced, 400);
      expect(r.median).toBeLessThan(300);
      expect(r.p90).toBeLessThan(3000); // the odd JIT or GC tick may spike; steady ticks do not
    }
  }, 120_000);
});
