import { describe, expect, it } from 'vitest';
import { Feature, TERRAIN_CELL_PU } from './constants.ts';
import { flatWorld, paint, terrainRuntime } from './test-util.ts';

const rt = terrainRuntime('env-garden', 7);
const CELL = TERRAIN_CELL_PU;

function walled() {
  const w = flatWorld(rt, 64, 64, Feature.BARE);
  paint(w.sim, 20, 0, 2, 64, Feature.WALL); // a vertical wall, cells x 20..21
  return w;
}

function run(
  sim: ReturnType<typeof walled>['sim'],
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  h: number,
) {
  const p = new Int32Array([x0, y0, x1, y1, h]);
  sim.sweep(p);
  return { x: p[2]!, y: p[3]!, h: p[4]! };
}

describe('the surface sweep (ADR-012 2.4 item 2)', () => {
  it('a step inside one cell is untouched', () => {
    const { sim } = walled();
    expect(run(sim, 100, 100, 150, 120, 0)).toEqual({ x: 150, y: 120, h: 0 });
  });
  it('stops at the edge of the last free cell and reflects the heading on the blocked axis', () => {
    const { sim } = walled();
    const x0 = 19 * CELL + 400;
    const r = run(sim, x0, 5000, x0 + 300, 5000, 0); // heading east into the wall at x = 20 * CELL
    expect(r.x).toBe(20 * CELL - 1);
    expect(r.y).toBe(5000);
    expect(r.h).toBe(32_768); // east becomes west
    expect(sim.featureAt(r.x, r.y)).not.toBe(Feature.WALL);
  });
  it('slides along the other axis after the reflection', () => {
    const { sim } = walled();
    const x0 = 19 * CELL + 500;
    const r = run(sim, x0, 5000, x0 + 300, 5600, 4000); // east and south
    expect(r.x).toBe(20 * CELL - 1);
    expect(r.y).toBeGreaterThan(5000);
    expect(r.h).toBe((32_768 - 4000) & 0xffff);
  });
  it('a far step (dt = 5, five times a normal step) never ends in a WALL cell', () => {
    const { sim } = walled();
    for (let k = 0; k < 400; k++) {
      const x0 = 19 * CELL + ((k * 7) % CELL);
      const y0 = 3000 + k * 40;
      const r = run(sim, x0, y0, x0 + 3 * CELL + k, y0 + ((k * 37) % 900) - 450, 0);
      expect(sim.featureAt(r.x, r.y)).not.toBe(Feature.WALL);
    }
  });
  it('a corner reflects both axes', () => {
    const w = flatWorld(rt, 64, 64, Feature.BARE);
    paint(w.sim, 11, 10, 1, 1, Feature.WALL); // one blocked cell diagonal to the start
    paint(w.sim, 10, 11, 1, 1, Feature.WALL);
    paint(w.sim, 11, 11, 1, 1, Feature.WALL);
    const r = run(w.sim, 10 * CELL + 500, 10 * CELL + 500, 11 * CELL + 100, 11 * CELL + 100, 8192);
    expect(w.sim.featureAt(r.x, r.y)).toBe(Feature.BARE);
    expect(r.h).not.toBe(8192);
  });
  it('an ant that starts inside a blocked cell may leave it', () => {
    const { sim } = walled();
    const r = run(sim, 20 * CELL + 100, 5000, 18 * CELL, 5000, 32_768);
    expect(r.x).toBe(18 * CELL);
  });
  it('water deeper than the block depth is blocked for entry, shallower is not', () => {
    const { sim, planes } = flatWorld(rt, 64, 64, Feature.BARE);
    planes.waterHq[1] = 20; // the environment cell right of the first one: 5 mm
    sim.wetCellCount = 1;
    sim.refreshWater();
    const entry = 8 * CELL; // first terrain cell of environment cell 1
    const r = run(sim, entry - 100, 600, entry + 100, 600, 0);
    expect(r.x).toBe(entry - 1);
    planes.waterHq[1] = 6; // 1.5 mm, under the 2 mm block depth
    sim.refreshWater();
    const ok = run(sim, entry - 100, 600, entry + 100, 600, 0);
    expect(ok.x).toBe(entry + 100);
  });
});
