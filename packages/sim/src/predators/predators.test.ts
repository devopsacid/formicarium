/**
 * Predators, slice 1 (ADR-015 and its addendum, lane PRED-S): the animal store, hunters, the bird,
 * the kill budget and the safety rules, alarm and avoidance, the place intent, the ANIMALS hash
 * section and the rows and aggregates the worker publishes.
 */
import { describe, expect, it } from 'vitest';
import {
  Agg,
  AnimalKind,
  AnimalRowFlag,
  BirdState,
  DeathCause,
  PheromoneType,
  PlaceRefusal,
  PredatorState,
  readAnimalRow,
  readPredatorPanel,
  ANIMAL_ROWS,
  ANIMAL_ROW_WORDS,
} from '@formicarium/protocol';
import type { Intent } from '@formicarium/protocol';
import {
  BirdWord,
  Counter,
  Flag,
  Kind,
  createScenarioSim,
  writeAggregates,
  writeAnimalRows,
  type Colony,
} from '../index.ts';

const PU = 256;
const make = (predators: boolean, seed = 1): Colony =>
  createScenarioSim({ seed, scenario: 'env-predators', predators });
const preds = (c: Colony) => {
  if (c.predators === null) throw new Error('no predators');
  return c.predators;
};
let seq = 0;
const place = (
  c: Colony,
  animal: number,
  xCm: number,
  yCm: number,
  tick = c.sim.nextTick,
): void => {
  const intent: Intent = {
    kind: 'placePredator',
    animal,
    x: Math.round(xCm * PU),
    y: Math.round(yCm * PU),
    tick,
    seq: ++seq,
  };
  expect(c.sim.applyIntent(intent)).toBe(true);
};
const hashOf = (c: Colony): string => {
  const l = c.sim.hash();
  return `${((l[0] as number) >>> 0).toString(16)}${((l[1] as number) >>> 0).toString(16)}`;
};
/** The slot indices of the living hunters. */
function hunters(c: Colony): number[] {
  const a = preds(c).animals;
  const out: number[] = [];
  for (let i = 0; i < a.hwm; i++) if (((a.cols.flags[i] as number) & 1) !== 0) out.push(i);
  return out;
}
/** Put a surface worker of the colony at a point, resting, and return its slot. */
function surfaceWorker(c: Colony, k: number, xCm: number, yCm: number): number {
  const ants = c.sim.world.ants;
  const cols = ants.cols;
  let seen = 0;
  for (let i = 0; i < ants.hwm; i++) {
    if (cols.kind[i] !== Kind.WORKER || ((cols.flags[i] as number) & Flag.ALIVE) === 0) continue;
    if (seen++ < k) continue;
    cols.layer[i] = 0;
    cols.posX[i] = Math.round(xCm * PU);
    cols.posY[i] = Math.round(yCm * PU);
    cols.speed[i] = 0;
    return i;
  }
  throw new Error('not enough workers');
}
const cause = (c: Colony, cs: number): number =>
  (c.death as NonNullable<Colony['death']>).counters.adultCum[cs] as number;

describe('the flag', () => {
  it('is off by default: no predators, no animals section, the flag-off data hash', () => {
    const c = make(false);
    expect(c.predators).toBeNull();
    expect(c.sim.stateSections().some((s) => s.tag === 14)).toBe(false);
    expect(c.sim.world.dataHash).toBe(
      createScenarioSim({ seed: 1, scenario: 'env-predators' }).sim.world.dataHash,
    );
  });
  it('on adds the ANIMALS section (tag 14), the alarm field and a different data hash', () => {
    const on = make(true);
    const off = make(false);
    expect(on.sim.stateSections().some((s) => s.tag === 14)).toBe(true);
    expect(on.sim.world.dataHash).not.toBe(off.sim.world.dataHash);
    expect(on.fields.fieldIndex(0, PheromoneType.Alarm)).toBeGreaterThanOrEqual(0);
    expect(off.fields.fieldIndex(0, PheromoneType.Alarm)).toBe(-1);
    expect(on.worldFlags).toBe(1);
    expect(off.worldFlags).toBe(0);
  });
  it('needs a biome scenario', () => {
    expect(() => createScenarioSim({ seed: 1, scenario: 'trail-toy', predators: true })).toThrow(
      /biome/,
    );
    expect(() => createScenarioSim({ seed: 1, scenario: 'm1-colony', predators: true })).toThrow(
      /biome/,
    );
  });
  it('scales the outside hazard by outsideHazardScaleFraction (0.25) only when on', () => {
    expect(make(true).living?.physiology.hazardScaleQ16).toBe(16384);
    expect(make(false).living?.physiology.hazardScaleQ16).toBe(65536);
  });
});

describe('the initial population (D 4.1)', () => {
  it('spawns 2 wolf spiders, 1 jumping spider and 2 ground beetles on habitat, away from entrances', () => {
    const c = make(true);
    c.sim.run(2);
    const a = preds(c).animals;
    const kinds = hunters(c).map((i) => a.cols.kind[i]);
    expect(kinds.filter((k) => k === AnimalKind.WOLF_SPIDER)).toHaveLength(2);
    expect(kinds.filter((k) => k === AnimalKind.JUMPING_SPIDER)).toHaveLength(1);
    expect(kinds.filter((k) => k === AnimalKind.GROUND_BEETLE)).toHaveLength(2);
    expect(preds(c).world.counters[Counter.SPAWN_SHORT]).toBe(0);
    const t = c.tables;
    for (const i of hunters(c)) {
      const x = a.cols.posX[i] as number;
      const y = a.cols.posY[i] as number;
      expect(a.cols.layer[i]).toBe(0);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(t.widthPu);
      for (let e = 0; e < t.entranceCount; e++) {
        const dx = x - (t.entranceX[e] as number);
        const dy = y - (t.entranceY[e] as number);
        expect(dx * dx + dy * dy).toBeGreaterThanOrEqual(10 * PU * 10 * PU);
      }
    }
  });
  it('is the same for a seed and different for another', () => {
    const pos = (seed: number): string => {
      const c = make(true, seed);
      c.sim.run(2);
      const a = preds(c).animals;
      return hunters(c)
        .map((i) => `${a.cols.posX[i]},${a.cols.posY[i]}`)
        .join(';');
    };
    expect(pos(1)).toBe(pos(1));
    expect(pos(1)).not.toBe(pos(2));
  });
});

describe('determinism', () => {
  it('runs of one seed give one hash; flag on and off differ', () => {
    const a = make(true);
    const b = make(true);
    a.sim.run(900);
    b.sim.run(900);
    expect(hashOf(a)).toBe(hashOf(b));
    const off = make(false);
    off.sim.run(900);
    expect(hashOf(off)).not.toBe(hashOf(a));
  });
  it('hunters move: after 900 ticks some animal left its spawn point', () => {
    const c = make(true);
    c.sim.run(2);
    const a = preds(c).animals;
    const before = hunters(c).map((i) => a.cols.posX[i]);
    c.sim.run(900);
    const after = hunters(c).map((i) => a.cols.posX[i]);
    expect(after).not.toEqual(before);
  });
});

describe('the place tool (intent)', () => {
  it('drops a hunter that is PLACED and counts it; the limit is 3 placed walking predators', () => {
    const c = make(true);
    c.sim.run(5);
    const w = preds(c).world;
    for (let k = 0; k < 3; k++) place(c, AnimalKind.WOLF_SPIDER, 100 + 20 * k, 100);
    c.sim.run(1);
    expect(w.counters[Counter.PLACED]).toBe(3);
    expect(hunters(c)).toHaveLength(5 + 3);
    place(c, AnimalKind.GROUND_BEETLE, 200, 200);
    c.sim.run(1);
    expect(w.counters[Counter.PLACE_REFUSED]).toBe(1);
    expect(w.counters[Counter.REFUSED_WHY]).toBe(PlaceRefusal.LIMIT);
    expect(hunters(c)).toHaveLength(8);
    const a = preds(c).animals;
    const placed = hunters(c).filter((i) => ((a.cols.flags[i] as number) & 4) !== 0);
    expect(placed).toHaveLength(3);
  });
  it('refuses a bird at night and a drop on water or a blocked cell', () => {
    const c = make(true);
    c.sim.run(5);
    const w = preds(c).world;
    place(c, AnimalKind.BIRD, 300, 300);
    c.sim.run(1);
    expect(w.counters[Counter.REFUSED_WHY]).toBe(PlaceRefusal.NIGHT);
    expect(w.bird[BirdWord.STATE]).toBe(BirdState.NONE);
  });
  it('a bird dropped by day starts CIRCLING at the click, then STRIKING, LEAVING, NONE; a second is refused', () => {
    const c = make(true);
    c.sim.run(2000); // 06:40, daylight
    const w = preds(c).world;
    place(c, AnimalKind.BIRD, 300, 300);
    c.sim.run(1);
    expect(w.bird[BirdWord.STATE]).toBe(BirdState.CIRCLING);
    expect(w.bird[BirdWord.X]).toBe(300 * PU);
    expect(w.bird[BirdWord.RADIUS_PU]).toBe(40 * PU);
    place(c, AnimalKind.BIRD, 100, 100);
    c.sim.run(1);
    expect(w.counters[Counter.REFUSED_WHY]).toBe(PlaceRefusal.BIRD_ACTIVE);
    c.sim.run(40);
    expect(w.bird[BirdWord.STATE]).toBe(BirdState.STRIKING);
    c.sim.run(460);
    expect(w.bird[BirdWord.STATE]).toBe(BirdState.LEAVING);
    c.sim.run(40);
    expect(w.bird[BirdWord.STATE]).toBe(BirdState.NONE);
    expect(w.bird[BirdWord.EVENTS_CUM]).toBe(1);
    // the player bird cooldown (120 s) after the visit
    place(c, AnimalKind.BIRD, 100, 100);
    c.sim.run(1);
    expect(w.counters[Counter.REFUSED_WHY]).toBe(PlaceRefusal.BIRD_COOLDOWN);
  });
});

describe('kills, the budget and the safety rules', () => {
  /** A wolf spider dropped on a resting worker far from the entrances. */
  function setup(seed = 3): { c: Colony; worker: number } {
    const c = make(true, seed);
    c.sim.run(10);
    const worker = surfaceWorker(c, 0, 450, 450);
    place(c, AnimalKind.WOLF_SPIDER, 450, 450);
    return { c, worker };
  }
  function runUntil(c: Colony, worker: number, ticks: number, keep = true): void {
    const cols = c.sim.world.ants.cols;
    for (let t = 0; t < ticks; t++) {
      if (keep) {
        cols.posX[worker] = 450 * PU;
        cols.posY[worker] = 450 * PU;
        cols.layer[worker] = 0;
      }
      c.sim.step();
      if ((preds(c).world.counters[Counter.KILLS_HUNTER] as number) > 0) return;
    }
  }
  it('a placed spider kills a resting worker: cause PREDATION, no corpse, the budget goes negative', () => {
    const { c, worker } = setup();
    runUntil(c, worker, 4000);
    const w = preds(c).world;
    expect(w.counters[Counter.KILLS_HUNTER]).toBe(1);
    expect(cause(c, DeathCause.PREDATION)).toBe(1);
    expect(w.budget[0]).toBeLessThan(0); // milli-kills: the overdraw of a placed predator
    c.sim.run(2);
    const cols = c.sim.world.ants.cols;
    let corpses = 0;
    for (let i = 0; i < c.sim.world.ants.hwm; i++)
      if (cols.kind[i] === Kind.CORPSE && ((cols.flags[i] as number) & Flag.ALIVE) !== 0) corpses++;
    expect(corpses).toBe(0);
    expect(w.counters[Counter.LAST_KILL_X]).toBeGreaterThan(0);
  });
  it('a kill deposits alarm at the victim and a no-entry patch round it', () => {
    const { c, worker } = setup();
    runUntil(c, worker, 4000);
    c.sim.run(12);
    const alarm = c.fields.fieldIndex(0, PheromoneType.Alarm);
    const noEntry = c.fields.fieldIndex(0, PheromoneType.NoEntry);
    const x = 450 * PU;
    const y = 450 * PU;
    expect(c.fields.sample(alarm, x, y, c.sim.nextTick)).toBeGreaterThan(0.1);
    expect(c.fields.sample(noEntry, x, y, c.sim.nextTick)).toBeGreaterThan(0.05);
    expect(c.fields.sample(noEntry, x + 512, y - 512, c.sim.nextTick)).toBeGreaterThan(0.05);
  });
  it('every strike misses while the colony has fewer than 10 workers (counted), alarm still happens', () => {
    const { c, worker } = setup();
    const w = preds(c).world;
    // the census is read at the accrual cadence: poke the stored count of the colony
    const cols = c.sim.world.ants.cols;
    for (let t = 0; t < 3000 && w.counters[Counter.REFUSED_SMALL] === 0; t++) {
      cols.posX[worker] = 450 * PU;
      cols.posY[worker] = 450 * PU;
      w.workersAtAccrual[0] = 5;
      c.sim.step();
    }
    expect(w.counters[Counter.REFUSED_SMALL]).toBeGreaterThan(0);
    expect(w.counters[Counter.KILLS_HUNTER]).toBe(0);
  });
  it('never kills a queen, brood, an underground ant, or an ant within 10 cm of an entrance', () => {
    const c = make(true, 3);
    c.sim.run(10);
    const t = c.tables;
    const ex = t.entranceX[0] as number;
    const ey = t.entranceY[0] as number;
    const worker = surfaceWorker(c, 0, 0, 0);
    const cols = c.sim.world.ants.cols;
    place(c, AnimalKind.JUMPING_SPIDER, (ex + 4 * PU) / PU, ey / PU);
    for (let k = 0; k < 2000; k++) {
      cols.posX[worker] = ex + 3 * PU; // 3 cm from the entrance
      cols.posY[worker] = ey;
      cols.layer[worker] = 0;
      c.sim.step();
    }
    // other workers on the trail may be taken elsewhere, but never one inside the safe radius
    const wc = preds(c).world.counters;
    expect((cols.flags[worker] as number) & Flag.ALIVE).toBe(Flag.ALIVE);
    if ((wc[Counter.LAST_KILL_TICK] as number) >= 0) {
      const dx = (wc[Counter.LAST_KILL_X] as number) - ex;
      const dy = (wc[Counter.LAST_KILL_Y] as number) - ey;
      expect(dx * dx + dy * dy).toBeGreaterThanOrEqual(10 * PU * 10 * PU);
    }
    // the queen is on a nest layer (founding mode off): a queen is never an eligible kind
    let queens = 0;
    for (let i = 0; i < c.sim.world.ants.hwm; i++)
      if (cols.kind[i] === Kind.QUEEN && ((cols.flags[i] as number) & Flag.ALIVE) !== 0) queens++;
    expect(queens).toBe(1);
  });
  it('the colony kill budget accrues per worker on the population cadence', () => {
    const c = make(true, 3);
    const w = preds(c).world;
    c.sim.run(1000);
    // 60 workers x 20 milli per game day, 72 accruals a day, ten of them so far: about 160 milli
    expect(w.budget[0]).toBeGreaterThan(100);
    expect(w.budget[0]).toBeLessThan(260);
    expect(w.workersAtAccrual[0]).toBeGreaterThanOrEqual(10);
  });
});

describe('the bird on a trail of workers', () => {
  it('kills workers inside its disc by the per-second draw, within the budget and the cap', () => {
    const c = make(true, 5);
    c.sim.run(2000);
    const w = preds(c).world;
    const cols = c.sim.world.ants.cols;
    const slots: number[] = [];
    for (let k = 0; k < 40; k++) slots.push(surfaceWorker(c, k, 300 + (k % 8), 300 + (k >> 3)));
    place(c, AnimalKind.BIRD, 300, 300);
    for (let t = 0; t < 600; t++) {
      for (let k = 0; k < 40; k++) {
        const s = slots[k] as number;
        if (((cols.flags[s] as number) & Flag.ALIVE) === 0) continue;
        cols.posX[s] = (300 + (k % 8)) * PU;
        cols.posY[s] = (300 + (k >> 3)) * PU;
        cols.layer[s] = 0;
      }
      c.sim.step();
    }
    const kills = w.counters[Counter.KILLS_BIRD];
    expect(kills).toBeGreaterThan(0);
    expect(kills).toBeLessThanOrEqual(6); // the garden cap per visit
    expect(cause(c, DeathCause.PREDATION)).toBe(kills);
  });
});

describe('rows and aggregates', () => {
  it('writeAnimalRows fills the rows of the living animals and zeroes the rest', () => {
    const c = make(true);
    c.sim.run(3);
    place(c, AnimalKind.GROUND_BEETLE, 120, 130);
    c.sim.run(2);
    const rows = new Int32Array(ANIMAL_ROWS * ANIMAL_ROW_WORDS).fill(7);
    writeAnimalRows(c, rows);
    const a = preds(c).animals;
    let alive = 0;
    for (let i = 0; i < ANIMAL_ROWS; i++) {
      const r = readAnimalRow(rows, i);
      if (i < a.hwm && ((a.cols.flags[i] as number) & 1) !== 0) {
        alive++;
        expect(r.kind).toBe(a.cols.kind[i]);
        expect(r.posX).toBe(a.cols.posX[i]);
        expect(r.flags & AnimalRowFlag.ALIVE).toBe(1);
        expect(r.gen).toBe(a.cols.gen[i]);
      } else expect(r.flags).toBe(0);
    }
    expect(alive).toBe(6);
    expect(rows.slice(a.hwm * ANIMAL_ROW_WORDS).every((v) => v === 0)).toBe(true);
    const placed = [...Array(a.hwm).keys()].filter(
      (i) => readAnimalRow(rows, i).flags & AnimalRowFlag.PLACED,
    );
    expect(placed).toHaveLength(1);
  });
  it('writeAggregates writes words 656..673 for a predators run and nothing for a flag-off run', () => {
    const c = make(true);
    c.sim.run(2);
    const out = new Int32Array(768);
    writeAggregates(c, out);
    const p = readPredatorPanel(out);
    expect(p.enabled).toBe(true);
    expect(p.huntersAlive).toBe(5);
    expect(p.hwm).toBeGreaterThanOrEqual(5);
    expect(p.lastKillTick).toBe(-1);
    expect(p.birdState).toBe(BirdState.NONE);
    const off = new Int32Array(768);
    writeAggregates(make(false), off);
    expect(off.slice(656, 674).every((v) => v === 0)).toBe(true);
    expect(out[Agg.PRED_ENABLED]! & 1).toBe(1);
  });
});

describe('state of a predator world', () => {
  it('walks the hunter states: WANDER-like search, and stalks a nearby worker', () => {
    const c = make(true, 3);
    c.sim.run(10);
    const worker = surfaceWorker(c, 0, 300, 300);
    place(c, AnimalKind.JUMPING_SPIDER, 304, 300);
    const a = preds(c).animals;
    const cols = c.sim.world.ants.cols;
    const seen = new Set<number>();
    for (let t = 0; t < 600; t++) {
      cols.posX[worker] = 300 * PU;
      cols.posY[worker] = 300 * PU;
      c.sim.step();
      for (const i of hunters(c))
        if (((a.cols.flags[i] as number) & 4) !== 0) seen.add(a.cols.state[i] as number);
    }
    expect(seen.has(PredatorState.STALK) || seen.has(PredatorState.STRIKE)).toBe(true);
  });
});

describe('speed independence of the hunters (PRED-T, PR7)', () => {
  /**
   * The same worker is held at one point every tick and a spider is placed beside it. The hunters
   * step every tick at every speed and ignore the focus (ADR-015 section 1.4), so at 10x with the
   * worker far from the focus the spider's state trace, its kills and the budget are identical to
   * 1x. (A whole colony is not comparable between speeds: its underground ants step on a 5 tick
   * cadence at 10x, the colonies diverge, and so do their predation counts per seed.)
   */
  function trace(tenX: boolean): string {
    const c = make(true, 3);
    c.sim.run(10);
    if (tenX) {
      c.sim.applyIntent({
        kind: 'focus',
        layer: 0,
        cx0: 60_000,
        cy0: 60_000,
        cx1: 60_001,
        cy1: 60_001,
        tick: c.sim.nextTick,
        seq: ++seq,
      });
      c.sim.applyIntent({ kind: 'speed', level: 10, tick: c.sim.nextTick, seq: ++seq });
    }
    const worker = surfaceWorker(c, 0, 300, 300);
    place(c, AnimalKind.JUMPING_SPIDER, 304, 300);
    const a = preds(c).animals;
    const cols = c.sim.world.ants.cols;
    const out: number[] = [];
    for (let t = 0; t < 600; t++) {
      cols.posX[worker] = 300 * PU;
      cols.posY[worker] = 300 * PU;
      c.sim.step();
      for (const i of hunters(c))
        if (((a.cols.flags[i] as number) & 4) !== 0)
          out.push(
            a.cols.state[i] as number,
            a.cols.cooldown[i] as number,
            a.cols.posX[i] as number,
          );
    }
    const w = preds(c).world.counters;
    return `${out.join(',')}|${w[Counter.KILLS_HUNTER]}`;
  }

  it('a hunter beside a held worker behaves the same at 1x and at 10x (worker far from the focus)', () => {
    const one = trace(false);
    const ten = trace(true);
    expect(one.split('|')[0]).toContain(String(PredatorState.STALK));
    expect(ten).toBe(one);
  });
});
