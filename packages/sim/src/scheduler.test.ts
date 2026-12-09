import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FOCUS_MAX_CHUNK,
  FOCUS_MARGIN_CHUNKS,
  TICK_PHASES,
  createFocus,
  due,
  dueStart,
  isFar,
  reducedDetailForSpeed,
  stepPrepass,
} from './scheduler.ts';
import { ANT_COLUMNS, ColumnStore, Flag } from './store.ts';

describe('TICK_PHASES', () => {
  it('has the spec section 13 order with commit before publish', () => {
    expect(TICK_PHASES).toEqual([
      'intents',
      'env',
      'fields',
      'sensing',
      'decision',
      'movement',
      'interactions',
      'physiology',
      'colony',
      'population',
      'commit',
      'publish',
    ]);
  });
});

describe('due (staggered cadences)', () => {
  it('equals (i + tick) % n === 0 for single-tick windows', () => {
    for (let i = 0; i < 25; i++) {
      for (let tick = 0; tick < 40; tick++) {
        expect(due(i, tick, 1, 10)).toBe((i + tick) % 10 === 0);
      }
    }
  });
  it('is true when any tick of the dt window hits (i + t) % n === 0', () => {
    expect(due(3, 7, 1, 10)).toBe(true);
    expect(due(3, 8, 1, 10)).toBe(false);
    expect(due(3, 3, 5, 10)).toBe(true); // window 3..7 contains 7
    expect(due(3, 2, 5, 10)).toBe(false); // window 2..6
    expect(due(3, 8, 5, 10)).toBe(false); // window 8..12 would hit 17, not 7 or 17? 11..15 no
  });
  it('fires exactly once per n ticks for any window size up to n', () => {
    for (const dt of [1, 2, 3, 5]) {
      for (const i of [0, 1, 7, 12345]) {
        let hits = 0;
        for (let tick = 0; tick < 1500; tick += dt) if (due(i, tick, dt, 10)) hits++;
        expect(hits).toBe(150);
      }
    }
  });
  it('is exact for ticks above 2^31', () => {
    const tick = 3_000_000_000;
    expect(due(0, tick, 1, 10)).toBe(tick % 10 === 0);
    expect(due(5, tick, 1, 10)).toBe((5 + tick) % 10 === 0);
  });
});

describe('speed levels', () => {
  it('only level 10 is reduced detail', () => {
    expect(reducedDetailForSpeed(1)).toBe(false);
    expect(reducedDetailForSpeed(3)).toBe(false);
    expect(reducedDetailForSpeed(10)).toBe(true);
  });
});

describe('isFar and focus', () => {
  it('default focus covers every position on layer 0', () => {
    const f = createFocus();
    expect(f).toEqual({
      layer: 0,
      cx0: 0,
      cy0: 0,
      cx1: DEFAULT_FOCUS_MAX_CHUNK,
      cy1: DEFAULT_FOCUS_MAX_CHUNK,
    });
    expect(isFar(0, 2_000_000_000, 2_000_000_000, f)).toBe(false);
    expect(isFar(1, 0, 0, f)).toBe(true); // other layer
  });
  it('grows the rectangle by one chunk of margin', () => {
    expect(FOCUS_MARGIN_CHUNKS).toBe(1);
    const f = { layer: 0, cx0: 5, cy0: 5, cx1: 6, cy1: 6 };
    const chunk = 32768;
    expect(isFar(0, 5 * chunk, 5 * chunk, f)).toBe(false);
    expect(isFar(0, 4 * chunk, 4 * chunk, f)).toBe(false); // margin
    expect(isFar(0, 7 * chunk + chunk - 1, 7 * chunk, f)).toBe(false);
    expect(isFar(0, 3 * chunk + chunk - 1, 5 * chunk, f)).toBe(true); // chunk 3 outside
    expect(isFar(0, 8 * chunk, 6 * chunk, f)).toBe(true);
    expect(isFar(0, 6 * chunk, 8 * chunk, f)).toBe(true);
  });
});

function setup(n: number, farAfter = 0) {
  const store = new ColumnStore(ANT_COLUMNS, 64, { spawnQueueCapacity: 64 });
  const chunk = 32768;
  for (let i = 0; i < n; i++) {
    // even slots near (chunk 0), odd slots far (chunk 10)
    store.spawn(1, i % 2 === 0 ? 100 : 10 * chunk, 100, 0, 0, 0, 0);
  }
  store.commit(farAfter);
  const focus = { layer: 0, cx0: 0, cy0: 0, cx1: 0, cy1: 0 };
  return { store, focus };
}

describe('stepPrepass', () => {
  it('without reduced detail every alive entity steps with dt 1 every tick', () => {
    const { store, focus } = setup(6);
    for (let tick = 1; tick < 5; tick++) {
      stepPrepass(store.cols, store.hwm, tick, false, focus);
      for (let i = 0; i < 6; i++) {
        expect(store.cols.stepDt[i]).toBe(1);
        expect(store.cols.nextStepTick[i]).toBe(tick + 1);
        expect(store.cols.flags[i]! & Flag.FAR).toBe(0);
      }
    }
  });

  it('skips dead and DYING slots', () => {
    const { store, focus } = setup(4);
    store.kill(1);
    store.commit(0);
    store.kill(2);
    stepPrepass(store.cols, store.hwm, 1, false, focus);
    expect(store.cols.stepDt[1]).toBe(0); // dead
    expect(store.cols.stepDt[2]).toBe(0); // DYING
    expect(store.cols.stepDt[0]).toBe(1);
    expect(store.cols.stepDt[3]).toBe(1);
  });

  it('far entities at 10x step every 5th tick after a phase-spreading first step', () => {
    const { store, focus } = setup(6);
    const stepTicks: number[][] = [[], [], [], [], [], []];
    const covered = new Uint32Array(6);
    for (let tick = 1; tick <= 60; tick++) {
      stepPrepass(store.cols, store.hwm, tick, true, focus);
      for (let i = 0; i < 6; i++) {
        const dt = store.cols.stepDt[i]!;
        if (dt > 0) {
          stepTicks[i]!.push(tick);
          covered[i] = covered[i]! + dt;
        }
      }
    }
    // near entities step every tick
    expect(stepTicks[0]).toHaveLength(60);
    // far entity i = 1: first dt = 1 + ((i + tick) % 5) = 1 + (2 % 5) = 3, then 5 each
    expect(stepTicks[1]![0]).toBe(1);
    expect(store.cols.flags[1]! & Flag.FAR).toBe(Flag.FAR);
    const gaps = stepTicks[1]!.slice(1).map((t, k) => t - stepTicks[1]![k]!);
    expect(gaps[0]).toBe(3);
    for (const g of gaps.slice(1)) expect(g).toBe(5);
    // step windows cover all ticks without gaps: covered = nextStepTick - 1 (ticks 1..)
    expect(covered[1]).toBe(store.cols.nextStepTick[1]! - 1);
    // phases are spread: not all far entities step on the same ticks
    const first = [1, 3, 5].map((i) => stepTicks[i]!.slice(0, 3).join(','));
    expect(new Set(first).size).toBeGreaterThan(1);
  });

  it('an entity leaving the far zone steps normally once its prepaid steps run out', () => {
    const { store, focus } = setup(2);
    for (let tick = 1; tick <= 12; tick++) stepPrepass(store.cols, store.hwm, tick, true, focus);
    expect(store.cols.flags[1]! & Flag.FAR).toBe(Flag.FAR);
    // reduced detail ends: entity 1 is near again
    let firstFull = -1;
    for (let tick = 13; tick <= 20; tick++) {
      stepPrepass(store.cols, store.hwm, tick, false, focus);
      if (firstFull < 0 && store.cols.stepDt[1] === 1) firstFull = tick;
    }
    expect(firstFull).toBeGreaterThanOrEqual(13);
    expect(firstFull).toBeLessThanOrEqual(17); // prepaid steps run out within 4 ticks
    expect(store.cols.flags[1]! & Flag.FAR).toBe(0);
    expect(store.cols.stepDt[1]).toBe(1);
  });

  it('other layer is far at 10x', () => {
    const { store, focus } = setup(2);
    store.cols.layer[0] = 1;
    stepPrepass(store.cols, store.hwm, 1, true, focus);
    expect(store.cols.flags[0]! & Flag.FAR).toBe(Flag.FAR);
  });
});

describe('dueStart (strided scans at dt = 1)', () => {
  it('visits exactly the slots that `due` selects, in ascending order', () => {
    for (const n of [1, 2, 3, 10, 25])
      for (const tick of [0, 1, 7, 9, 10, 11, 99, 1234, 2_147_483_653]) {
        const strided: number[] = [];
        for (let i = dueStart(tick, n); i < 200; i += n) strided.push(i);
        const scanned: number[] = [];
        for (let i = 0; i < 200; i++) if (due(i, tick, 1, n)) scanned.push(i);
        expect(strided).toEqual(scanned);
      }
  });
});
