import { describe, expect, it } from 'vitest';
import { ZoneKind } from '@formicarium/protocol';
import { Field } from './flowfield.ts';
import { createScenarioSim, type Colony } from './scenario.ts';
import { Flag, Kind } from './store.ts';
import { TaskId } from './tasks.ts';
import { Material, soilByte } from './soil.ts';
import { gridOf, harness } from './nav-test-util.ts';

const CM = 256;
const MID = CM / 2;

const ROOMS = [
  '#.##########################',
  '#.##########################',
  '#....#####..3333333...######',
  '#....#####..3333333...######',
  '#....#####..3333333...######',
  '#....................#######',
  '#....#####............######',
  '############################',
];
const out = new Int32Array(2);

describe('steering by fields (ADR-006 section 6.2)', () => {
  it('inside the target room it steers straight at the target, as M1 did', () => {
    const h = harness(gridOf(ROOMS), [1]);
    h.nav.steer(0, Field.STORE, 12 * CM + MID, 2 * CM + MID, 18 * CM, 4 * CM, out);
    expect([out[0], out[1]]).toEqual([18 * CM - (12 * CM + MID), 4 * CM - (2 * CM + MID)]);
  });

  it('in another room it follows the field to the tunnel mouth', () => {
    const h = harness(gridOf(ROOMS), [1]);
    // from the middle of the small room, the store is east: the next cell is toward the tunnel
    h.nav.steer(0, Field.STORE, 2 * CM + MID, 3 * CM + MID, 15 * CM, 3 * CM, out);
    expect(out[0]).toBeGreaterThan(0);
    expect(out[1]).toBeGreaterThanOrEqual(0);
    // in the tunnel it points along it, at the centre of the next cell
    h.nav.steer(0, Field.STORE, 7 * CM + MID, 5 * CM + MID, 15 * CM, 3 * CM, out);
    expect([out[0], out[1]]).toEqual([CM, 0]);
  });

  it('breaks ties in the fixed order N, E, S, W, NE, SE, SW, NW', () => {
    // a one cell corridor with an entrance at each end: east and west of the middle cell cost the same
    const h = harness(gridOf(['.......']), [0, 6]);
    h.nav.steer(0, Field.EXIT, 3 * CM + MID, 0 * CM + MID, 100 * CM, 0, out);
    expect([out[0], out[1]]).toEqual([CM, 0]); // E before W
  });

  it('goes straight at the target when the field is unreachable here or the ant is in rock', () => {
    const g = gridOf(['.....', '.###.', '.....']);
    g.setSoil(0, 2, 0, soilByte(Material.TOPSOIL, 8));
    g.setSoil(0, 2, 2, soilByte(Material.TOPSOIL, 8));
    const h = harness(g, [0]);
    // the cells right of x = 2 are cut off from the entrance
    expect(h.nav.fields.data(0, Field.EXIT)[g.index(4, 1)]).toBe(65_535);
    h.nav.steer(0, Field.EXIT, 4 * CM + MID, 1 * CM + MID, 0, 0, out);
    expect([out[0], out[1]]).toEqual([-(4 * CM + MID), -(1 * CM + MID)]);
    h.nav.steer(0, Field.EXIT, 2 * CM + MID, 1 * CM + MID, 100, 100, out); // in rock
    expect([out[0], out[1]]).toEqual([100 - (2 * CM + MID), 100 - (1 * CM + MID)]);
  });

  it('line of sight is a cell walk: clear in a room, blocked by rock', () => {
    const h = harness(gridOf(ROOMS), [1]);
    expect(h.nav.canSee(0, 2 * CM, 2 * CM, 4 * CM, 6 * CM)).toBe(true);
    expect(h.nav.canSee(0, 2 * CM, 3 * CM, 14 * CM, 3 * CM)).toBe(false); // through the wall
    expect(h.nav.canSee(0, 6 * CM, 5 * CM + MID, 12 * CM, 5 * CM + MID)).toBe(true); // along the tunnel
  });
});

describe('tunnel congestion (ADR-006 section 6.1)', () => {
  it('an ant in a tunnel bucket over capacity is slowed, a room is not', () => {
    const h = harness(gridOf(ROOMS), [1]);
    expect(h.nav.tunnelCapacityAt(0, 7 * CM + MID, 5 * CM + MID)).toBe(5);
    expect(h.nav.tunnelCapacityAt(0, 2 * CM + MID, 3 * CM + MID)).toBe(0);
    expect(h.nav.tunnelCapacityAt(0, 0, 0)).toBe(0); // rock
    expect(h.nav.tunnelCapacityAt(0, -5, 10)).toBe(0); // outside
  });
});

/** m1-colony with a second room and a tunnel: the only STORE is in room B. */
function twoRoomColony(seed: number): { c: Colony; roomA: number; roomB: number } {
  const c = createScenarioSim({ seed, scenario: 'm1-colony' });
  c.sim.step();
  const g = c.nests.soil;
  // retag the chamber's store zone, then dig room B (20 x 20 cells at x 80..99) and a tunnel
  const n = c.nests;
  for (let cy = 0; cy < 30; cy++)
    for (let cx = 0; cx < 40; cx++)
      if (g.getSoil(0, cx, cy) === 0 && g.getMark(0, cx, cy) >> 4 === ZoneKind.STORE)
        g.setMark(0, cx, cy, 0);
  g.carve(0, 80, 10, 20, 20, ZoneKind.STORE);
  g.carve(0, 40, 15, 40, 1, 0);
  g.commitTopology();
  expect(n.zoneIndexOfKind(0, ZoneKind.STORE)).toBe(0);
  const nav = c.nav!;
  return { c, roomA: nav.rooms.roomAt(0, 10, 10), roomB: nav.rooms.roomAt(0, 90, 20) };
}

describe('a nurse crosses a two-room nest by a tunnel', () => {
  it('walks from the chamber to the store room and back, and never stands in rock', () => {
    const { c, roomA, roomB } = twoRoomColony(3);
    expect(roomA).toBeGreaterThan(0);
    expect(roomB).toBeGreaterThan(0);
    expect(roomA).not.toBe(roomB);
    const a = c.sim.world.ants;
    const both = new Set<number>();
    const seenA = new Set<number>();
    const seenB = new Set<number>();
    let nurseCrossings = 0;
    for (let t = 0; t < 3000; t++) {
      c.sim.step();
      for (let i = 0; i < a.hwm; i++) {
        if (((a.cols.flags[i] as number) & Flag.ALIVE) === 0 || a.cols.kind[i] !== Kind.WORKER)
          continue;
        if (a.cols.layer[i] !== 2) continue; // foragers outside
        const cx = (a.cols.posX[i] as number) >> 8;
        const cy = (a.cols.posY[i] as number) >> 8;
        expect(c.nests.soil.passable(0, cx, cy)).toBe(true);
        const room = c.nav!.rooms.roomAt(0, cx, cy);
        const id = a.idOf(i);
        if (room === roomA) seenA.add(id);
        if (room === roomB) {
          seenB.add(id);
          if (seenA.has(id) && !both.has(id) && a.cols.task[i] === TaskId.NURSE) {
            both.add(id);
            nurseCrossings++;
          }
        }
      }
    }
    expect(seenB.size).toBeGreaterThan(0);
    expect(nurseCrossings).toBeGreaterThan(0);
  });
});
