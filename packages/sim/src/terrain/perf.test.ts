/** ster-perf (ADR-012 budget ruling): the packed word, the clear and deep bytes, the lattice tuning. */
import { describe, expect, it } from 'vitest';
import { ENV_CELL_PU, Feature, TERRAIN_CELL_PU } from './constants.ts';
import { PACK_BLOCKS, PACK_WALK_MASK } from './planes.ts';
import { flatWorld, paint, terrainRuntime } from './test-util.ts';

const rt = terrainRuntime('env-garden', 7);

describe('packed static word (idea 1)', () => {
  it('holds walkQ8, both signed grades and the blocks bit without bleeding', () => {
    const { planes, sim } = flatWorld(rt, 32, 32, Feature.WALL);
    for (const [gx, gy] of [
      [0, 0],
      [127, -127],
      [-127, 127],
      [-1, -1],
      [64, -64],
    ] as const) {
      planes.setGrade(5, gx, gy);
      sim.refreshStatic();
      expect(planes.gradX(5)).toBe(gx);
      expect(planes.gradY(5)).toBe(gy);
      expect((planes.packed[5] as number) & PACK_WALK_MASK).toBe(rt.walkQ8[Feature.WALL]);
      expect(((planes.packed[5] as number) & PACK_BLOCKS) !== 0).toBe(true);
    }
    paint(sim, 0, 0, 32, 32, Feature.PLANT); // the widest walk factor, not blocking
    expect((planes.packed[5] as number) & PACK_WALK_MASK).toBe(rt.walkQ8[Feature.PLANT]);
    expect(((planes.packed[5] as number) & PACK_BLOCKS) !== 0).toBe(false);
    expect(Math.max(...rt.walkQ8)).toBeLessThanOrEqual(PACK_WALK_MASK);
  });
});

describe('clear and deep bytes (ideas 2 to 4)', () => {
  it('a long step is never short-cut, a step beside a wall still runs the DDA', () => {
    const w = flatWorld(rt, 96, 96, Feature.BARE);
    paint(w.sim, 24, 0, 2, 96, Feature.WALL);
    const long = new Int32Array([100, 600, 100 + 4 * ENV_CELL_PU, 600, 0]);
    w.sim.sweep(long);
    expect(long[2]).toBe(24 * TERRAIN_CELL_PU - 1); // the DDA still stops it at the wall
    const near = new Int32Array([4 * TERRAIN_CELL_PU, 600, 4 * TERRAIN_CELL_PU + 1000, 600, 0]);
    w.sim.sweep(near);
    expect(near[2]).toBe(4 * TERRAIN_CELL_PU + 1000); // short of the wall: untouched
    const far = new Int32Array([60 * TERRAIN_CELL_PU, 100, 60 * TERRAIN_CELL_PU + 60, 120, 777]);
    w.sim.sweep(far); // a clear environment cell: returned at once with the step as given
    expect([far[2], far[3], far[4]]).toEqual([60 * TERRAIN_CELL_PU + 60, 120, 777]);
  });
  it('the deep gate follows the water plane after a refresh, and only for deep water', () => {
    const w = flatWorld(rt, 64, 64, Feature.BARE);
    const gate = w.sim.deepGate;
    expect(w.sim.envWidth).toBe(8);
    w.planes.waterHq[9] = 6; // 1.5 mm: shallow
    w.sim.refreshWater();
    expect(gate[9]).toBe(0);
    w.planes.waterHq[9] = 20; // 5 mm: deep
    w.sim.refreshWater();
    expect(gate[9]).toBe(1);
    expect(gate[8]).toBe(0);
    w.planes.waterHq[9] = 0;
    w.sim.refreshWater();
    expect(gate[9]).toBe(0);
  });
  it('the noise lattice is 48 cm in the tuning, 24 terrain cells at run time', () => {
    expect(rt.noiseLatticeCells).toBe(24);
  });
});
