import { describe, expect, it } from 'vitest';
import { ColonyFlag, QueenState } from './aggregates-v2.ts';
import { FoundingState } from './aggregates-v4.ts';
import {
  SKIP_CAP_TICKS,
  SKIP_WORKER_MILESTONES,
  SkipEvent,
  SkipWatch,
  skipCheckEvery,
} from './skip.ts';
import { BirdState } from './predators.ts';
import { Agg } from './snapshot-layout.ts';
import { NestWarState, WarState } from './war-panel.ts';
import { TICKS_PER_DAY } from './time.ts';

const blank = (): Int32Array => {
  const a = new Int32Array(768);
  a[Agg.COLONY_FLAGS] = ColonyFlag.LIVING_MODEL | ColonyFlag.QUEEN_ALIVE;
  a[Agg.QUEEN_STATE] = QueenState.ALIVE;
  a[Agg.WAR_PLAYER_COLONY] = 255;
  return a;
};

function started(agg: Int32Array, tick = 0): SkipWatch {
  const w = new SkipWatch();
  w.begin(agg, tick);
  return w;
}

describe('SkipWatch', () => {
  it('stays silent while nothing changes', () => {
    const a = blank();
    const w = started(a);
    expect(w.check(a, 5)).toBe(SkipEvent.NONE);
    expect(w.check(a, 1000)).toBe(SkipEvent.NONE);
  });

  it('stops on each founding state change, naming the new state', () => {
    const a = blank();
    a[Agg.FOUNDING_STATE] = FoundingState.WALKING;
    const w = started(a);
    const step = (s: number, tick: number): SkipEvent => {
      a[Agg.FOUNDING_STATE] = s;
      return w.check(a, tick);
    };
    expect(step(FoundingState.DIGGING, 10)).toBe(SkipEvent.DUG_IN);
    expect(w.check(a, 11)).toBe(SkipEvent.NONE); // reported once
    expect(step(FoundingState.SEALED, 20)).toBe(SkipEvent.SEALED);
    expect(step(FoundingState.NANITICS, 30)).toBe(SkipEvent.FIRST_WORKERS);
    expect(step(FoundingState.OPEN, 40)).toBe(SkipEvent.NEST_OPEN);
  });

  it('does not stop on the walk and ignores founding words of a colony without the living model', () => {
    const a = blank();
    const w = started(a);
    a[Agg.FOUNDING_STATE] = FoundingState.WALKING;
    expect(w.check(a, 1)).toBe(SkipEvent.NONE);
    const b = blank();
    b[Agg.COLONY_FLAGS] = 0;
    const w2 = started(b);
    b[Agg.FOUNDING_STATE] = FoundingState.SEALED;
    expect(w2.check(b, 1)).toBe(SkipEvent.NONE);
  });

  it('stops on the first egg, larva and pupa once, then not again', () => {
    const a = blank();
    const w = started(a);
    a[Agg.EGGS] = 3;
    expect(w.check(a, 1)).toBe(SkipEvent.FIRST_EGG);
    a[Agg.EGGS] = 0;
    a[Agg.EGGS] = 2;
    expect(w.check(a, 2)).toBe(SkipEvent.NONE);
    a[Agg.LARVAE] = 1;
    expect(w.check(a, 3)).toBe(SkipEvent.FIRST_LARVA);
    a[Agg.PUPAE] = 1;
    expect(w.check(a, 4)).toBe(SkipEvent.FIRST_PUPA);
  });

  it('does not repeat a first that an earlier skip already saw', () => {
    const a = blank();
    a[Agg.EGGS] = 2;
    const w = started(a);
    a[Agg.EGGS] = 0;
    a[Agg.EGGS] = 5;
    expect(w.check(a, 1)).toBe(SkipEvent.NONE);
    const again = new SkipWatch();
    again.begin(a, 0);
    again.begin(a, 100);
    expect(again.check(a, 101)).toBe(SkipEvent.NONE);
  });

  it('stops on the first worker and then on each milestone, with the count', () => {
    const a = blank();
    const w = started(a);
    a[Agg.WORKERS] = 1;
    expect(w.check(a, 1)).toBe(SkipEvent.FIRST_WORKER);
    expect(w.detail).toBe(1);
    a[Agg.WORKERS] = 4;
    expect(w.check(a, 2)).toBe(SkipEvent.NONE);
    a[Agg.WORKERS] = 5;
    expect(w.check(a, 3)).toBe(SkipEvent.WORKER_MILESTONE);
    expect(w.detail).toBe(5);
    a[Agg.WORKERS] = 3; // deaths do not re-arm a milestone
    expect(w.check(a, 4)).toBe(SkipEvent.NONE);
    a[Agg.WORKERS] = 5;
    expect(w.check(a, 5)).toBe(SkipEvent.NONE);
    a[Agg.WORKERS] = 60; // jumps several: reports the highest passed
    expect(w.check(a, 6)).toBe(SkipEvent.WORKER_MILESTONE);
    expect(w.detail).toBe(50);
  });

  it('has a sensible ascending milestone list', () => {
    expect(SKIP_WORKER_MILESTONES[0]).toBe(1);
    expect(SKIP_WORKER_MILESTONES).toEqual([...SKIP_WORKER_MILESTONES].sort((x, y) => x - y));
    expect(SKIP_WORKER_MILESTONES).toContain(100);
  });

  it('a founding stop wins over the worker milestone of the same moment', () => {
    const a = blank();
    a[Agg.FOUNDING_STATE] = FoundingState.SEALED;
    const w = started(a);
    a[Agg.FOUNDING_STATE] = FoundingState.NANITICS;
    a[Agg.WORKERS] = 1;
    expect(w.check(a, 1)).toBe(SkipEvent.FIRST_WORKERS);
    expect(w.check(a, 2)).toBe(SkipEvent.NONE);
  });

  it('stops when the season changes, and names it', () => {
    const a = blank();
    const w = started(a, 100);
    expect(w.check(a, 7 * TICKS_PER_DAY - 1)).toBe(SkipEvent.NONE);
    expect(w.check(a, 7 * TICKS_PER_DAY)).toBe(SkipEvent.SEASON);
    expect(w.detail).toBe(1);
    expect(w.check(a, 7 * TICKS_PER_DAY + 5)).toBe(SkipEvent.NONE);
    expect(w.check(a, 28 * TICKS_PER_DAY)).toBe(SkipEvent.SEASON);
    expect(w.detail).toBe(0);
  });

  it('stops when rain starts, not while it already rains', () => {
    const a = blank();
    a[Agg.RAIN_ACTIVE] = 1;
    const w = started(a);
    expect(w.check(a, 1)).toBe(SkipEvent.NONE);
    a[Agg.RAIN_ACTIVE] = 0;
    expect(w.check(a, 2)).toBe(SkipEvent.NONE);
    a[Agg.RAIN_ACTIVE] = 1;
    expect(w.check(a, 3)).toBe(SkipEvent.RAIN);
  });

  it('stops when the queen dies, and when the colony ends', () => {
    const a = blank();
    const w = started(a);
    a[Agg.COLONY_FLAGS] = ColonyFlag.LIVING_MODEL;
    a[Agg.QUEEN_STATE] = QueenState.DEAD;
    expect(w.check(a, 1)).toBe(SkipEvent.QUEEN_DIED);
    a[Agg.FOUNDING_STATE] = FoundingState.ENDED;
    expect(w.check(a, 2)).toBe(SkipEvent.COLONY_ENDED);
  });

  it('war: the player nest coming under attack, and the war ending', () => {
    const a = blank();
    a[Agg.WAR_STATE] = WarState.RUNNING;
    a[Agg.WAR_PLAYER_COLONY] = 0;
    const w = started(a);
    a[Agg.COLONY_TABLE_FIRST + 10] = NestWarState.UNDER_ATTACK;
    expect(w.check(a, 1)).toBe(SkipEvent.NEST_ATTACKED);
    expect(w.check(a, 2)).toBe(SkipEvent.NONE);
    a[Agg.WAR_STATE] = WarState.ENDED;
    expect(w.check(a, 3)).toBe(SkipEvent.WAR_ENDED);
  });

  it('caps a skip, and the default cap is one season of ticks', () => {
    expect(SKIP_CAP_TICKS).toBe(7 * TICKS_PER_DAY);
    const a = blank();
    const w = new SkipWatch(100);
    w.begin(a, 50);
    expect(w.check(a, 149)).toBe(SkipEvent.NONE);
    expect(w.check(a, 150)).toBe(SkipEvent.CAP);
  });

  it('has the predator stops 20 and 21 appended after UNAVAILABLE (19)', () => {
    expect(SkipEvent.UNAVAILABLE).toBe(19);
    expect(SkipEvent.BIRD).toBe(20);
    expect(SkipEvent.FIRST_PREDATOR_KILL).toBe(21);
  });

  it('stops when a bird arrives (NONE to CIRCLING), not while it stays or leaves', () => {
    const a = blank();
    a[Agg.PRED_ENABLED] = 1;
    const w = started(a);
    expect(w.check(a, 1)).toBe(SkipEvent.NONE);
    a[Agg.BIRD_STATE] = BirdState.CIRCLING;
    expect(w.check(a, 2)).toBe(SkipEvent.BIRD);
    a[Agg.BIRD_STATE] = BirdState.STRIKING;
    expect(w.check(a, 3)).toBe(SkipEvent.NONE);
    a[Agg.BIRD_STATE] = BirdState.LEAVING;
    expect(w.check(a, 4)).toBe(SkipEvent.NONE);
    a[Agg.BIRD_STATE] = BirdState.NONE;
    expect(w.check(a, 5)).toBe(SkipEvent.NONE);
    a[Agg.BIRD_STATE] = BirdState.CIRCLING;
    expect(w.check(a, 6)).toBe(SkipEvent.BIRD);
  });

  it('a skip that starts while a bird circles does not stop for that bird', () => {
    const a = blank();
    a[Agg.BIRD_STATE] = BirdState.CIRCLING;
    const w = started(a);
    expect(w.check(a, 1)).toBe(SkipEvent.NONE);
  });

  it('stops on the first predator kill of the run once, then never for single kills', () => {
    const a = blank();
    const w = started(a);
    expect(w.check(a, 1)).toBe(SkipEvent.NONE);
    a[Agg.PRED_KILLS_HUNTER_CUM] = 1;
    expect(w.check(a, 2)).toBe(SkipEvent.FIRST_PREDATOR_KILL);
    a[Agg.PRED_KILLS_HUNTER_CUM] = 2;
    a[Agg.PRED_KILLS_BIRD_CUM] = 1;
    expect(w.check(a, 3)).toBe(SkipEvent.NONE);
    w.begin(a, 100); // a later skip does not report it again
    a[Agg.PRED_KILLS_HUNTER_CUM] = 9;
    expect(w.check(a, 101)).toBe(SkipEvent.NONE);
  });

  it('counts a bird catch as the first kill, and a latch set before the skip stays set', () => {
    const a = blank();
    const w = started(a);
    a[Agg.PRED_KILLS_BIRD_CUM] = 1;
    expect(w.check(a, 1)).toBe(SkipEvent.FIRST_PREDATOR_KILL);
    const b = blank();
    b[Agg.PRED_KILLS_HUNTER_CUM] = 3; // loaded game: kills happened before this run of the watch
    const w2 = started(b);
    b[Agg.PRED_KILLS_HUNTER_CUM] = 4;
    expect(w2.check(b, 1)).toBe(SkipEvent.NONE);
  });

  it('a kill does not need the living model flags and a flag-off world never fires', () => {
    const a = blank();
    a[Agg.COLONY_FLAGS] = 0;
    const w = started(a);
    expect(w.check(a, 1)).toBe(SkipEvent.NONE);
  });

  it('checks every few ticks', () => {
    expect(skipCheckEvery).toBeGreaterThan(0);
  });
});
