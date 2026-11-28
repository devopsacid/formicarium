import { describe, expect, it, vi } from 'vitest';
import { DeathCause } from '@formicarium/protocol';
import { CorpseState } from './death.ts';
import { EventKind, Nutrient } from './runtime/index.ts';
import { Carried } from './tasks.ts';
import { Flag, Kind } from './store.ts';
import { DAY, colonyOf, hashOf, run, slotsOf, variant, workersOf } from './nest-test-util.ts';

vi.setConfig({ testTimeout: 120_000 });

const quiet = (workers = 4) => {
  const c = colonyOf(variant({ workers, eggs: 0, larvae: 0, pupae: 0, piles: false }));
  c.tasks!.allocationEnabled = false;
  return c;
};

describe('die(i, cause): adults become corpses in place', () => {
  it('turns a worker into a corpse and counts the cause for its colony', () => {
    const c = quiet();
    const d = c.death!;
    const cols = c.sim.world.ants.cols;
    const [w] = workersOf(c);
    const tick = c.sim.nextTick;
    expect(d.die(w!, DeathCause.STARVATION)).toBe(true);
    expect(cols.kind[w!]).toBe(Kind.CORPSE);
    expect(cols.deathCause[w!]).toBe(DeathCause.STARVATION);
    expect(cols.deathTick[w!]).toBe(tick);
    expect(cols.speed[w!]).toBe(0);
    expect(cols.taskState[w!]).toBe(CorpseState.FRESH);
    expect(d.counters.adultCum[DeathCause.STARVATION]).toBe(1);
    expect(d.counters.adultDeaths(0)).toBe(1);
    expect(d.counters.brood(0)).toBe(0);
    // already a corpse: no second death, no second count
    expect(d.die(w!, DeathCause.AGE)).toBe(false);
    expect(d.counters.adultDeaths(0)).toBe(1);
  });

  it('counts a lost carried load and a lost crop as food lost in deaths', () => {
    const c = quiet();
    const cols = c.sim.world.ants.cols;
    const [w] = workersOf(c);
    cols.carriedType[w!] = Carried.PREY_PORTION;
    cols.carriedAmount[w!] = 7_000;
    cols.crop[w!] = 3_000;
    cols.reserve[w!] = 2_000;
    c.death!.die(w!, DeathCause.COMBAT);
    expect(cols.carriedType[w!]).toBe(Carried.NONE);
    expect(cols.crop[w!]).toBe(0);
    expect(c.death!.counters.foodLostNg[0]).toBe(12_000);
  });

  it('counts a starvation death on the surface separately', () => {
    const c = quiet();
    const cols = c.sim.world.ants.cols;
    const [a, b] = workersOf(c);
    cols.layer[a!] = 0;
    c.death!.die(a!, DeathCause.STARVATION);
    c.death!.die(b!, DeathCause.STARVATION);
    expect(c.death!.counters.starveSurfaceCum[0]).toBe(1);
    expect(c.death!.counters.adultCum[DeathCause.STARVATION]).toBe(2);
  });

  it('kills brood outright (no corpse) and counts it as brood', () => {
    const c = colonyOf(variant({ workers: 1, eggs: 2, larvae: 2, pupae: 1, piles: false }));
    c.tasks!.allocationEnabled = false;
    const [b] = slotsOf(c, Kind.BROOD);
    expect(c.death!.die(b!, DeathCause.CANNIBALISED)).toBe(true);
    expect(c.death!.counters.brood(0)).toBe(1);
    expect(c.death!.counters.adultDeaths(0)).toBe(0);
    c.sim.step();
    expect(slotsOf(c, Kind.BROOD)).toHaveLength(4);
    expect(slotsOf(c, Kind.CORPSE)).toHaveLength(0);
  });

  it('physiology deaths (starvation, outside hazard) go through die()', () => {
    const c = quiet();
    const cols = c.sim.world.ants.cols;
    const [w] = workersOf(c);
    cols.crop[w!] = 0;
    cols.reserve[w!] = 1;
    run(c, 30);
    expect(cols.kind[w!]).toBe(Kind.CORPSE);
    expect(c.death!.counters.adultCum[DeathCause.STARVATION]).toBe(1);
  });
});

describe('corpse cue and decay (ADR-008 f.3)', () => {
  it('a nest corpse becomes cue-active after 60 s, not before', () => {
    const c = quiet();
    const cols = c.sim.world.ants.cols;
    const [w] = workersOf(c);
    const died = c.sim.nextTick;
    c.death!.die(w!, DeathCause.OUTSIDE);
    run(c, 590);
    expect(cols.taskState[w!]).toBe(CorpseState.FRESH);
    run(c, 30); // the corpse is visited once per 10 ticks
    expect(c.sim.nextTick - died).toBeGreaterThan(600);
    expect(cols.taskState[w!]).toBe(CorpseState.CUE);
  });

  it('a corpse on the surface never becomes a cue', () => {
    const c = quiet();
    const cols = c.sim.world.ants.cols;
    const [w] = workersOf(c);
    cols.layer[w!] = 0;
    c.death!.die(w!, DeathCause.OUTSIDE);
    run(c, 800);
    expect(cols.taskState[w!]).toBe(CorpseState.FRESH);
  });

  it('every corpse is freed after two game days', () => {
    const c = quiet();
    const [w] = workersOf(c);
    const cols = c.sim.world.ants.cols;
    c.death!.die(w!, DeathCause.AGE);
    run(c, 2 * DAY - 20);
    expect(cols.kind[w!]).toBe(Kind.CORPSE);
    run(c, 40);
    expect(cols.kind[w!]).toBe(Kind.NONE);
  });
});

describe('counters', () => {
  it('roll the current game day into the previous one at the day boundary', () => {
    const c = quiet();
    const [a, b] = workersOf(c);
    c.death!.die(a!, DeathCause.AGE);
    run(c, DAY - 5);
    c.death!.die(b!, DeathCause.OUTSIDE);
    const k = c.death!.counters;
    expect(k.adultDay[DeathCause.AGE]).toBe(1);
    run(c, 10); // across tick 7199
    expect(k.adultPrev[DeathCause.AGE]).toBe(1);
    expect(k.adultPrev[DeathCause.OUTSIDE]).toBe(1);
    expect(k.adultDay[DeathCause.AGE]).toBe(0);
    expect(k.adultCum[DeathCause.AGE]).toBe(1);
  });

  it('are part of the state hash', () => {
    const a = quiet();
    const b = quiet();
    expect(hashOf(a)).toBe(hashOf(b));
    a.death!.counters.adultCum[DeathCause.AGE] = 5;
    expect(hashOf(a)).not.toBe(hashOf(b));
  });
});

describe('queen removal event', () => {
  it('leaves her corpse with cause REMOVED', () => {
    const v = variant({ workers: 2, eggs: 0, larvae: 0, pupae: 0, piles: false });
    const rt = {
      ...v,
      scenario: {
        ...v.scenario,
        events: [
          {
            kind: EventKind.REMOVE_QUEEN,
            atTick: 20,
            whenWorkersAtLeast: 0,
            colony: 0,
            nutrient: Nutrient.SUGAR,
            pile: null,
          },
        ],
      },
    };
    const c = colonyOf(rt);
    c.tasks!.allocationEnabled = false;
    const [q] = slotsOf(c, Kind.QUEEN);
    run(c, 30);
    const cols = c.sim.world.ants.cols;
    expect(cols.kind[q!]).toBe(Kind.CORPSE);
    expect(cols.deathCause[q!]).toBe(DeathCause.REMOVED);
    expect(((cols.flags[q!] as number) & Flag.ALIVE) !== 0).toBe(true);
    expect(c.death!.counters.adultCum[DeathCause.REMOVED]).toBe(1);
  });
});
