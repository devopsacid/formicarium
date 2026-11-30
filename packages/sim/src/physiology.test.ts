import { describe, expect, it, vi } from 'vitest';
import { DeathCause } from '@formicarium/protocol';
import { hex16 } from './hash.ts';
import { loadDefaultRuntime, Activity, Nutrient, type Runtime } from './runtime/index.ts';
import { createScenarioSim, type Colony } from './scenario.ts';
import { STARVING_FLAG } from './physiology.ts';
import { Flag, Kind } from './store.ts';
import { NestStores } from './stores.ts';

vi.setConfig({ testTimeout: 120_000 });

const rt0 = loadDefaultRuntime('m1-colony');
// no piles: a forager that left the nest in these tests must not find food (the shipped piles are near)
const rt: Runtime = {
  ...rt0,
  // a pinned forager must keep searching for the whole day (the shipped limit is 150 s)
  tuning: { ...rt0.tuning, colony: { ...rt0.tuning.colony, forageSearchMaxTicks: 65_000 } },
  scenario: { ...rt0.scenario, piles: [] },
};
const sp = rt.species[0]!;
const DAY = 7200;
const hashOf = (c: Colony): string => {
  const l = c.sim.hash();
  return hex16(l[0] as number, l[1] as number);
};
const colony = (seed = 1): Colony => {
  const c = createScenarioSim({ seed, scenario: 'm1-colony', runtime: rt });
  c.tasks!.allocationEnabled = false; // resting ants: the metabolism tests control the activity
  c.living!.physiology.storeAccess = null; // no IDLE FEED here: drink where the ant stands
  c.sim.step(); // commit founders
  return c;
};
const firstOf = (c: Colony, kind: number): number => {
  const a = c.sim.world.ants;
  for (let i = 0; i < a.hwm; i++) if (a.cols.kind[i] === kind) return i;
  throw new Error('none');
};
/** Keep only slot `i` of its kind alive and idle: every other ant is far from the test. */
function setActivity(c: Colony, i: number, act: number): void {
  const k = c.sim.world.ants.cols;
  k.speed[i] = act === Activity.REST ? 0 : sp.worker.speedUnits;
  k.task[i] = act === Activity.REST ? 0 : 1;
  k.carriedType[i] = act === Activity.CARRY ? 1 : 0;
  k.carriedAmount[i] = act === Activity.CARRY ? 1000 : 0;
}
const run = (c: Colony, ticks: number): void => {
  for (let t = 0; t < ticks; t++) c.sim.step();
};

describe('metabolism by activity (numbers file: rest 28 ug per game day)', () => {
  for (const [name, act, perDayNg] of [
    ['rest', Activity.REST, 28_000],
    ['walk', Activity.WALK, 95_620],
    ['carry', Activity.CARRY, 104_125],
  ] as const) {
    it(`${name} costs ${perDayNg} ng per game day within rounding`, () => {
      const c = colony();
      const i = firstOf(c, Kind.WORKER);
      const k = c.sim.world.ants.cols;
      // D2.1: a walk with a 58 % crop pays 3.41 x rest (crop liquid scaled by the fill); a sugar load 3.72 x
      const walk = act === Activity.WALK;
      k.crop[i] = walk ? 87_000 : 2_000_000_000;
      setActivity(c, i, act);
      const before = (k.crop[i] as number) + (k.reserve[i] as number);
      run(c, walk ? DAY / 10 : DAY);
      const used = before - ((k.crop[i] as number) + (k.reserve[i] as number));
      const want = walk ? perDayNg / 10 : perDayNg;
      expect(Math.abs(used - want)).toBeLessThan(want * 0.01 + 40);
    });
  }

  it('the queen costs 130 ug per game day at rest', () => {
    const c = colony();
    const i = firstOf(c, Kind.QUEEN);
    const k = c.sim.world.ants.cols;
    k.crop[i] = 2_000_000_000;
    const before = (k.crop[i] as number) + (k.reserve[i] as number);
    run(c, DAY);
    const used = before - ((k.crop[i] as number) + (k.reserve[i] as number));
    expect(Math.abs(used - 130_000)).toBeLessThan(1_500);
  });
});

describe('dt-correct under reduced detail', () => {
  it('10x (far ants step every 5 ticks) consumes the same as 1x within 1 ng per visit', () => {
    const total = (reduced: boolean): number => {
      const c = colony();
      const i = firstOf(c, Kind.WORKER);
      const k = c.sim.world.ants.cols;
      k.crop[i] = 2_000_000_000; // above the offer level: carrying cost, same in both runs
      setActivity(c, i, Activity.WALK);
      if (reduced) c.sim.applyIntent({ kind: 'speed', level: 10, tick: 1, seq: 1 });
      const before = (k.crop[i] as number) + (k.reserve[i] as number);
      run(c, 2000);
      return before - ((k.crop[i] as number) + (k.reserve[i] as number));
    };
    const visits = 2000 / 10; // one visit per 10 ticks in both runs
    expect(total(false)).toBeGreaterThan(visits * 100);
    expect(Math.abs(total(true) - total(false))).toBeLessThanOrEqual(visits);
  });
});

describe('starvation', () => {
  it('an isolated worker with empty crop and full reserve starves in 0.5 game days at rest', () => {
    const c = colony();
    const i = firstOf(c, Kind.WORKER);
    const k = c.sim.world.ants.cols;
    k.crop[i] = 0;
    k.reserve[i] = sp.worker.reserveCapNg;
    setActivity(c, i, Activity.REST);
    let slowAt = -1;
    let died = -1;
    for (let t = 0; t < DAY && died < 0; t++) {
      c.sim.step();
      if (slowAt < 0 && ((k.flags[i] as number) & STARVING_FLAG) !== 0) slowAt = t;
      if (k.kind[i] === Kind.CORPSE) died = t;
    }
    expect(died / DAY).toBeGreaterThan(0.51);
    expect(died / DAY).toBeLessThan(0.56);
    // slows when the reserve falls below 20 %: after 80 % of the lifetime
    expect(slowAt / died).toBeGreaterThan(0.78);
    expect(slowAt / died).toBeLessThan(0.83);
    expect(k.deathCause[i]).toBe(DeathCause.STARVATION);
    expect(k.deathTick[i]).toBeGreaterThan(0);
    expect(k.deathTick[i]).toBeLessThanOrEqual(died + 2);
  });

  it('a starving worker is slowed to starveSpeedQ8 and the flag clears when it drinks', () => {
    const c = colony();
    const i = firstOf(c, Kind.WORKER);
    const k = c.sim.world.ants.cols;
    k.crop[i] = 0;
    k.reserve[i] = 2250; // below 20 % of 15 ug
    setActivity(c, i, Activity.WALK);
    run(c, 20);
    expect((k.flags[i] as number) & STARVING_FLAG).toBe(STARVING_FLAG);
    expect(k.speed[i]).toBe((sp.worker.speedUnits * rt.tuning.colony.starveSpeedQ8) >> 8);
    k.crop[i] = 50_000;
    run(c, 20);
    expect((k.flags[i] as number) & STARVING_FLAG).toBe(0);
    expect(k.speed[i]).toBe(sp.worker.speedUnits);
  });

  it('death turns the slot into a corpse and clears its holdings', () => {
    const c = colony();
    const i = firstOf(c, Kind.WORKER);
    const k = c.sim.world.ants.cols;
    k.crop[i] = 0;
    k.reserve[i] = 10;
    k.carriedType[i] = 1;
    k.carriedAmount[i] = 5000;
    run(c, 30);
    expect(k.kind[i]).toBe(Kind.CORPSE);
    expect((k.flags[i] as number) & Flag.ALIVE).toBe(Flag.ALIVE);
    expect(k.deathCause[i]).toBe(DeathCause.STARVATION);
    expect(k.speed[i]).toBe(0);
    expect(k.task[i]).toBe(0);
    expect(k.carriedType[i]).toBe(0);
    expect(k.crop[i]).toBe(0);
    expect(k.reserve[i]).toBe(0);
    expect((k.flags[i] as number) & STARVING_FLAG).toBe(0);
  });

  it('dies of age at its lifespan', () => {
    const c = colony();
    const i = firstOf(c, Kind.WORKER);
    const k = c.sim.world.ants.cols;
    const now = c.sim.nextTick;
    k.crop[i] = 2_000_000_000;
    k.lifespanTicks[i] = 100;
    k.birthTick[i] = now - 95;
    run(c, 30);
    expect(k.kind[i]).toBe(Kind.CORPSE);
    expect(k.deathCause[i]).toBe(DeathCause.AGE);
    expect(k.deathTick[i]).toBeGreaterThanOrEqual(now + 5);
    expect(k.deathTick[i]).toBeLessThanOrEqual(now + 15);
  });
});

describe('self-feeding from the store', () => {
  it('a nest worker with an empty crop and low reserve drinks from the store', () => {
    const c = colony();
    const stores = new NestStores(c.nests, rt.foods);
    stores.depositNutrient(0, Nutrient.SUGAR, 1_000_000);
    const i = firstOf(c, Kind.WORKER);
    const k = c.sim.world.ants.cols;
    k.crop[i] = 0;
    k.reserve[i] = 4000;
    setActivity(c, i, Activity.REST);
    run(c, 20);
    expect(k.kind[i]).toBe(Kind.WORKER);
    const have = (k.crop[i] as number) + (k.reserve[i] as number);
    expect(have).toBeGreaterThan(90_000);
    // ng conserved apart from the metabolic burn of this one ant
    expect(1_000_000 - stores.amount(0, Nutrient.SUGAR)).toBeGreaterThan(80_000);
  });

  it('a surface worker cannot drink', () => {
    const c = colony();
    const stores = new NestStores(c.nests, rt.foods);
    stores.depositNutrient(0, Nutrient.SUGAR, 1_000_000);
    const i = firstOf(c, Kind.WORKER);
    const k = c.sim.world.ants.cols;
    k.layer[i] = 0;
    k.crop[i] = 0;
    k.reserve[i] = 4000;
    run(c, 11);
    expect(stores.amount(0, Nutrient.SUGAR)).toBe(1_000_000);
  });
});

describe('colony starvation timeline (stores cut)', () => {
  it('a living m1-colony with no stores starves within 2..8 game days', () => {
    const c = colony();
    const a = c.sim.world.ants;
    const alive = (): number => {
      let n = 0;
      for (let i = 0; i < a.hwm; i++)
        if (a.cols.kind[i] === Kind.WORKER && ((a.cols.flags[i] as number) & Flag.ALIVE) !== 0) n++;
      return n;
    };
    const n0 = alive();
    let firstDeath = -1;
    let half = -1;
    let none = -1;
    const lifespanBackup = a.cols.lifespanTicks.slice();
    a.cols.lifespanTicks.fill(0); // isolate starvation from age deaths (0 = ageless)
    void lifespanBackup;
    for (let t = 1; t <= 9 * DAY && none < 0; t++) {
      c.sim.step();
      if (t % 100 !== 0) continue;
      const n = alive();
      if (firstDeath < 0 && n < n0) firstDeath = t / DAY;
      if (half < 0 && n <= n0 / 2) half = t / DAY;
      if (n === 0) none = t / DAY;
    }
    // founders hold 90 ug crop + 15 ug reserve: (90 + 15) / 28 = 3.75 game days at rest
    expect(none).toBeGreaterThan(3.65);
    expect(none).toBeLessThan(3.85);
    expect(firstDeath).toBeGreaterThanOrEqual(2);
    expect(half).toBeLessThanOrEqual(8);
    expect(none).toBeLessThanOrEqual(8);
  });
});

describe('determinism', () => {
  it('same seed twice gives the same hash; 1x and 3x runs both reproduce', () => {
    const go = (speedLevel: number): string => {
      const c = colony(7);
      if (speedLevel === 10) c.sim.applyIntent({ kind: 'speed', level: 10, tick: 1, seq: 1 });
      run(c, 3000);
      return hashOf(c);
    };
    expect(go(1)).toBe(go(1));
    expect(go(10)).toBe(go(10));
  });
});
