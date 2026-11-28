import { ZoneKind } from '@formicarium/protocol';
import { describe, expect, it, vi } from 'vitest';
import { variant } from './colony-test-util.ts';
import { createScenarioSim, type Colony } from './scenario.ts';
import type { RuntimeColonyTuning } from './runtime/colony-tuning.ts';
import { Kind } from './store.ts';
import { storeReachGate } from './trophallaxis.ts';
import { IdleState, TaskId } from './tasks.ts';

vi.setConfig({ testTimeout: 60_000 });
const CM = 256;

/** One worker and a queen, no brood; the allocation runs but its stimuli stay 0 (nothing to do). */
function idleColony(over: Partial<RuntimeColonyTuning> = {}, workers = 1): Colony {
  const rt = variant({ workers, eggs: 0, larvae: 0, pupae: 0 });
  const c = createScenarioSim({
    seed: 1,
    scenario: 'm1-colony',
    runtime: { ...rt, tuning: { ...rt.tuning, colony: { ...rt.tuning.colony, ...over } } },
  });
  c.allocation!.freezeStimuli = true;
  c.sim.step();
  return c;
}
const workersOf = (c: Colony): number[] => {
  const a = c.sim.world.ants;
  const out: number[] = [];
  for (let i = 0; i < a.hwm; i++) if (a.cols.kind[i] === Kind.WORKER) out.push(i);
  return out;
};

describe('idle MILL: a slow random walk inside the chamber', () => {
  it('moves some idle ants about, slowly, and keeps them in the chamber', () => {
    const c = idleColony({ millQ16: 30_000, millStopQ16: 6_000 }, 12);
    const cols = c.sim.world.ants.cols;
    const ws = workersOf(c);
    const start = ws.map((i) => [cols.posX[i], cols.posY[i]]);
    let milling = 0;
    let maxStep = 0;
    const prev = start.map((p) => p.slice());
    for (let t = 0; t < 1500; t++) {
      c.sim.step();
      ws.forEach((i, k) => {
        if (cols.task[i] === TaskId.IDLE && cols.taskState[i] === IdleState.MILL) milling++;
        const dx = (cols.posX[i] as number) - (prev[k]![0] as number);
        const dy = (cols.posY[i] as number) - (prev[k]![1] as number);
        maxStep = Math.max(maxStep, Math.sqrt(dx * dx + dy * dy));
        prev[k] = [cols.posX[i], cols.posY[i]];
      });
    }
    expect(milling).toBeGreaterThan(0);
    const dist2 = (i: number, k: number): number => {
      const dx = (cols.posX[i] as number) - (start[k]![0] as number);
      const dy = (cols.posY[i] as number) - (start[k]![1] as number);
      return dx * dx + dy * dy;
    };
    const moved = ws.filter((i, k) => dist2(i, k) > 4 * CM * CM);
    expect(moved.length).toBeGreaterThan(0);
    // never faster than the worker speed (3 cm/s = 0.3 cm per tick)
    expect(maxStep).toBeLessThanOrEqual(0.3 * CM + 1);
    for (const i of ws) {
      expect(cols.layer[i]).toBe(2);
      expect(
        c.nests.zoneAt(0, cols.posX[i] as number, cols.posY[i] as number),
      ).toBeGreaterThanOrEqual(-1);
    }
  });

  it('with millProb 0 an idle ant never moves', () => {
    const c = idleColony({ millQ16: 0 });
    const cols = c.sim.world.ants.cols;
    const [i] = workersOf(c) as [number];
    const x = cols.posX[i];
    const y = cols.posY[i];
    c.sim.run(1500);
    expect(cols.posX[i]).toBe(x);
    expect(cols.posY[i]).toBe(y);
    expect(cols.taskState[i]).toBe(IdleState.REST);
  });

  it('an ant that mills stops again and goes back to REST', () => {
    const c = idleColony({ millQ16: 65_535, millStopQ16: 65_535 }, 4);
    const cols = c.sim.world.ants.cols;
    const seen = new Set<number>();
    for (let t = 0; t < 400; t++) {
      c.sim.step();
      for (const i of workersOf(c)) seen.add(cols.taskState[i] as number);
    }
    expect(seen.has(IdleState.MILL)).toBe(true);
    expect(seen.has(IdleState.REST)).toBe(true);
  });
});

describe('idle FEED: walk to the store zone and drink', () => {
  function hungryFar(): { c: Colony; i: number } {
    const c = idleColony({ millQ16: 0 });
    const cols = c.sim.world.ants.cols;
    const [i] = workersOf(c) as [number];
    const nests = c.nests;
    // far from the store zone: the queen zone corner of the chamber
    const pt = new Int32Array(2);
    nests.zoneCentre(0, ZoneKind.QUEEN, pt);
    cols.posX[i] = (pt[0] as number) - 5 * CM; // the far edge of the chamber: 23 cm from the store zone
    cols.posY[i] = pt[1] as number;
    cols.crop[i] = 0;
    cols.reserve[i] = 4_000; // ng: under the refill threshold (5,000), above the slowdown (2,000)
    c.living!.stores.depositNutrient(0, 0, 500_000_000);
    return { c, i };
  }

  it('is not fed where it stands: the crop stays empty until the ant reaches the store', () => {
    const { c, i } = hungryFar();
    const cols = c.sim.world.ants.cols;
    let fedAt = -1;
    let inStoreWhenFed = false;
    for (let t = 0; t < 4000 && fedAt < 0; t++) {
      c.sim.step();
      if ((cols.crop[i] as number) > 0) {
        fedAt = t;
        inStoreWhenFed =
          c.nests.zoneAt(0, cols.posX[i] as number, cols.posY[i] as number) === ZoneKind.STORE ||
          storeReachGate(c.nests, 14 * CM)(0, cols.posX[i] as number, cols.posY[i] as number);
      }
    }
    expect(fedAt).toBeGreaterThan(30); // a walk of centimetres, not a teleport
    expect(inStoreWhenFed).toBe(true);
  });

  it('goes back to REST after drinking, with a crop above the feed threshold', () => {
    const { c, i } = hungryFar();
    const cols = c.sim.world.ants.cols;
    c.sim.run(4000);
    expect(cols.task[i]).toBe(TaskId.IDLE);
    expect(cols.taskState[i]).toBe(IdleState.REST);
    expect((cols.crop[i] as number) * 256).toBeGreaterThan(0.5 * 256 * 100_000);
    expect(cols.flags[i]! & 1).toBe(1); // alive
  });
});

describe('the store reach gate does not starve the queen', () => {
  it('a queen with an empty crop far from the store zone is fed from the store', () => {
    const c = idleColony({ millQ16: 0 });
    const cols = c.sim.world.ants.cols;
    const a = c.sim.world.ants;
    let q = -1;
    for (let i = 0; i < a.hwm; i++) if (cols.kind[i] === Kind.QUEEN) q = i;
    const pt = new Int32Array(2);
    c.nests.zoneCentre(0, ZoneKind.QUEEN, pt);
    cols.posX[q] = pt[0] as number;
    cols.posY[q] = pt[1] as number;
    cols.crop[q] = 0;
    cols.reserve[q] = 1_000;
    c.living!.stores.depositNutrient(0, 0, 500_000_000);
    c.sim.run(200);
    expect(cols.crop[q]! + cols.reserve[q]!).toBeGreaterThan(5_000);
  });
});
