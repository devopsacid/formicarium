import { describe, expect, it, vi } from 'vitest';
import { QueenState } from '@formicarium/protocol';
import {
  DAY,
  colonyOf,
  cutPrey,
  handles,
  removeQueen,
  run,
  variant,
  workersOf,
  broodOf,
} from './colony-test-util.ts';
import { Nutrient } from './runtime/index.ts';
import { Kind } from './store.ts';

vi.setConfig({ testTimeout: 300_000 });

const eggsPerDay = (workers: number): number => (Math.min(100, 1 + 0.04 * workers) * 365) / 28;

describe('laying rate (numbers file 2: min(100, 1 + 0.04 x workers) per real day x 365/28)', () => {
  for (const workers of [10, 100]) {
    it(`${workers} workers lay about ${Math.round(eggsPerDay(workers))} eggs per game day when fed`, () => {
      // no brood, so the worker count stays at the founders' number
      const c = colonyOf(variant({ workers, eggs: 0, larvae: 0, pupae: 0 }));
      const L = handles(c).ledger;
      run(c, DAY);
      run(c, DAY); // second day: the first day's start-up is over
      const lay0 = L.eggsLaid[0]!;
      run(c, DAY);
      const laid = L.eggsLaid[0]! - lay0;
      expect(Math.abs(laid - eggsPerDay(workers))).toBeLessThanOrEqual(
        1.5 + 0.03 * eggsPerDay(workers),
      );
      expect(L.workers[0]).toBe(workers);
    });
  }

  it('the effective rate is the target times the satiety', () => {
    const c = colonyOf(variant({ workers: 10, eggs: 0, larvae: 0, pupae: 0 }));
    const L = handles(c).ledger;
    run(c, 50);
    expect(Math.abs(L.eggsPerGameDay(0) - eggsPerDay(10))).toBeLessThan(0.3);
    L.protSatQ16[0] = 32_768;
    run(c, 10); // the next evaluation recomputes the rate
    expect(Math.abs(L.eggsPerGameDay(0) / eggsPerDay(10) - 0.5)).toBeLessThan(0.02);
    L.protSatQ16[0] = 65_536;
    L.sugarSatQ16[0] = 16_384; // satiety is the smaller of the two
    run(c, 10);
    expect(Math.abs(L.eggsPerGameDay(0) / eggsPerDay(10) - 0.25)).toBeLessThan(0.02);
  });

  it('the ceiling is 100 per real day', () => {
    const c = colonyOf(variant({ workers: 3000, eggs: 0, larvae: 0, pupae: 0 }));
    run(c, 20);
    expect(Math.abs(L(c).eggsPerGameDay(0) - (100 * 365) / 28)).toBeLessThan(0.5);
  });

  it('lays in the brood zone, in the queen colony, as eggs at stage 0', () => {
    const c = colonyOf(variant({ workers: 10, eggs: 0, larvae: 0, pupae: 0 }));
    run(c, DAY / 4);
    const a = c.sim.world.ants;
    const cols = a.cols;
    const box = new Int32Array(4);
    expect(c.nests.tagBox(0, 2, box)).toBe(true); // the BROOD tag's bounding box, in cells
    const [x0, y0, x1, y1] = [
      box[0]! * 256,
      box[1]! * 256,
      (box[2]! + 1) * 256,
      (box[3]! + 1) * 256,
    ];
    let n = 0;
    for (let i = 0; i < a.hwm; i++) {
      if (cols.kind[i] !== Kind.BROOD) continue;
      n++;
      expect(cols.broodStage[i]).toBe(0);
      expect(cols.layer[i]).toBe(c.nests.layer[0]);
      expect(cols.posX[i]).toBeGreaterThanOrEqual(x0);
      expect(cols.posX[i]).toBeLessThanOrEqual(x1);
      expect(cols.posY[i]).toBeGreaterThanOrEqual(y0);
      expect(cols.posY[i]).toBeLessThanOrEqual(y1);
      expect(cols.lifespanTicks[i]).toBeGreaterThan(0);
      expect(cols.speed[i]).toBe(0);
    }
    expect(n).toBeGreaterThan(2);
    expect(n).toBe(L(c).eggsLaid[0]);
  });
});

const L = (c: ReturnType<typeof colonyOf>) => handles(c).ledger;

/** Count per-tick events from a cumulative ledger column. */
function trace(c: ReturnType<typeof colonyOf>, ticks: number, prey: (t: number) => boolean) {
  const laid: number[] = [];
  const eclosed: number[] = [];
  let l0 = L(c).eggsLaid[0]!;
  let e0 = L(c).eclosed[0]!;
  let b = 0;
  run(c, ticks, {
    prey,
    each: () => {
      laid.push(L(c).eggsLaid[0]! - l0);
      eclosed.push(L(c).eclosed[0]! - e0);
      l0 = L(c).eggsLaid[0]!;
      e0 = L(c).eclosed[0]!;
      b++;
    },
  });
  void b;
  return { laid, eclosed };
}
const sum = (a: number[], from: number, to: number): number => {
  let s = 0;
  for (let i = from; i < to && i < a.length; i++) s += a[i]!;
  return s;
};

describe('protein cut (N10 P1-P4, tiny colony)', () => {
  const CUT = 3 * DAY;
  const c = colonyOf(variant({ events: [cutPrey(CUT)] }), 2);
  const rt = c.runtime!;
  // the colony runs 3 days fed, then 7 days without protein
  const before = trace(c, CUT, () => true);
  const rateAtCut = L(c).eggsPerGameDay(0);
  const broodAtCut = broodOf(c);
  const workersAtCut = workersOf(c);
  const after = trace(c, 7 * DAY, () => false);
  const fedLayRate = sum(before.laid, CUT - DAY / 2, CUT) / 0.5; // eggs per game day
  const fedEclosionRate = sum(before.eclosed, CUT - 2 * DAY, CUT) / 2;

  it('the fed colony lays and raises workers before the cut', () => {
    expect(fedLayRate).toBeGreaterThan(10);
    expect(fedEclosionRate).toBeGreaterThan(5);
    expect(rateAtCut).toBeGreaterThan(10);
  });

  it('P1: laying falls to at most 20 % of the pre-cut rate within one game day', () => {
    expect(sum(after.laid, DAY, Math.round(1.5 * DAY)) / 0.5).toBeLessThanOrEqual(0.2 * fedLayRate);
  });

  it('P2: eclosions are below 10 % of the pre-cut rate by t = 3 and stop by t = 4.5', () => {
    expect(sum(after.eclosed, 3 * DAY, Math.round(4.5 * DAY)) / 1.5).toBeLessThan(
      0.1 * fedEclosionRate,
    );
    expect(sum(after.eclosed, Math.round(4.5 * DAY), 7 * DAY)).toBe(0);
  });

  it('P3: the brood count is down by half or more at t = 2', () => {
    const at2 = (() => {
      const d = colonyOf(variant({ events: [cutPrey(CUT)] }), 2);
      trace(d, CUT, () => true);
      trace(d, 2 * DAY, () => false);
      return broodOf(d);
    })();
    expect(at2).toBeLessThanOrEqual(0.5 * broodAtCut);
  });

  it('P4: nobody starves and the workforce is not eaten into', () => {
    expect(workersOf(c)).toBeGreaterThanOrEqual(0.9 * workersAtCut);
    void rt;
  });

  it('a protein cut empties the queen buffer path: the ledger satiety falls', () => {
    expect(L(c).protSatQ16[0]).toBeLessThan(2000);
  });
});

describe('queen removed (N10 Q1-Q4)', () => {
  const T0 = 3 * DAY;
  const c = colonyOf(variant({ events: [removeQueen(T0)] }), 3);
  trace(c, T0, () => true);
  const laidAtRemoval = L(c).eggsLaid[0]!;
  const stateBefore = L(c).queenState[0];
  const after = trace(c, 6 * DAY, () => true);
  let last = -1;
  after.eclosed.forEach((n, t) => {
    if (n > 0) last = t;
  });

  it('Q1: no egg is laid after the removal and the colony is orphaned', () => {
    expect(stateBefore).toBe(QueenState.ALIVE);
    expect(L(c).eggsLaid[0]).toBe(laidAtRemoval);
    expect(L(c).queenState[0]).toBe(QueenState.DEAD);
    expect(L(c).queenLostTick[0]).toBe(T0);
  });

  it('Q2: the last new worker appears by 4.05 game days, none after 4.1', () => {
    expect(last).toBeGreaterThan(3 * DAY); // brood was in the pipeline
    expect(last).toBeLessThanOrEqual(Math.round(4.05 * DAY));
    expect(sum(after.eclosed, Math.round(4.1 * DAY), after.eclosed.length)).toBe(0);
  });

  it('no worker is lost to brood bookkeeping: all brood is raised', () => {
    expect(workersOf(c)).toBeGreaterThan(10);
  });
});

describe('ledger in the state hash', () => {
  it('perturbing the laying accumulator or the satiety changes the hash', () => {
    const c = colonyOf(variant());
    run(c, 30);
    const h = (): string => {
      const x = c.sim.hash();
      return `${x[0]}:${x[1]}`;
    };
    const base = h();
    for (const col of [
      'acc',
      'protSatQ16',
      'sugarSatQ16',
      'queenState',
      'eggsLaid',
      'eclosed',
    ] as const) {
      const a = L(c)[col];
      a[0] = (a[0] as number) + 1;
      expect(h(), col).not.toBe(base);
      a[0] = (a[0] as number) - 1;
      expect(h(), col).toBe(base);
    }
    void Nutrient;
  });
});

describe('growth smoke (stores topped up, no foraging yet)', () => {
  it('10 founders reach about 60 workers in 5 game days with a brood of 1 to 2 per worker', () => {
    const c = colonyOf(variant(), 1);
    run(c, 5 * DAY);
    const w = workersOf(c);
    expect(w).toBeGreaterThan(40);
    expect(w).toBeLessThan(90);
    const ratio = broodOf(c) / w;
    expect(ratio).toBeGreaterThan(1);
    expect(ratio).toBeLessThan(2);
    expect(L(c).cannibalised[0]).toBe(0);
  });
});
