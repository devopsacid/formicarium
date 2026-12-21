/**
 * The predator systems allocate no buffers in the tick path (ADR-015 section 2.3, the allocation
 * probe): hunters stalking, striking and handling, the bird's visit and the kill budget over a
 * span of the golden run leave the typed-array total alone. Living ants, corpses and the spawn
 * queue grow the heap a little; the typed-array total must not move.
 */
import { describe, expect, it, vi } from 'vitest';
import { AnimalKind } from '@formicarium/protocol';
import { Counter, createScenarioSim } from '@formicarium/sim';

vi.setConfig({ testTimeout: 180_000 });

describe('the predator tick allocates no buffers', () => {
  it('stalks, strikes, a bird visit and the budget leave the typed-array total alone', () => {
    const c = createScenarioSim({ seed: 7, scenario: 'env-predators', predators: true });
    const PU = 256;
    const at = (tick: number, animal: number, x: number, y: number, seq: number): void => {
      expect(
        c.sim.applyIntent({ kind: 'placePredator', animal, x: x * PU, y: y * PU, tick, seq }),
      ).toBe(true);
    };
    at(1500, AnimalKind.WOLF_SPIDER, 296, 298, 1);
    at(3000, AnimalKind.BIRD, 317, 318, 2);
    at(3600, AnimalKind.JUMPING_SPIDER, 340, 302, 3);
    c.sim.run(1400); // warm up the JIT and the pools
    const before = process.memoryUsage();
    c.sim.run(4400); // through the spider, the bird, the jumping spider and the handling
    const after = process.memoryUsage();
    const w = (c.predators as NonNullable<typeof c.predators>).world;
    expect(w.counters[Counter.KILLS_HUNTER]).toBeGreaterThan(0);
    expect(after.arrayBuffers - before.arrayBuffers).toBeLessThan(65_536);
  });
});
