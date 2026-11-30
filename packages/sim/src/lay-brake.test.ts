import { describe, expect, it, vi } from 'vitest';
import { DAY, colonyOf, handles, run, variant } from './colony-test-util.ts';
import { LEDGER_WORDS_PER_COLONY, layBrakeQ16, sugarBrakeQ16 } from './queen.ts';

vi.setConfig({ testTimeout: 300_000 });

const Q = 65_536;
const H0 = Math.round(0.3 * Q);
const H1 = Math.round(0.6 * Q);
const FLOOR = Math.round(0.25 * Q);
const S = Math.round(0.25 * Q);

describe('D2.2 b: brake from the hungry share of larvae', () => {
  it('is 1 up to h0, the floor from h1, linear between', () => {
    expect(layBrakeQ16(0, 100, H0, H1, FLOOR)).toBe(Q);
    expect(layBrakeQ16(30, 100, H0, H1, FLOOR)).toBe(Q);
    expect(layBrakeQ16(60, 100, H0, H1, FLOOR)).toBe(FLOOR);
    expect(layBrakeQ16(100, 100, H0, H1, FLOOR)).toBe(FLOOR);
    // share 0.45: halfway, (0.6 - 0.45) / 0.3 = 0.5
    expect(Math.abs(layBrakeQ16(45, 100, H0, H1, FLOOR) - Q / 2)).toBeLessThan(200);
    // never below the floor on the slope: share 0.58 gives 0.067 -> floor
    expect(layBrakeQ16(58, 100, H0, H1, FLOOR)).toBe(FLOOR);
  });
  it('is 1 with no larvae', () => expect(layBrakeQ16(0, 0, H0, H1, FLOOR)).toBe(Q));
});

describe('D2.2 b: brake from the sugar store', () => {
  it('is 1 at a quarter of the buffer and above, proportional below', () => {
    expect(sugarBrakeQ16(1000, 4000, S)).toBe(Q);
    expect(sugarBrakeQ16(5000, 4000, S)).toBe(Q);
    expect(sugarBrakeQ16(500, 4000, S)).toBe(Q / 2);
    expect(sugarBrakeQ16(0, 4000, S)).toBe(0);
    expect(sugarBrakeQ16(0, 0, S)).toBe(Q);
  });
});

describe('D2.2 b: the brake in the colony', () => {
  it('is one hashed ledger word that starts at 1', () => {
    const c = colonyOf(variant());
    const L = handles(c).ledger;
    expect(L.brakeQ16[0]).toBe(Q);
    expect(LEDGER_WORDS_PER_COLONY).toBe(16);
    const h = (): string => c.sim.hash().join(':');
    const base = h();
    L.brakeQ16[0] = Q - 1;
    expect(h()).not.toBe(base);
  });

  it('falls with an empty sugar store and scales the laying rate', () => {
    const c = colonyOf(variant());
    const L = handles(c).ledger;
    run(c, 20);
    c.allocation!.state.bufferNg[0] = 1_000_000; // allocation is off in these tests: a store target by hand
    c.nests.storeSugar[0] = 0;
    for (let t = 0; t < DAY; t++) {
      c.nests.storeSugar[0] = 0;
      c.sim.step();
    }
    expect(L.brakeQ16[0]).toBeLessThan(Q / 4);
    const want = Math.floor(
      (Math.floor(((L.targetRateQ24[0] as number) * L.satietyQ16(0)) / Q) *
        (L.brakeQ16[0] as number)) /
        Q,
    );
    expect(Math.abs((L.layRateQ24[0] as number) - want)).toBeLessThanOrEqual(
      Math.ceil(want * 0.02) + 4,
    );
  });
});
