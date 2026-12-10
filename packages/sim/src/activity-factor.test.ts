import { describe, expect, it, vi } from 'vitest';
import { loadDefaultRuntime } from './runtime/index.ts';
import { workerFactorQ8 } from './physiology.ts';
import { createScenarioSim, type Colony } from './scenario.ts';
import { Kind } from './store.ts';
import { Carried, ForageState, IdleState, TaskId } from './tasks.ts';

vi.setConfig({ testTimeout: 120_000 });

// D2.1: the cost factor of a worker follows the carried mass and is paid only while it moves
const rt = loadDefaultRuntime('m1-colony');
const sp = rt.species[0]!;
const A = sp.activity;
const CAP = sp.worker.cropCapNg;
const V = sp.worker.speedUnits;
const f = (moving: boolean, carried: number, crop: number, speed = V): number =>
  workerFactorQ8(A, moving, carried, crop, CAP, speed, V);

describe('activity factor table (numbers file D2.1)', () => {
  it('has the Q8 constants of the recipe', () => {
    expect(A.walkQ8).toBe(768);
    expect(A.cropExtraQ8).toBe(184);
    expect(A.loadExtraQ8[Carried.PREY_LOAD]).toBe(249);
    expect(A.loadExtraQ8[Carried.PREY_PORTION]).toBe(25);
    expect(A.loadExtraQ8[Carried.CORPSE]).toBe(768);
    expect(A.loadExtraQ8[Carried.SUGAR_LOAD]).toBe(0);
    expect(A.capQ8).toBe(1280);
  });
  it('has a finite factor for every carried type, soil and brood included', () => {
    const ids = Object.values(Carried) as number[];
    expect(A.loadExtraQ8.length).toBeGreaterThan(Math.max(...ids));
    for (const id of ids) {
      expect(Number.isInteger(A.loadExtraQ8[id]), `loadExtraQ8[${id}]`).toBe(true);
      expect(Number.isFinite(f(true, id, CAP / 2)), `walking with carried ${id}`).toBe(true);
    }
  });

  it('a digger walking with a grain of soil pays the walking factor (no more than a corpse)', () => {
    const soil = f(true, Carried.SOIL, 0);
    expect(soil).toBeGreaterThanOrEqual(f(true, Carried.NONE, 0));
    expect(soil).toBeLessThanOrEqual(f(true, Carried.CORPSE, 0));
    expect(A.loadExtraQ8[Carried.SOIL]).toBe(230); // round(768 x 1.0 x 0.30), numbers file 16.1
    expect(soil).toBe(256 + (A.walkQ8 - 256) + 230);
  });

  const rows: [string, number, number][] = [
    ['standing, anything held', f(false, Carried.PREY_LOAD, CAP), 1.0],
    ['walking, empty crop', f(true, Carried.NONE, 0), 3.0],
    ['walking, full crop', f(true, Carried.NONE, CAP), 3.72],
    ['walking, sugar load', f(true, Carried.SUGAR_LOAD, 0), 3.72],
    ['walking, prey load and full crop', f(true, Carried.PREY_LOAD, CAP), 4.69],
    ['nurse walking, portion and half crop', f(true, Carried.PREY_PORTION, CAP / 2), 3.46],
    ['milling at 0.4 speed, full crop', f(true, Carried.NONE, CAP, Math.floor(V * 0.4)), 2.09],
    ['carrying a corpse (ceiling)', f(true, Carried.CORPSE, CAP), 5.0],
  ];
  for (const [name, q8, want] of rows)
    it(`${name}: ${want}`, () => expect(Math.abs(q8 / 256 - want)).toBeLessThan(0.02));
});

const colony = (): Colony => {
  const c = createScenarioSim({ seed: 3, scenario: 'm1-colony', runtime: rt });
  c.tasks!.allocationEnabled = false;
  c.living!.physiology.storeAccess = null;
  c.living!.trophallaxis.enabled = false; // contacts would move crop between the ants measured
  c.sim.step();
  return c;
};
const worker = (c: Colony): number => {
  const a = c.sim.world.ants;
  for (let i = 0; i < a.hwm; i++) if (a.cols.kind[i] === Kind.WORKER) return i;
  throw new Error('none');
};
/** ng spent by slot `i` over 1,000 ticks with the columns of `set` held fixed. */
const spend = (set: (k: Colony['sim']['world']['ants']['cols'], i: number) => void): number => {
  const c = colony();
  const i = worker(c);
  const k = c.sim.world.ants.cols;
  let used = 0;
  for (let t = 0; t < 1000; t++) {
    k.crop[i] = 2_000_000_000;
    k.reserve[i] = sp.worker.reserveCapNg;
    set(k, i);
    const b = (k.crop[i] as number) + (k.reserve[i] as number);
    c.sim.step();
    used += b - ((k.crop[i] as number) + (k.reserve[i] as number));
  }
  return used;
};
const REST_NG_PER_1000 = (28_000 * 1000) / 7200;

describe('stand states pay rest whatever the ant holds', () => {
  it('a forager drinking at the source', () => {
    const used = spend((k, i) => {
      k.task[i] = TaskId.FORAGE;
      k.taskState[i] = ForageState.FEED_AT_SOURCE;
      k.speed[i] = V; // the speed column stays up while it drinks
      k.carriedType[i] = Carried.SUGAR_LOAD;
      k.carriedAmount[i] = 300_000;
    });
    expect(Math.abs(used / REST_NG_PER_1000 - 1)).toBeLessThan(0.05);
  });
  it('a resting idle ant with a full crop', () => {
    const used = spend((k, i) => {
      k.task[i] = TaskId.IDLE;
      k.taskState[i] = IdleState.REST;
      k.speed[i] = V;
    });
    expect(Math.abs(used / REST_NG_PER_1000 - 1)).toBeLessThan(0.05);
  });
  it('a milling idle ant costs 2.09 times rest', () => {
    const used = spend((k, i) => {
      k.task[i] = TaskId.IDLE;
      k.taskState[i] = IdleState.MILL;
      k.speed[i] = Math.floor(V * 0.4);
    });
    expect(Math.abs(used / REST_NG_PER_1000 / 2.09 - 1)).toBeLessThan(0.05);
  });
});

describe('budget constant', () => {
  it('avgMetabolismUgSugarPerRealDay is 62 ug, which is 35/16 of the 28 ug rest', () => {
    expect(rt.tuning.colony.avgMetabolismNg).toBe(62_000);
    expect(Math.round((16 * rt.tuning.colony.avgMetabolismNg) / 28_000)).toBe(35);
  });
});
