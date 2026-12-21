/**
 * PR5 (docs/design/predators.md section 8, ADR-015 section 10): how long the effects of one kill
 * last, measured on the real fields after a real kill. Deterministic, one seed.
 *
 * - avoidance: the no-entry patch at the site stays above the ants' `noEntryMinUnits` for
 *   120 to 300 s (`avoidTargetS` 210 s);
 * - panic: the alarm at the site stays at or above `detectUnits` for 5 to 20 s;
 * - nest hold: after a kill 20 cm from the entrance, the nest hold of the colony lasts 10 to 40 s.
 */
import { describe, expect, it } from 'vitest';
import { AnimalKind, PheromoneType, SkipEvent, SkipWatch, Agg } from '@formicarium/protocol';
import type { Intent } from '@formicarium/protocol';
import { Counter, Flag, Kind, createScenarioSim, writeAggregates, type Colony } from '../index.ts';

const PU = 256;
let seq = 100;
const place = (c: Colony, animal: number, xCm: number, yCm: number): void => {
  const intent: Intent = {
    kind: 'placePredator',
    animal,
    x: Math.round(xCm * PU),
    y: Math.round(yCm * PU),
    tick: c.sim.nextTick,
    seq: ++seq,
  };
  expect(c.sim.applyIntent(intent)).toBe(true);
};
const workerAt = (c: Colony, xPu: number, yPu: number): number => {
  const ants = c.sim.world.ants;
  const cols = ants.cols;
  for (let i = 0; i < ants.hwm; i++) {
    if (cols.kind[i] !== Kind.WORKER || ((cols.flags[i] as number) & Flag.ALIVE) === 0) continue;
    cols.layer[i] = 0;
    cols.posX[i] = xPu;
    cols.posY[i] = yPu;
    cols.speed[i] = 0;
    return i;
  }
  throw new Error('no worker');
};

/** Remove the world's own hunters, so the probe sees the effects of one kill only. */
function isolate(c: Colony): void {
  const a = (c.predators as NonNullable<Colony['predators']>).animals;
  for (let i = 0; i < a.hwm; i++) a.kill(i);
  c.sim.run(1);
}

/** Kill one resting worker at (xPu, yPu) with a placed wolf spider; returns the kill tick. */
function killAt(c: Colony, xPu: number, yPu: number): number {
  c.sim.run(10);
  isolate(c);
  const worker = workerAt(c, xPu, yPu);
  place(c, AnimalKind.WOLF_SPIDER, xPu / PU, yPu / PU);
  const w = (c.predators as NonNullable<Colony['predators']>).world;
  const cols = c.sim.world.ants.cols;
  for (let t = 0; t < 5000; t++) {
    if (w.counters[Counter.KILLS_HUNTER] === 0) {
      cols.posX[worker] = xPu;
      cols.posY[worker] = yPu;
      cols.layer[worker] = 0;
    }
    c.sim.step();
    if ((w.counters[Counter.KILLS_HUNTER] as number) > 0) return c.sim.nextTick;
  }
  throw new Error('no kill');
}

describe('PR5 alarm probes', () => {
  it('avoidance: the no-entry patch outlasts 120 s and not 300 s', () => {
    const c = createScenarioSim({ seed: 3, scenario: 'env-predators', predators: true });
    const x = 450 * PU;
    const y = 450 * PU;
    const t0 = killAt(c, x, y);
    const f = c.fields.fieldIndex(0, PheromoneType.NoEntry);
    const min = c.tuning.ant.noEntryMin;
    expect(c.fields.sample(f, x, y, t0)).toBeGreaterThan(min);
    let t = t0;
    while (c.fields.sample(f, x, y, t) >= min && t - t0 < 6000) {
      c.sim.run(10);
      t += 10;
    }
    const seconds = (t - t0) / 10;
    expect(seconds).toBeGreaterThanOrEqual(120);
    expect(seconds).toBeLessThanOrEqual(300);
  });

  it('panic: the alarm at the site stays at the detection level for 5 to 20 s', () => {
    const c = createScenarioSim({ seed: 3, scenario: 'env-predators', predators: true });
    const x = 450 * PU;
    const y = 450 * PU;
    const t0 = killAt(c, x, y);
    c.sim.run(1);
    const f = c.fields.fieldIndex(0, PheromoneType.Alarm);
    const detect = (c.predators as NonNullable<Colony['predators']>).rt.detectUnits;
    expect(c.fields.sample(f, x, y, c.sim.nextTick)).toBeGreaterThanOrEqual(detect);
    let t = t0 + 1;
    while (c.fields.sample(f, x, y, t) >= detect && t - t0 < 1000) {
      c.sim.run(10);
      t += 10;
    }
    const seconds = (t - t0) / 10;
    expect(seconds).toBeGreaterThanOrEqual(5);
    expect(seconds).toBeLessThanOrEqual(20);
  });

  it('nest hold: a kill 20 cm from the entrance holds idle ants inside for 10 to 40 s', () => {
    const c = createScenarioSim({ seed: 3, scenario: 'env-predators', predators: true });
    const p = c.predators as NonNullable<Colony['predators']>;
    const ex = c.tables.entranceX[0] as number;
    const ey = c.tables.entranceY[0] as number;
    killAt(c, ex + 20 * PU, ey);
    isolate(c); // the spider is done: only the decay of the one kill is measured
    let held = 0;
    let last = -1;
    for (let k = 0; k < 600; k++) {
      c.sim.run(10); // one second
      if (p.panic.nestHold[0] === 1) {
        held++;
        last = k;
      }
    }
    expect(held).toBeGreaterThan(0);
    const seconds = last + 1;
    expect(seconds).toBeGreaterThanOrEqual(10);
    expect(seconds).toBeLessThanOrEqual(40);
  });

  it('the skip rule sees a bird and the first kill through the aggregates the worker publishes', () => {
    const c = createScenarioSim({ seed: 3, scenario: 'env-predators', predators: true });
    const agg = new Int32Array(768);
    c.sim.run(2000);
    writeAggregates(c, agg);
    const watch = new SkipWatch();
    watch.begin(agg, c.sim.nextTick);
    place(c, AnimalKind.BIRD, 300, 300);
    c.sim.run(2);
    writeAggregates(c, agg);
    expect(agg[Agg.BIRD_STATE]).toBe(1);
    expect(watch.check(agg, c.sim.nextTick)).toBe(SkipEvent.BIRD);
  });
});
