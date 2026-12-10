/** `bench-20k-nest`: its rooms must not sit at the CO2 ceiling (ADR-006 M2-C addendum item 2). */
import { describe, expect, it, vi } from 'vitest';
import { createScenarioSim } from '@formicarium/sim';

vi.setConfig({ testTimeout: 120_000 });

describe('bench-20k-nest ventilation', () => {
  it('has four open entrances and no room at the slowdown ceiling (was 238 to 255, x0.75)', () => {
    const c = createScenarioSim({ seed: 1, scenario: 'bench-20k-nest' });
    c.sim.run(200);
    expect(c.nests.openEntrances(0)).toBe(4);
    const nav = c.nav!;
    let worst = 0;
    for (let r = 1; r <= nav.rooms.count(0); r++) worst = Math.max(worst, nav.climate.co2Q8(0, r));
    // the slowdown starts at the onset (128) and is x0.75 at 255: every room now moves at x0.9 or more
    expect(worst).toBeLessThanOrEqual(175);
    expect(nav.climate.co2SpeedQ8ForIndex(worst)).toBeGreaterThanOrEqual(230);
    expect(nav.rooms.count(0)).toBe(12);
  });
});
