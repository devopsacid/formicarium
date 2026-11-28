import { describe, expect, it, vi } from 'vitest';
import type { Colony } from './scenario.ts';
import { Kind } from './store.ts';
import { TaskId } from './tasks.ts';
import { DAY, colonyOf, hashOf, run, variant } from './nest-test-util.ts';

vi.setConfig({ testTimeout: 900_000 });

/**
 * Keep the stores topped up: protein plentiful, sugar at half the buffer (a full sugar store would
 * call for no foragers at all, ADR-008 e.2 as tuned in M1.9).
 */
const feed = (c: Colony): void => {
  const half = Math.floor((c.allocation as NonNullable<Colony['allocation']>).sugarBufferNg(0) / 2);
  c.nests.storeSugar[0] = half > 0 ? half : 3e9; // the buffer is 0 before the first window
  c.nests.storePrey[0] = Math.max(c.nests.storePrey[0] as number, 3e9);
};

describe('division of labour emerges in a fed colony (ADR-008 e, section k)', () => {
  it('idle share emerges (25-60 %; exit band 30-45 % is for M1.9), young nurses and old foragers, and the numbers the report quotes', () => {
    const c = colonyOf(variant({ workers: 60, eggs: 60, larvae: 60, pupae: 30 }), 1);
    const a = c.sim.world.ants;
    const k = a.cols;
    const share = new Float64Array(8);
    const ageSum = new Float64Array(8);
    let samples = 0;
    let trips = 0;
    const after = c.tasks!.afterTrip;
    c.tasks!.afterTrip = (i, ctx) => {
      if (k.taskState[i] === 6 && k.task[i] === TaskId.FORAGE) trips++;
      after(i, ctx);
    };
    const warm = 2 * DAY;
    const total = 5 * DAY;
    for (let t = 0; t < total; t++) {
      if (t % 100 === 0) feed(c);
      c.sim.step();
      if (t >= warm && t % 100 === 0) {
        for (let i = 0; i < a.hwm; i++) {
          if (k.kind[i] !== Kind.WORKER || ((k.flags[i] as number) & 1) === 0) continue;
          share[k.task[i] as number]!++;
          ageSum[k.task[i] as number]! += (t - (k.birthTick[i] as number)) >>> 0;
        }
        samples++;
      }
    }
    const n = share.reduce((x, y) => x + y, 0);
    const pct = (task: number): number => (100 * (share[task] as number)) / n;
    const meanAge = (task: number): number => (ageSum[task] as number) / (share[task] as number);
    expect(samples).toBeGreaterThan(200);
    expect(trips).toBeGreaterThan(100); // foragers cycle: several trips per forager per game day
    expect(pct(0)).toBeGreaterThan(25);
    expect(pct(0)).toBeLessThan(60);
    expect(pct(1)).toBeGreaterThan(5);
    expect(pct(2)).toBeGreaterThan(5);
    // age polyethism: the nurses are the young, the foragers the old
    expect(meanAge(2) + 3000).toBeLessThan(meanAge(1));
  });
});

describe('determinism of the living colony with allocation', () => {
  const runOnce = (seed: number, speed?: 1 | 3 | 10): string => {
    const c = colonyOf(variant({ workers: 30, eggs: 20, larvae: 20, pupae: 10 }), seed);
    if (speed !== undefined)
      c.sim.applyIntent({ kind: 'speed', level: speed, tick: c.sim.nextTick, seq: 1 });
    run(c, 4000);
    return hashOf(c);
  };
  it('same seed twice agrees, another seed differs, 10x is reproducible', () => {
    expect(runOnce(4)).toBe(runOnce(4));
    expect(runOnce(4)).not.toBe(runOnce(5));
    expect(runOnce(4, 10)).toBe(runOnce(4, 10));
  });
});
