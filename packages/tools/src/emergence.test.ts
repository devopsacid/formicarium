import { describe, expect, it } from 'vitest';
import { formatEmergence, runEmergence } from './emergence.ts';

describe('emergence (short version of `pnpm test:emergence`)', () => {
  it(
    'in all three two-sources layouts the nearer pile gets over 80 % of the food traffic',
    () => {
      const result = runEmergence({ group: 'two-sources', seeds: 4, warmupTicks: 3000, measureTicks: 3000 });
      expect(result.layouts).toHaveLength(3);
      for (const layout of result.layouts) {
        expect(layout.seeds).toHaveLength(4);
        expect(layout.meanShare).toBeGreaterThan(0.8);
        expect(layout.passed).toBeGreaterThanOrEqual(3);
        for (const s of layout.seeds) expect(s.nearPickups + s.farPickups).toBeGreaterThan(20);
      }
      expect(result.ok).toBe(true);
      expect(formatEmergence(result)).toMatch(/two-sources.*seed 1.*share/s);
    },
    120_000,
  );

  it('reports failure when the gate is not met (mutation check: no trail laying)', () => {
    // with a tiny deposit the colony cannot form a trail and the traffic stays near 50/50
    const result = runEmergence({
      group: 'two-sources',
      seeds: 2,
      warmupTicks: 1500,
      measureTicks: 1500,
      tune: (t) => {
        t.ant.foodDepositUnits = 0;
      },
    });
    expect(result.ok).toBe(false);
  }, 120_000);

  it('rejects an unknown group', () => {
    expect(() => runEmergence({ group: 'nope', seeds: 1, warmupTicks: 1, measureTicks: 1 })).toThrow(/nope/);
  });
});
