import { describe, expect, it, vi } from 'vitest';
import { ColonyFlag, DeathCause, QueenState, readColonyPanel } from '@formicarium/protocol';
import { writeAggregates } from './aggregates.ts';
import { Census, FallbackDeaths } from './colony.ts';
import {
  DAY,
  colonyOf,
  cutPrey,
  handles,
  removeQueen,
  run,
  variant,
} from './colony-test-util.ts';
import { hex16 } from './hash.ts';
import { becomeCorpse } from './physiology.ts';
import type { Colony } from './scenario.ts';
import { Flag, Kind } from './store.ts';

vi.setConfig({ testTimeout: 120_000 });

const hashOf = (c: Colony): string => {
  const l = c.sim.hash();
  return hex16(l[0] as number, l[1] as number);
};
const panel = (c: Colony) => {
  const out = new Int32Array(217);
  writeAggregates(c, out);
  return readColonyPanel(out);
};

/** Entity counts by scanning the store, independent of the census. */
function scan(c: Colony) {
  const a = c.sim.world.ants;
  const cols = a.cols;
  const n = { workers: 0, queens: 0, eggs: 0, larvae: 0, pupae: 0, corpses: 0, outside: 0 };
  for (let i = 0; i < a.hwm; i++) {
    if (((cols.flags[i] as number) & (Flag.ALIVE | Flag.DYING)) !== Flag.ALIVE) continue;
    const k = cols.kind[i];
    if (k === Kind.WORKER) {
      n.workers++;
      if (cols.layer[i] === 0) n.outside++;
    } else if (k === Kind.QUEEN) n.queens++;
    else if (k === Kind.CORPSE) n.corpses++;
    else if (k === Kind.BROOD) {
      const s = cols.broodStage[i];
      if (s === 0) n.eggs++;
      else if (s === 1) n.larvae++;
      else n.pupae++;
    }
  }
  return n;
}

describe('census (colony phase, every 10 ticks)', () => {
  it('the sums equal the entity counts at a window close', () => {
    const c = colonyOf(variant({ workers: 40, eggs: 12, larvae: 9, pupae: 7 }));
    run(c, 1200);
    expect(c.sim.nextTick % 10).toBe(0); // a window closed on the last tick
    const k = handles(c).book;
    const s = scan(c);
    const g = (key: number): number => k.census[key] as number;
    expect(g(Census.WORKERS)).toBe(s.workers);
    expect(g(Census.QUEENS)).toBe(s.queens);
    expect(g(Census.EGGS)).toBe(s.eggs);
    expect(g(Census.LARVAE)).toBe(s.larvae);
    expect(g(Census.PUPAE)).toBe(s.pupae);
    expect(g(Census.CORPSES)).toBe(s.corpses);
    expect(g(Census.WORKERS_OUTSIDE)).toBe(s.outside);
    let tasks = 0;
    for (let t = 0; t < 8; t++) tasks += g(Census.TASK_FIRST + t);
    expect(tasks).toBe(s.workers);
    let deciles = 0;
    for (let d = 0; d < 10; d++) deciles += g(Census.DECILE_FIRST + d);
    expect(deciles).toBe(s.workers);
    let bands = 0;
    for (let b = 0; b < 4; b++) bands += g(Census.BAND_FIRST + b);
    expect(bands).toBe(s.workers);
    expect(s.workers).toBeGreaterThanOrEqual(40);
  });

  it('is not recounted between window closes', () => {
    const c = colonyOf(variant({ workers: 20 }));
    run(c, 100);
    const k = handles(c).book;
    const before = k.census.slice();
    c.sim.world.ants.cols.layer[1] = 0; // changes the outside count, not seen until the close
    run(c, 5);
    expect(Array.from(k.census)).toEqual(Array.from(before));
  });
});

describe('game-day windows', () => {
  it('roll over at 7,200 ticks: previous-day laid and born, and cumulative words', () => {
    const c = colonyOf(variant({ workers: 30, eggs: 10, larvae: 10, pupae: 10 }));
    const L = handles(c).ledger;
    run(c, DAY - 1);
    expect(panel(c).prevDay.eggsLaid).toBe(0);
    const laid1 = L.eggsLaid[0] as number;
    const born1 = L.eclosed[0] as number;
    run(c, 1);
    expect(c.sim.nextTick).toBe(DAY);
    let p = panel(c);
    expect(p.gameDay).toBe(1);
    expect(p.prevDay.eggsLaid).toBe(L.eggsLaid[0]);
    expect(p.prevDay.eclosed).toBe(L.eclosed[0]);
    expect(p.prevDay.eggsLaid).toBeGreaterThanOrEqual(laid1);
    expect(born1).toBeGreaterThan(0);
    const laidAtDay1 = L.eggsLaid[0] as number;
    const bornAtDay1 = L.eclosed[0] as number;
    run(c, DAY);
    p = panel(c);
    expect(p.gameDay).toBe(2);
    expect(p.eggsLaidCum).toBe(L.eggsLaid[0]);
    expect(p.prevDay.eggsLaid).toBe((L.eggsLaid[0] as number) - laidAtDay1);
    expect(p.prevDay.eclosed).toBe((L.eclosed[0] as number) - bornAtDay1);
  });

  it('death windows roll with the day too (fallback counters)', () => {
    const c = colonyOf(variant({ workers: 20 }));
    run(c, 100);
    const cols = c.sim.world.ants.cols;
    const w = firstOf(c, Kind.WORKER);
    becomeCorpse(cols, w, DeathCause.AGE, c.sim.nextTick);
    run(c, DAY);
    const p = panel(c);
    expect(p.deathsCum[DeathCause.AGE]).toBe(1);
    expect(p.adultDeathsCum).toBe(1);
    expect(p.prevDay.adultDeaths).toBe(1);
    expect(p.prevDayDeaths[DeathCause.AGE]).toBe(1);
  });
});

function firstOf(c: Colony, kind: number): number {
  const a = c.sim.world.ants;
  for (let i = 0; i < a.hwm; i++)
    if (a.cols.kind[i] === kind && ((a.cols.flags[i] as number) & Flag.ALIVE) !== 0) return i;
  throw new Error('none');
}

describe('death counters (interface until the death system of S2-C is wired)', () => {
  it('a starvation corpse on the surface counts as adult starvation and surface starvation', () => {
    const c = colonyOf(variant({ workers: 20 }));
    run(c, 100);
    const cols = c.sim.world.ants.cols;
    const w = firstOf(c, Kind.WORKER);
    cols.layer[w] = 0;
    becomeCorpse(cols, w, DeathCause.STARVATION, c.sim.nextTick);
    run(c, 10);
    const p = panel(c);
    expect(p.deathsCum[DeathCause.STARVATION]).toBe(1);
    expect(p.starveDeathsSurfaceCum).toBe(1);
    expect(p.adultDeathsCum).toBe(1);
  });

  it('is counted once however long the corpse lies there', () => {
    const c = colonyOf(variant({ workers: 20 }));
    run(c, 100);
    const cols = c.sim.world.ants.cols;
    becomeCorpse(cols, firstOf(c, Kind.WORKER), DeathCause.AGE, c.sim.nextTick);
    run(c, 300);
    expect(panel(c).deathsCum[DeathCause.AGE]).toBe(1);
  });

  it('famine cannibalism counts brood deaths by cause CANNIBALISED', () => {
    const c = famineColony();
    const p = panel(c);
    expect(handles(c).ledger.cannibalised[0]).toBeGreaterThan(0);
    expect(p.deathsCum[DeathCause.CANNIBALISED]).toBe(handles(c).ledger.cannibalised[0]);
    expect(p.broodDeathsCum).toBe(p.deathsCum[DeathCause.CANNIBALISED]);
  });

  it('FallbackDeaths implements the shape of the S2-C counters', () => {
    const d = new FallbackDeaths(2);
    d.recordAdult(1, DeathCause.AGE, false);
    d.recordBrood(1, DeathCause.CANNIBALISED);
    expect(d.adultCum[1 * 16 + DeathCause.AGE]).toBe(1);
    expect(d.broodCum[1 * 16 + DeathCause.CANNIBALISED]).toBe(1);
    d.rollDay();
    expect(d.adultPrev[1 * 16 + DeathCause.AGE]).toBe(1);
    expect(d.adultDay[1 * 16 + DeathCause.AGE]).toBe(0);
  });
});

function famineColony(selfCannibalism = false): Colony {
  const c = colonyOf(variant({ eggs: 10, larvae: 8, pupae: 3, events: [cutPrey(2000)] }));
  if (selfCannibalism) {
    handles(c).brood.selfCannibalism = true;
    handles(c).colonySystem.famineInColonyPhase = false;
  }
  run(c, 2.5 * DAY, { prey: (t) => t < 2000 });
  return c;
}

describe('famine moved into the colony phase', () => {
  it('behaves exactly like the brood system running it itself', () => {
    const a = famineColony(false);
    const b = famineColony(true);
    expect(handles(a).ledger.cannibalised[0]).toBeGreaterThan(0);
    expect(handles(a).brood.selfCannibalism).toBe(false);
    expect(hashOf(a)).toBe(hashOf(b));
  });
});

describe('orphan flag (Q4)', () => {
  it('is set 3,000 ticks after the queen is found gone, not before', () => {
    const c = colonyOf(variant({ workers: 30, events: [removeQueen(1000)] }));
    run(c, 1000);
    expect(panel(c).flags & ColonyFlag.QUEEN_ALIVE).toBe(ColonyFlag.QUEEN_ALIVE);
    expect(panel(c).flags & ColonyFlag.QUEEN_ABSENT).toBe(0);
    run(c, 2000);
    let p = panel(c);
    expect(p.queen.state).toBe(QueenState.DEAD);
    expect(p.flags & ColonyFlag.QUEEN_ALIVE).toBe(0);
    expect(p.flags & ColonyFlag.QUEEN_ABSENT).toBe(0);
    run(c, 1100);
    p = panel(c);
    expect(p.flags & ColonyFlag.QUEEN_ABSENT).toBe(ColonyFlag.QUEEN_ABSENT);
    expect(p.flags & ColonyFlag.LIVING_MODEL).toBe(ColonyFlag.LIVING_MODEL);
  });
});

describe('determinism and hash', () => {
  it('two runs of one seed agree, another seed differs', () => {
    const go = (seed: number): string => {
      const c = colonyOf(variant({ workers: 30 }), seed);
      run(c, 3000);
      return hashOf(c);
    };
    expect(go(1)).toBe(go(1));
    expect(go(1)).not.toBe(go(2));
  });

  it('the COLONY section covers the census, the windows, the ledger and the load counters', () => {
    const c = colonyOf(variant({ workers: 30 }));
    run(c, 1200);
    const base = hashOf(c);
    const k = handles(c).book;
    const L = handles(c).ledger;
    const bump = (a: { [i: number]: number }, i: number): void => {
      a[i] = (a[i] as number) + 1;
      expect(hashOf(c)).not.toBe(base);
      a[i] = (a[i] as number) - 1;
      expect(hashOf(c)).toBe(base);
    };
    bump(k.census, 0);
    bump(k.census, k.census.length - 1);
    bump(k.dayLaid0, 0);
    bump(k.dayEclosed0, 0);
    bump(k.prevLaid, 0);
    bump(k.prevEclosed, 0);
    bump(L.acc, 0);
    bump(L.famine, 0);
    bump(L.queenLostTick, 0);
    bump(L.eggsLaid, 0);
    bump(L.cannibalised, 0);
    bump(handles(c).stores.loads, 0);
    bump(handles(c).stores.loads, 1);
    const f = handles(c).book.deaths as FallbackDeaths;
    bump(f.adultCum, 3);
    bump(f.broodPrev, 9);
  });
});
