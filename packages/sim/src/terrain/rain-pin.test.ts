/**
 * ster-perf pin (ADR-012 addendum "terrain sim budget ruling"): the state hash of env-garden and
 * env-urban runs with the rain clock forced on, taken on main before the performance ideas and
 * required to stay bit for bit. The literals were produced by `tools/pin` on main `2df52ed`.
 */
import { describe, expect, it } from 'vitest';
import { createScenarioSim } from '../scenario.ts';

const hex = (l: Uint32Array): string =>
  ((l[0] as number) >>> 0).toString(16).padStart(8, '0') +
  ((l[1] as number) >>> 0).toString(16).padStart(8, '0');

function rainHash(scenario: string, antCount: number | undefined, ticks: number): string {
  const c = createScenarioSim({
    seed: 7,
    scenario,
    ...(antCount === undefined ? {} : { antCount }),
  });
  const rain = c.living?.rain;
  if (rain === null || rain === undefined) throw new Error('no rain clock');
  rain.active = 1;
  rain.startTick = 0;
  rain.endTick = 10_000_000;
  rain.intensityQ8 = 256;
  c.sim.run(ticks);
  return hex(c.sim.hash());
}

const PINS: readonly [string, number | undefined, number, string][] = [
  ['env-garden', undefined, 3000, '51056c07c50fcb27'],
  ['env-urban', undefined, 3000, 'c240e4b0ecedb432'],
  ['env-forest', undefined, 3000, '699aeb76be15d93c'],
  ['env-steppe', undefined, 3000, '5e05509792eb9d0e'],
  ['bench-20k-terrain', undefined, 1800, 'e712719911c7617d'],
];

describe('env runs with rain forced on keep their state hash', () => {
  for (const [scenario, ants, ticks, want] of PINS)
    it(`${scenario} ants=${String(ants)} ${ticks} ticks`, () => {
      const got = rainHash(scenario, ants, ticks);
      expect(got).toBe(want);
    }, 300_000);
});
