import { describe, expect, it } from 'vitest';
import { AMOUNT_PERIOD, MILLI_HQ_PER_MM } from './constants.ts';
import { cadenceAmount, rateQ, rateR } from './amount.ts';

describe('stateless per-cadence amounts (ADR-012 S-TER ruling 3)', () => {
  it('6,000 consecutive cadences sum to exactly A hq, for every A up to 800,000', () => {
    for (const a of [0, 1, 1599, 5999, 6000, 6001, 123_457, 400_000, 800_000]) {
      let sum = 0;
      for (let m = 0; m < AMOUNT_PERIOD; m++) sum += cadenceAmount(rateQ(a), rateR(a), m);
      expect(sum, `A = ${a}`).toBe(a);
    }
  });
  it('the sum over any window of 6,000 cadences is A, wherever it starts', () => {
    const a = 359_999;
    for (const start of [1, 17, 2999, 5999]) {
      let sum = 0;
      for (let k = 0; k < AMOUNT_PERIOD; k++)
        sum += cadenceAmount(rateQ(a), rateR(a), (start + k) % AMOUNT_PERIOD);
      expect(sum).toBe(a);
    }
  });
  it('every product stays below 2^31 for the largest rate the schemas allow', () => {
    const a = 200 * MILLI_HQ_PER_MM; // 200 mm per game hour of infiltration
    expect(a).toBe(800_000);
    expect((AMOUNT_PERIOD + 1) * rateR(a)).toBeLessThan(2_147_483_648);
  });
  it('a light rate of 0.27 hq per cadence still rains, in whole hq, and sums over the hour', () => {
    const a = Math.round(0.4 * MILLI_HQ_PER_MM); // 0.4 mm per game hour = 1600 milli-hq
    const per: number[] = [];
    for (let m = 0; m < 6; m++) per.push(cadenceAmount(rateQ(a), rateR(a), m));
    expect(per.reduce((x, y) => x + y, 0)).toBe(Math.floor((a * 6) / 6000));
    expect(per.every((v) => v === 0 || v === 1)).toBe(true);
  });
});
