/** The topology commit of the nest navigation (rooms, fields, climate) allocates no buffers. */
import { describe, expect, it } from 'vitest';
import { createScenarioSim, Material, soilByte } from '@formicarium/sim';

const stream = (seed: number): (() => number) => {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s;
  };
};

describe('the topology commit allocates no buffers', () => {
  it('100 commits with relaxations and recomputes leave the buffer and heap totals alone', () => {
    const c = createScenarioSim({ seed: 2, scenario: 'bench-20k-nest', antCount: 100 });
    c.sim.step();
    const g = c.nests.soil;
    const next = stream(7);
    // warm up: the first commits compile the code
    for (let k = 0; k < 20; k++) {
      g.setSoil(0, 4, 100 + (k % 3), k % 2 === 0 ? soilByte(Material.LOOSE, 8) : 0);
      g.commitTopology();
    }
    const before = process.memoryUsage();
    for (let k = 0; k < 100; k++) {
      const cx = 4 + 96 * (next() % 4);
      g.setSoil(0, cx, 100, k % 2 === 0 ? soilByte(Material.LOOSE, 8) : 0); // close, open, ...
      g.commitTopology();
    }
    const after = process.memoryUsage();
    expect(after.arrayBuffers - before.arrayBuffers).toBeLessThan(1024);
    expect(after.heapUsed - before.heapUsed).toBeLessThan(2_000_000);
  });
});
