import { describe, expect, it } from 'vitest';
import { loadDefaultRuntime, Nutrient } from './runtime/index.ts';
import { NestStores } from './stores.ts';
import { createScenarioSim } from './scenario.ts';

const rt = loadDefaultRuntime('m1-colony');
const FOOD_SUGAR = 2; // 'sugar'
const FOOD_PREY = 3; // 'prey'

const mk = () => {
  const c = createScenarioSim({ seed: 1, scenario: 'm1-colony', runtime: rt });
  return { c, s: new NestStores(c.nests, rt.foods) };
};

describe('NestStores', () => {
  it('deposits by food into the nutrient column and withdraws exactly', () => {
    const { c, s } = mk();
    s.deposit(0, FOOD_SUGAR, 100_000);
    s.deposit(0, FOOD_PREY, 40_000);
    expect(c.nests.storeSugar[0]).toBe(100_000);
    expect(c.nests.storePrey[0]).toBe(40_000);
    expect(s.withdraw(0, Nutrient.SUGAR, 30_000)).toBe(30_000);
    expect(c.nests.storeSugar[0]).toBe(70_000);
    // asking for more than there is returns what is there
    expect(s.withdraw(0, Nutrient.SUGAR, 1_000_000)).toBe(70_000);
    expect(c.nests.storeSugar[0]).toBe(0);
    expect(s.withdraw(0, Nutrient.SUGAR, 5)).toBe(0);
  });

  it('conserves Amount64 exactly across values beyond 2^32', () => {
    const { c, s } = mk();
    let sum = 0;
    for (let k = 0; k < 5_000; k++) {
      const x = 1_000_000_000 + k * 7;
      s.deposit(0, FOOD_SUGAR, x);
      sum += x;
    }
    expect(sum).toBeGreaterThan(4_294_967_296);
    expect(c.nests.storeSugar[0]).toBe(sum);
    let out = 0;
    for (let k = 0; k < 5_000; k++) out += s.withdraw(0, Nutrient.SUGAR, 999_999_937);
    expect(out + (c.nests.storeSugar[0] as number)).toBe(sum);
    expect(s.total(Nutrient.SUGAR)).toBe(c.nests.storeSugar[0]);
  });

  it('colony totals sum the nests of a colony', () => {
    const { s } = mk();
    s.deposit(0, FOOD_SUGAR, 10);
    expect(s.colonyTotal(0, Nutrient.SUGAR)).toBe(10);
    expect(s.colonyTotal(5, Nutrient.SUGAR)).toBe(0);
  });

  it('rejects non-integer and negative amounts', () => {
    const { s } = mk();
    expect(() => s.deposit(0, FOOD_SUGAR, 1.5)).toThrow();
    expect(() => s.deposit(0, FOOD_SUGAR, -1)).toThrow();
  });
});
