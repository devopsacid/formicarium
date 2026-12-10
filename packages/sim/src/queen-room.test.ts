/** The queen lays into the preferred BROOD room (ADR-006 section 10.3, M2-C open question 5). */
import { describe, expect, it, vi } from 'vitest';
import { ZoneKind } from '@formicarium/protocol';
import { createScenarioSim } from './scenario.ts';
import { Flag, Kind } from './store.ts';

vi.setConfig({ testTimeout: 180_000 });

describe('queen laying with two BROOD rooms', () => {
  it('lays in the preferred room, not at a point of any BROOD-tagged cell', () => {
    const c = createScenarioSim({ seed: 3, scenario: 'm1-colony' });
    c.sim.step();
    const g = c.nests.soil;
    // the chamber keeps its BROOD tag; a second BROOD room B of the same size joins it
    g.carve(0, 80, 10, 20, 20, ZoneKind.BROOD);
    g.carve(0, 40, 15, 40, 1, 0);
    g.commitTopology();
    const nav = c.nav!;
    const preferred = nav.climate.preferredBrood(0);
    expect(preferred).toBeGreaterThan(0);
    expect(nav.rooms.count(0)).toBeGreaterThan(1);
    let laid = 0;
    let inPreferred = 0;
    let last = c.living!.ledger.eggsLaid[0] as number;
    const a = c.sim.world.ants;
    for (let t = 0; t < 6000; t++) {
      c.sim.step();
      const now = c.living!.ledger.eggsLaid[0] as number;
      if (now === last) continue;
      last = now;
      // the egg laid this tick: birthTick is the laying tick
      for (let i = 0; i < a.hwm; i++) {
        if (((a.cols.flags[i] as number) & Flag.ALIVE) === 0 || a.cols.kind[i] !== Kind.BROOD)
          continue;
        if (a.cols.birthTick[i] !== c.sim.nextTick - 1) continue;
        laid++;
        const room = nav.rooms.roomAt(
          0,
          (a.cols.posX[i] as number) >> 8,
          (a.cols.posY[i] as number) >> 8,
        );
        if (room === nav.climate.preferredBrood(0)) inPreferred++;
      }
    }
    expect(laid).toBeGreaterThan(10);
    expect(inPreferred).toBe(laid);
  });
});
