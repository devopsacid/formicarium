import { describe, expect, it } from 'vitest';
import { getScenario } from '@formicarium/data';
import {
  EMERGENCE_MIN_LIFT,
  formatEmergence,
  runEmergence,
  summarise,
  type SeedResult,
} from './emergence.ts';

function seeds(shares: number[], total = 100): SeedResult[] {
  return shares.map((share, i) => {
    const near = Math.round(share * total);
    return {
      seed: i + 1,
      nearPickups: near,
      farPickups: total - near,
      share: near / total,
      pass: near / total > 0.8,
    };
  });
}

describe('emergence verdicts (synthetic seeds)', () => {
  const gate = getScenario('two-sources');
  const high = seeds(new Array(10).fill(0.95));

  it('a gated layout passes with a high share and a lift over the no-trail control', () => {
    const r = summarise(gate, high, seeds(new Array(10).fill(0.6)));
    expect(r.ok).toBe(true);
    expect(r.lift).toBeCloseTo(0.35, 5);
  });

  it('a gated layout fails when distance alone gives the same share (lift under the margin)', () => {
    const r = summarise(gate, high, seeds(new Array(10).fill(0.93)));
    expect(r.pooledShare).toBeGreaterThan(0.8);
    expect(r.lift).toBeLessThan(EMERGENCE_MIN_LIFT);
    expect(r.ok).toBe(false);
  });

  it('a gated layout still needs the share and the seed fraction', () => {
    const low = summarise(gate, seeds(new Array(10).fill(0.7)), seeds(new Array(10).fill(0.4)));
    expect(low.ok).toBe(false);
    const nineOfTen = summarise(
      gate,
      seeds([...new Array(9).fill(0.95), 0.5]),
      seeds(new Array(10).fill(0.5)),
    );
    expect(nineOfTen.ok).toBe(true);
    const eightOfTen = summarise(
      gate,
      seeds([...new Array(8).fill(0.97), 0.5, 0.5]),
      seeds(new Array(10).fill(0.5)),
    );
    expect(eightOfTen.ok).toBe(false);
  });

  it('counts near-pile wins and seeds locked onto one pile in either direction', () => {
    const r = summarise(gate, seeds([0.95, 0.05, 0.5, 0.6, 0.3]));
    expect(r.nearWins).toBe(2); // 0.5 is a tie, not a win
    expect(r.lockedIn).toBe(2);
  });

  it('the equal-distance layout passes only when the pooled share is within 35-65 %', () => {
    const equal = getScenario('two-sources-equal');
    expect(summarise(equal, seeds([0.9, 0.1, 0.95, 0.05])).ok).toBe(true); // locks in, pooled 50 %
    expect(summarise(equal, seeds([0.9, 0.9, 0.95, 0.85])).ok).toBe(false); // a bias to pile 0
    expect(summarise(equal, seeds([0.1, 0.1, 0.2, 0.1])).ok).toBe(false);
  });

  it('the ratio 1.2 layout is reported and never gates', () => {
    const reported = getScenario('two-sources-ratio12');
    expect(
      summarise(reported, seeds(new Array(10).fill(0.5)), seeds(new Array(10).fill(0.5))).ok,
    ).toBe(true);
  });
});

describe('emergence (short version of `pnpm test:emergence`)', () => {
  it('gated layouts: near pile over 80 % with a lift over the no-trail control; equal layout splits', () => {
    const result = runEmergence({
      group: 'two-sources',
      seeds: 3,
      warmupTicks: 2000,
      measureTicks: 2000,
    });
    expect(result.layouts.map((l) => l.role).sort()).toEqual([
      'equal',
      'gate',
      'gate',
      'gate',
      'reported',
    ]);
    for (const layout of result.layouts) {
      expect(layout.seeds).toHaveLength(3);
      expect(layout.control?.seeds).toHaveLength(3);
      if (layout.role !== 'gate') continue;
      expect(layout.meanShare).toBeGreaterThan(0.8);
      expect(layout.passed).toBe(3);
      expect(layout.lift).toBeGreaterThan(0.1);
      for (const s of layout.seeds) expect(s.nearPickups + s.farPickups).toBeGreaterThan(20);
    }
    // three seeds are too few to judge the equal layout's pooled share (a lock-in decides it);
    // the 20-seed run in `pnpm test:emergence` gates it
    expect(result.layouts.find((l) => l.role === 'equal')?.control?.seeds).toHaveLength(3);
    const text = formatEmergence(result);
    expect(text).toMatch(/two-sources.*seed 1.*share/s);
    expect(text).toMatch(/no-trail control/);
    expect(text).toMatch(/\| layout \| role \|/);
  }, 600_000);

  it('reports failure when the gate is not met (mutation check: no trail laying)', () => {
    // with no deposit the colony cannot form a trail: no lift over distance alone
    const result = runEmergence({
      group: 'two-sources',
      seeds: 2,
      warmupTicks: 1500,
      measureTicks: 1500,
      controls: false,
      tune: (t) => {
        t.ant.foodDepositUnits = 0;
      },
    });
    expect(result.ok).toBe(false);
  }, 300_000);

  it('rejects an unknown group', () => {
    expect(() =>
      runEmergence({ group: 'nope', seeds: 1, warmupTicks: 1, measureTicks: 1 }),
    ).toThrow(/nope/);
  });
});
