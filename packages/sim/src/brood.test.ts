import { describe, expect, it, vi } from 'vitest';
import { DeathCause } from '@formicarium/protocol';
import { chooseCaste } from './brood.ts';
import { colonyOf, handles, removeQueen, run, variant, DAY } from './colony-test-util.ts';
import { Nutrient } from './runtime/index.ts';
import { Flag, Kind } from './store.ts';

vi.setConfig({ testTimeout: 180_000 });

const rt0 = variant();
const sp = rt0.species[0]!;
const period = rt0.tuning.colony.physiologyPeriodTicks;

function firstSlot(c: ReturnType<typeof colonyOf>, kind: number, stage = -1, from = 0): number {
  const a = c.sim.world.ants;
  for (let i = from; i < a.hwm; i++)
    if (
      a.cols.kind[i] === kind &&
      (stage < 0 || a.cols.broodStage[i] === stage) &&
      (a.cols.flags[i] as number) & Flag.ALIVE
    )
      return i;
  throw new Error('none');
}

describe('stage durations', () => {
  it('egg to adult takes the sum of the stage lengths within one physiology period', () => {
    // one founder egg at progress 0 (stage start tick 0); the queen is removed so nothing else lays
    const c = colonyOf(variant({ eggs: 1, larvae: 0, pupae: 0, events: [removeQueen(1)] }));
    c.sim.step();
    const e = firstSlot(c, Kind.BROOD, 0);
    const cols = c.sim.world.ants.cols;
    expect(cols.birthTick[e]).toBe(0);
    expect(cols.lifespanTicks[e]).toBe(sp.brood.eggTicks);
    const lens = [sp.brood.eggTicks];
    let stage = 0;
    let ecloseTick = -1;
    run(c, 4.3 * DAY, {
      each: (t) => {
        if (ecloseTick >= 0) return;
        if (cols.kind[e] === Kind.WORKER) ecloseTick = t;
        else if (cols.broodStage[e] !== stage) {
          stage = cols.broodStage[e] as number;
          lens.push(cols.lifespanTicks[e] as number);
        }
      },
    });
    expect(lens).toHaveLength(3);
    const jit = (nominal: number, len: number): number => Math.abs(len - nominal) / nominal;
    expect(jit(sp.brood.larvaTicks, lens[1]!)).toBeLessThanOrEqual(0.102);
    expect(jit(sp.brood.pupaTicks, lens[2]!)).toBeLessThanOrEqual(0.102);
    const sum = lens[0]! + lens[1]! + lens[2]!;
    expect(ecloseTick).toBeGreaterThanOrEqual(sum);
    expect(ecloseTick).toBeLessThan(sum + period);
  });

  it('a new adult is a worker with the founders initialisation (age, lifespan, thresholds, reserve)', () => {
    const c = colonyOf(variant({ eggs: 0, larvae: 0, pupae: 3, events: [removeQueen(1)] }));
    run(c, 1.5 * DAY);
    const cols = c.sim.world.ants.cols;
    const a = c.sim.world.ants;
    let n = 0;
    for (let i = 0; i < a.hwm; i++) {
      if (
        cols.kind[i] !== Kind.WORKER ||
        cols.birthTick[i] === 0 ||
        cols.birthTick[i]! >>> 0 > 2_147_483_648
      )
        continue; // founders have modular negative birth ticks or 0
      n++;
      expect(cols.reserve[i]).toBeGreaterThan(0);
      expect(cols.reserve[i]).toBeLessThanOrEqual(sp.worker.reserveCapNg);
      expect(cols.speed[i]).toBe(sp.worker.speedUnits);
      expect(cols.task[i]).toBe(0);
      expect(cols.caste[i]).toBe(0);
      expect(cols.broodStage[i]).toBe(0);
      expect(cols.broodFed[i]).toBe(0);
      const life = cols.lifespanTicks[i]!;
      const pot = sp.worker.lifespanPotentialTicks;
      const j = sp.worker.lifespanJitterQ8;
      expect(life).toBeGreaterThanOrEqual(Math.floor((pot * (256 - j)) / 256));
      expect(life).toBeLessThanOrEqual(Math.floor((pot * (256 + j)) / 256));
      for (let t = 0; t < 8; t++) expect(cols.thresholds[i * 8 + t]).toBeGreaterThan(0);
    }
    expect(n).toBe(3);
  });
});

describe('protein per worker raised (numbers file 3.2: 118.1 ug)', () => {
  it('ten eggs raised from a counted store draw 10 x 118,137 ng within rounding', () => {
    const c = colonyOf(variant({ eggs: 10, larvae: 0, pupae: 0, events: [removeQueen(1)] }));
    const store = handles(c).stores;
    const L = handles(c).ledger;
    expect(sp.brood.proteinPerWorkerNg).toBe(118_137);
    store.depositNutrient(0, Nutrient.PREY, 500_000_000);
    run(c, 4.3 * DAY, { prey: () => false });
    expect(L.eclosed[0]).toBe(10);
    const drawn = 500_000_000 - store.amount(0, Nutrient.PREY);
    expect(Math.abs(drawn / 10 - 118_137)).toBeLessThan(118);
    // larval sugar is drawn too, in the numbers-file amount per worker (59.1 ug), and never gates
    expect(sp.brood.larvaSugarPerWorkerNg).toBe(59_068);
  });

  it('without protein larvae stall, progress stops and nobody pupates', () => {
    const c = colonyOf(variant({ eggs: 0, larvae: 6, pupae: 0, events: [removeQueen(1)] }));
    const L = handles(c).ledger;
    handles(c).brood.selfCannibalism = false;
    handles(c).colonySystem.famineInColonyPhase = false; // no cannibalism either
    run(c, 2.5 * DAY, { prey: () => false });
    expect(L.eclosed[0]).toBe(0);
    const cols = c.sim.world.ants.cols;
    const a = c.sim.world.ants;
    for (let i = 0; i < a.hwm; i++)
      if (cols.kind[i] === Kind.BROOD && cols.broodStage[i] === 1)
        expect(cols.taskTimer[i]).toBeGreaterThanOrEqual(sp.brood.larvaStallLimitTicks);
  });
});

describe('famine cannibalism (ADR-008 c.5)', () => {
  const famine = () => {
    const c = colonyOf(variant({ eggs: 10, larvae: 6, pupae: 3, events: [removeQueen(1)] }));
    c.sim.step();
    const a = c.sim.world.ants;
    const cols = a.cols;
    const { stores, brood } = handles(c);
    stores.withdraw(0, Nutrient.PREY, stores.amount(0, Nutrient.PREY));
    const larvae: number[] = [];
    const eggs: number[] = [];
    const pupae: number[] = [];
    for (let i = 0; i < a.hwm; i++) {
      if (cols.kind[i] !== Kind.BROOD) continue;
      (cols.broodStage[i] === 0 ? eggs : cols.broodStage[i] === 1 ? larvae : pupae).push(i);
    }
    // progress runs against the slot order, so "lowest progress first" is the highest slot
    larvae.forEach((i, k) => {
      cols.broodProgress[i] = 60_000 - k * 1000;
      cols.broodFed[i] = 40_000;
      cols.taskTimer[i] = sp.brood.larvaStallLimitTicks;
    });
    return { c, a, cols, stores, brood, eggs, larvae, pupae };
  };
  const eaten = (cols: ReturnType<typeof famine>['cols'], slots: number[]): number[] =>
    slots.filter((i) => ((cols.flags[i] as number) & Flag.DYING) !== 0);

  it('eats up to four eggs first (lowest slot first) and returns half of the egg protein', () => {
    const { c, cols, stores, brood, eggs } = famine();
    const tick = c.sim.nextTick;
    expect(brood.famineCannibalism(0, tick)).toBe(4);
    expect(eaten(cols, eggs)).toEqual(eggs.slice(0, 4));
    for (const i of eggs.slice(0, 4)) expect(cols.deathCause[i]).toBe(DeathCause.CANNIBALISED);
    expect(stores.amount(0, Nutrient.PREY)).toBe(4 * ((sp.queen.proteinPerEggNg * 128) >> 8));
  });

  it('then the youngest larvae (lowest progress), returning half of what they were fed; never pupae', () => {
    const { c, cols, stores, brood, eggs, larvae, pupae } = famine();
    const tick = c.sim.nextTick;
    const take = (): number => {
      stores.withdraw(0, Nutrient.PREY, stores.amount(0, Nutrient.PREY));
      return brood.famineCannibalism(0, tick);
    };
    expect(take()).toBe(4); // eggs 0-3
    expect(take()).toBe(4); // eggs 4-7
    expect(take()).toBe(4); // eggs 8-9, then two larvae
    expect(eaten(cols, eggs)).toEqual(eggs);
    expect(eaten(cols, larvae)).toEqual([larvae[5], larvae[4]].sort((x, y) => x! - y!));
    expect(stores.amount(0, Nutrient.PREY)).toBe(
      2 * ((sp.queen.proteinPerEggNg * 128) >> 8) + 2 * 20_000,
    );
    expect(take()).toBe(4); // the last four larvae
    expect(eaten(cols, larvae)).toEqual(larvae);
    expect(take()).toBe(0);
    expect(eaten(cols, pupae)).toEqual([]);
  });

  it('does not start while the store holds protein or while no larva is stalled', () => {
    const f = famine();
    const tick = f.c.sim.nextTick;
    f.stores.depositNutrient(0, Nutrient.PREY, 15_001); // one portion and a little: no famine (D2.2 c)
    expect(f.brood.famineCannibalism(0, tick)).toBe(0);
    const g = famine();
    for (const i of g.larvae) g.cols.taskTimer[i] = 0;
    expect(g.brood.famineCannibalism(0, g.c.sim.nextTick)).toBe(0);
  });

  it('ends when no brood is left and the store holds a portion, so the queen is fed again', () => {
    const f = famine();
    const L = handles(f.c).ledger;
    L.famine[0] = 1;
    for (const i of [...f.larvae, ...f.eggs, ...f.pupae]) f.cols.flags[i] = 0; // no brood alive
    f.stores.depositNutrient(0, Nutrient.PREY, 30_000);
    f.brood.updateFamine(0);
    expect(L.famine[0]).toBe(0);
    // with brood alive the old rule stands: 30 ug is less than 20 portions
    const g = famine();
    handles(g.c).ledger.famine[0] = 1;
    g.stores.depositNutrient(0, Nutrient.PREY, 30_000);
    g.brood.updateFamine(0);
    expect(handles(g.c).ledger.famine[0]).toBe(1);
  });

  it('runs by itself in the brood system under a protein famine, and the ledger counts it', () => {
    const c = colonyOf(variant({ eggs: 10, larvae: 6, pupae: 0, events: [removeQueen(1)] }));
    const L = handles(c).ledger;
    run(c, 1.5 * DAY, { prey: () => false });
    expect(L.cannibalised[0]).toBeGreaterThan(0);
  });
});

describe('caste hook and the nurse feeding hook', () => {
  it('L. niger has one caste: the minor worker index', () => {
    expect(chooseCaste(sp, 76_712, 1000, 0)).toBe(0);
  });

  it('a nurse can feed a larva through feedLarva once direct feeding is off', () => {
    const c = colonyOf(variant({ eggs: 0, larvae: 2, pupae: 0, events: [removeQueen(1)] }));
    c.sim.step();
    const { brood, stores } = handles(c);
    brood.directFeeding = false;
    stores.depositNutrient(0, Nutrient.PREY, 1_000_000);
    const l = firstSlot(c, Kind.BROOD, 1);
    const cols = c.sim.world.ants.cols;
    cols.broodFed[l] = 0;
    expect(brood.hungry(l)).toBe(true);
    const before = stores.amount(0, Nutrient.PREY);
    run(c, 100, { prey: () => false });
    expect(stores.amount(0, Nutrient.PREY)).toBe(before); // nobody draws on its own
    expect(brood.feedLarva(l, 10_000, 5_000)).toBe(10_000);
    expect(cols.broodFed[l]).toBe(10_000);
    expect(cols.crop[l]).toBe(5_000);
    expect(brood.feedLarva(l, 1_000_000, 0)).toBe(sp.brood.proteinPerWorkerNg - 10_000); // capped at need
    expect(brood.hungry(l)).toBe(false);
  });
});

describe('determinism', () => {
  const hashAfter = (seed: number, ticks: number): string => {
    const c = colonyOf(variant({ events: [removeQueen(4 * DAY)] }), seed);
    run(c, ticks);
    const l = c.sim.hash();
    return `${l[0]! >>> 0}:${l[1]! >>> 0}`;
  };
  it('the same seed gives the same hash ten times, another seed another hash', () => {
    const first = hashAfter(5, 8000);
    for (let k = 0; k < 9; k++) expect(hashAfter(5, 8000)).toBe(first);
    expect(hashAfter(6, 8000)).not.toBe(first);
  });
});
