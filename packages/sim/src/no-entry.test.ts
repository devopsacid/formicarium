/**
 * No-entry as a player tool (spec section 5): a line painted at the default brush strength
 * turns foragers and carriers back; ants that find an empty pile lay no-entry there, so a dead
 * trail stops attracting a crowd. Whole-colony runs: a few seconds each.
 */
import { describe, expect, it, vi } from 'vitest';
import { PheromoneType } from '@formicarium/protocol';
import { TUNING, getScenario, type ScenarioDef, type Tuning } from '@formicarium/data';
import { createScenarioSim, type Colony } from './scenario.ts';

vi.setConfig({ testTimeout: 120_000 });

const CM = 256;
const BAR_X = 460 * CM;
/** Default brush of the UI: strength 128, radius 4 cells. */
const DEFAULT_STRENGTH = 128;
const DEFAULT_RADIUS = 4;

/** One nest at (400, 400) and one big pile 120 cm east of it: a single straight trail. */
function oneTrail(amountUnits: number): ScenarioDef {
  const base = getScenario('two-sources');
  return {
    ...base,
    id: 'one-trail',
    foodPiles: [{ xCm: 520, yCm: 400, radiusCm: 12, amountUnits, qualityQ8: 255 }],
  };
}

function tuned(patch?: (t: Tuning) => void): Tuning {
  const t = JSON.parse(JSON.stringify(TUNING)) as Tuning;
  patch?.(t);
  return t;
}

/** Counts crossings of x = BAR_X by ants between y = 330 and 470 cm (the middle of the bar). */
function crossingCounter(c: Colony): (ticks: number) => number {
  const cols = c.sim.world.ants.cols;
  const hwm = c.sim.world.ants.hwm;
  const prev = new Float64Array(hwm);
  return (ticks) => {
    let n = 0;
    for (let i = 0; i < hwm; i++) prev[i] = cols.posX[i] as number;
    for (let k = 0; k < ticks; k++) {
      c.sim.step();
      for (let i = 0; i < hwm; i++) {
        const x = cols.posX[i] as number;
        const y = cols.posY[i] as number;
        const p = prev[i] as number;
        if (y > 330 * CM && y < 470 * CM && p < BAR_X !== x < BAR_X) n++;
        prev[i] = x;
      }
    }
    return n;
  };
}

describe('a painted no-entry line', () => {
  it.each([1])(
    'seed %i: at default strength cuts crossings of an established trail by 90 %, then traffic resumes after it decays',
    (seed) => {
      const c = createScenarioSim({ seed, scenario: oneTrail(1_000_000) });
      c.sim.run(3000); // trail established
      const crossings = crossingCounter(c);
      const baseline = crossings(1500);
      expect(baseline).toBeGreaterThan(100);

      const noEntry = c.fields.fieldIndex(0, PheromoneType.NoEntry);
      c.sim.applyIntent({
        kind: 'brush',
        pheromone: PheromoneType.NoEntry,
        colony: 0,
        layer: 0,
        strength: DEFAULT_STRENGTH,
        radiusCells: DEFAULT_RADIUS,
        points: Int32Array.from([BAR_X, 300 * CM, BAR_X, 500 * CM]),
        tick: c.sim.nextTick,
        seq: 1,
      });
      // counted from the very tick of painting, ants already on the far side included
      const during = crossings(1500);
      const markThen = c.fields.sample(noEntry, BAR_X, 400 * CM, c.sim.nextTick);
      expect(markThen).toBeGreaterThan(TUNING.ant.noEntryMinUnits); // still above threshold
      expect(during).toBeLessThanOrEqual(Math.floor(baseline * 0.1));

      // 180 s half-life: after 20 sim minutes the mark is below the threshold
      c.sim.run(12_000);
      expect(c.fields.sample(noEntry, BAR_X, 400 * CM, c.sim.nextTick)).toBeLessThan(
        TUNING.ant.noEntryMinUnits,
      );
      c.sim.run(1500);
      expect(crossings(1500)).toBeGreaterThan(baseline * 0.5);
    },
  );

  it('also turns back carriers: deliveries from beyond the line drop by 90 %', () => {
    const c = createScenarioSim({ seed: 3, scenario: oneTrail(1_000_000) });
    c.sim.run(3000);
    const t0 = c.stats.totalDelivered();
    c.sim.run(1500);
    const baseline = c.stats.totalDelivered() - t0;
    expect(baseline).toBeGreaterThan(20);
    c.sim.applyIntent({
      kind: 'brush',
      pheromone: PheromoneType.NoEntry,
      colony: 0,
      layer: 0,
      strength: DEFAULT_STRENGTH,
      radiusCells: DEFAULT_RADIUS,
      points: Int32Array.from([BAR_X, 250 * CM, BAR_X, 550 * CM]),
      tick: c.sim.nextTick,
      seq: 1,
    });
    c.sim.run(600); // carriers already past the line drain through before it is sensed
    const t1 = c.stats.totalDelivered();
    c.sim.run(1500);
    expect(c.stats.totalDelivered() - t1).toBeLessThanOrEqual(Math.floor(baseline * 0.1));
  });
});

describe('a depleted food pile', () => {
  /** Ant-seconds spent inside the pile disc in the 180 s after the pile ran out. */
  function antSecondsInEmptyPile(seed: number, units: number): number {
    const c = createScenarioSim({
      seed,
      scenario: oneTrail(400),
      tuning: tuned((t) => void (t.ant.emptyPileNoEntryUnits = units)),
    });
    while (c.tables.pileAmount[0] !== 0 && c.sim.nextTick < 30_000) c.sim.step();
    expect(c.tables.pileAmount[0]).toBe(0);
    const cols = c.sim.world.ants.cols;
    const hwm = c.sim.world.ants.hwm;
    let antTicks = 0;
    const r2 = 12 * CM * (12 * CM);
    for (let k = 0; k < 1800; k++) {
      c.sim.step();
      for (let i = 0; i < hwm; i++) {
        const dx = (cols.posX[i] as number) - 520 * CM;
        const dy = (cols.posY[i] as number) - 400 * CM;
        if (dx * dx + dy * dy < r2) antTicks++;
      }
    }
    return antTicks / 10;
  }

  it.each([1, 2])(
    'seed %i: arrivals lay no-entry and the dead trail stops drawing a crowd (at most 30 % of the ant-seconds)',
    (seed) => {
      const without = antSecondsInEmptyPile(seed, 0);
      const withMark = antSecondsInEmptyPile(seed, TUNING.ant.emptyPileNoEntryUnits);
      expect(without).toBeGreaterThan(300);
      expect(withMark).toBeLessThanOrEqual(without * 0.3);
    },
  );

  it('lays a mark above the threshold at the pile', () => {
    const c = createScenarioSim({ seed: 1, scenario: oneTrail(400) });
    while (c.tables.pileAmount[0] !== 0 && c.sim.nextTick < 30_000) c.sim.step();
    c.sim.run(300);
    const noEntry = c.fields.fieldIndex(0, PheromoneType.NoEntry);
    let peak = 0;
    for (let dx = -12; dx <= 12; dx += 2)
      for (let dy = -12; dy <= 12; dy += 2)
        peak = Math.max(
          peak,
          c.fields.sample(noEntry, (520 + dx) * CM, (400 + dy) * CM, c.sim.nextTick),
        );
    expect(peak).toBeGreaterThan(TUNING.ant.noEntryMinUnits);
  });
});
