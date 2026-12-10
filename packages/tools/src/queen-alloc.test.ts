/** A queen relocation (start, walk, seat, egg) and the reseed of the QUEEN field allocate no buffers (ADR-006 M2-BAL3, S2). */
import { describe, expect, it, vi } from 'vitest';
import { ZoneKind } from '@formicarium/protocol';
import { Flag, Kind, createScenarioSim } from '@formicarium/sim';

vi.setConfig({ testTimeout: 180_000 });

describe('the queen walk allocates no buffers', () => {
  it('a full relocation and 100 reseeds leave the typed-array total alone', () => {
    const c = createScenarioSim({ seed: 3, scenario: 'm1-colony' });
    c.sim.step();
    const g = c.nests.soil;
    for (let cy = 0; cy < 30; cy++)
      for (let cx = 0; cx < 40; cx++)
        if (g.getSoil(0, cx, cy) === 0) {
          const tag = g.getMark(0, cx, cy) >> 4;
          if (tag === ZoneKind.BROOD || tag === ZoneKind.PUPA) g.setMark(0, cx, cy, 0);
        }
    g.carve(0, 80, 10, 20, 20, ZoneKind.BROOD);
    g.carve(0, 40, 15, 40, 1, 0);
    g.commitTopology();
    const nav = c.nav!;
    const a = c.sim.world.ants;
    let q = -1;
    for (let i = 0; i < a.hwm; i++)
      if (((a.cols.flags[i] as number) & Flag.ALIVE) !== 0 && a.cols.kind[i] === Kind.QUEEN) q = i;
    c.nests.storePrey[0] = 1_000_000_000;
    for (let t = 0; t < 200; t++) c.sim.step();
    for (let r = 0; r < 20; r++) nav.reseed(0); // warm up
    const before = process.memoryUsage();
    for (let t = 1; t <= 4500; t++) c.sim.step();
    for (let r = 0; r < 100; r++) nav.reseed(0);
    const after = process.memoryUsage();
    const room = nav.rooms.roomAt(
      0,
      (a.cols.posX[q] as number) >> 8,
      (a.cols.posY[q] as number) >> 8,
    );
    expect(room).toBe(nav.rooms.roomAt(0, 90, 20));
    expect(a.cols.taskTarget[q]).toBe(0);
    // living ants, eggs and the spawn queue grow the heap a little; the typed-array total must not move
    expect(after.arrayBuffers - before.arrayBuffers).toBeLessThan(65_536);
  });
});
