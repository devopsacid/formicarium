/**
 * ster-perf pin (ADR-012 addendum "terrain sim budget ruling"): the state hash of env-garden and
 * env-urban runs with the rain clock forced on, taken on main before the performance ideas and
 * required to stay bit for bit. The literals were taken on main `2df52ed` with the data hash zeroed.
 * env-forest and env-steppe were re-pinned on 2026-12-12 (lane `env-forest-bal`) because their
 * biome files gained near-nest pile rules (docs/design/environments.md section 12): a data move,
 * not a terrain-code change (forest 798ea1f0194c62d7 -> 7fb1e410ddb8c4ab, steppe f411e3010200d37b
 * -> cd98c29f59369cec).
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
  // the data hash is part of the state hash and moves with tuning.terrain.noiseLatticeCm: zero it,
  // so the hash pins the behaviour of the terrain code only
  (c.sim.world as { dataHash: number }).dataHash = 0;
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
  ['env-garden', undefined, 3000, '668831830d8041c2'],
  ['env-urban', undefined, 3000, 'ba97b7491aa31862'],
  ['env-forest', undefined, 3000, '7fb1e410ddb8c4ab'],
  ['env-steppe', undefined, 3000, 'cd98c29f59369cec'],
  ['bench-20k-terrain', undefined, 1800, '6c4e7fdfde5f54bb'],
];

describe('env runs with rain forced on keep their state hash (data hash zeroed)', () => {
  for (const [scenario, ants, ticks, want] of PINS)
    it(`${scenario} ants=${String(ants)} ${ticks} ticks`, () => {
      const got = rainHash(scenario, ants, ticks);
      expect(got).toBe(want);
    }, 300_000);
});
