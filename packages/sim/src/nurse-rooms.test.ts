/**
 * Nurses carrying a portion search where the hungry larvae are (numbers file 17.6 S1, lane
 * M2-BAL3), not over the bounding box of every BROOD cell.
 */
import { describe, expect, it, vi } from 'vitest';
import { ZoneKind } from '@formicarium/protocol';
import { NurseState } from './nurse.ts';
import { colonyOf, slotsOf, variant, workersOf } from './nest-test-util.ts';
import type { Colony } from './scenario.ts';
import { Kind } from './store.ts';
import { TaskId } from './tasks.ts';

vi.setConfig({ testTimeout: 180_000 });

/**
 * A chamber A (STORE, QUEEN) with two BROOD rooms off it: a big one B (the preferred room) and a
 * small one C. All larvae are put into C, so the preferred room holds none. Brood carrying is off,
 * so the larvae stay where they are.
 */
function bigAndSmall(seed: number): { c: Colony; roomC: number; larvae: number[] } {
  const rt = variant({ piles: false, workers: 40, queens: 0, eggs: 0, larvae: 12, pupae: 0 });
  const rt2 = {
    ...rt,
    tuning: {
      ...rt.tuning,
      nest: { ...rt.tuning.nest, climate: { ...rt.tuning.nest.climate, broodMoveQ16: 0 } },
    },
  };
  const c = colonyOf(rt2, seed);
  c.allocation!.freezeStimuli = true;
  c.nests.storePrey[0] = 1_000_000_000;
  c.nests.storeSugar[0] = 1_000_000_000;
  const g = c.nests.soil;
  for (let cy = 0; cy < 30; cy++)
    for (let cx = 0; cx < 40; cx++)
      if (g.getSoil(0, cx, cy) === 0) {
        const tag = g.getMark(0, cx, cy) >> 4;
        if (tag === ZoneKind.BROOD || tag === ZoneKind.PUPA) g.setMark(0, cx, cy, 0);
      }
  g.carve(0, 80, 10, 24, 24, ZoneKind.BROOD); // B, big
  g.carve(0, 40, 15, 40, 1, 0);
  g.carve(0, 80, 60, 8, 8, ZoneKind.BROOD); // C, small, below B
  g.carve(0, 40, 17, 1, 50, 0);
  g.carve(0, 40, 66, 41, 1, 0);
  g.commitTopology();
  const nav = c.nav!;
  const roomB = nav.rooms.roomAt(0, 90, 20);
  const roomC = nav.rooms.roomAt(0, 84, 64);
  expect(roomB).not.toBe(roomC);
  expect(nav.climate.preferredBrood(0)).toBe(roomB);
  const a = c.sim.world.ants.cols;
  const larvae = slotsOf(c, Kind.BROOD);
  larvae.forEach((l, k) => {
    a.posX[l] = (81 + (k % 6)) * 256;
    a.posY[l] = (61 + Math.floor(k / 6) * 3) * 256;
    a.broodFed[l] = 0;
  });
  return { c, roomC, larvae };
}

describe('SEEK goes to the room with the hungry larvae', () => {
  it('feeds larvae that lie in a small room while a bigger BROOD room is preferred', () => {
    const { c, larvae } = bigAndSmall(5);
    const cols = c.sim.world.ants.cols;
    for (const w of workersOf(c)) c.tasks!.setTask(w, TaskId.NURSE, NurseState.FETCH);
    let fed = 0;
    for (let t = 0; t < 3600; t++) c.sim.step();
    for (const l of larvae) if ((cols.broodFed[l] as number) > 0) fed++;
    expect(fed).toBeGreaterThanOrEqual(larvae.length - 2);
  });
});
