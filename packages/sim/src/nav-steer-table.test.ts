/**
 * The per-cell next-step table of `NestNavigation.steer` (ADR-003 addendum, M3-SPEED-A): it must
 * choose exactly what the neighbour scan chose, on random sections with rock, edges, ties,
 * unreachable cells and after topology changes.
 */
import { describe, expect, it } from 'vitest';
import { FIELD_COUNT, UNREACHABLE } from './flowfield.ts';
import { SoilGrid, Material, markByte, SOIL_HEADROOM } from './soil.ts';
import { harness, randomSection, stream, type Harness } from './nav-test-util.ts';

const STEP_X = [0, 1, 0, -1, 1, 1, -1, -1];
const STEP_Y = [-1, 0, 1, 0, -1, 1, 1, -1];
const AIR = 0x100;

/** The scan the table replaced (ADR-006 6.2: first lowest of N, E, S, W, NE, SE, SW, NW). */
function reference(
  h: Harness,
  row: number,
  field: number,
  x: number,
  y: number,
  tx: number,
  ty: number,
  out: Int32Array,
): void {
  const g = h.grid;
  out[0] = tx - x;
  out[1] = ty - y;
  const cx = x >> 8;
  const cy = y >> 8;
  const w = g.width(row);
  const d = g.depth(row);
  if (cx < 0 || cy < 0 || cx >= w || cy >= d) return;
  const stride = g.stride;
  const idx = (cy + SOIL_HEADROOM) * stride + cx;
  const f = h.nav.fields.data(row, field);
  const v = f[idx] as number;
  if (v === UNREACHABLE || v === 0) return;
  const ids = h.nav.rooms.ids(row);
  const rid = ids[idx] as number;
  if (rid !== 0) {
    const tcx = tx >> 8;
    const tcy = ty >> 8;
    if (
      tcx >= 0 &&
      tcy >= 0 &&
      tcx < w &&
      tcy < d &&
      ids[(tcy + SOIL_HEADROOM) * stride + tcx] === rid
    )
      return;
  }
  const state = h.nav.fields.state(row);
  let best = v;
  let bk = -1;
  for (let k = 0; k < 8; k++) {
    const dx = STEP_X[k] as number;
    const dy = STEP_Y[k] as number;
    const nx = cx + dx;
    const ny = cy + dy;
    if (nx < 0 || ny < 0 || nx >= w || ny >= d) continue;
    const nv = f[idx + dy * stride + dx] as number;
    if (nv >= best) continue;
    if (k >= 4 && ((state[idx + dx] as number) & AIR) === 0) continue;
    if (k >= 4 && ((state[idx + dy * stride] as number) & AIR) === 0) continue;
    best = nv;
    bk = k;
  }
  if (bk < 0) return;
  out[0] = (cx + (STEP_X[bk] as number)) * 256 + 128 - x;
  out[1] = (cy + (STEP_Y[bk] as number)) * 256 + 128 - y;
}

function compareAll(h: Harness, next: () => number, label: string): number {
  const g = h.grid;
  const w = g.width(0);
  const d = g.depth(0);
  const a = new Int32Array(2);
  const b = new Int32Array(2);
  let moved = 0;
  for (let field = 0; field < FIELD_COUNT; field++)
    // one cell margin outside the section too
    for (let cy = -1; cy <= d; cy++)
      for (let cx = -1; cx <= w; cx++)
        for (let s = 0; s < 2; s++) {
          const x = cx * 256 + (next() % 256);
          const y = cy * 256 + (next() % 256);
          const tx = (next() % (w * 256 + 512)) - 256;
          const ty = (next() % (d * 256 + 512)) - 256;
          reference(h, 0, field, x, y, tx, ty, a);
          h.nav.steer(0, field, x, y, tx, ty, b);
          if (a[0] !== b[0] || a[1] !== b[1])
            expect([b[0], b[1]], `${label} f${field} cell ${cx},${cy}`).toEqual([a[0], a[1]]);
          if (a[0] !== tx - x || a[1] !== ty - y) moved++;
        }
  return moved;
}

describe('the next-step table equals the neighbour scan', () => {
  it('on random sections, every field, every cell and the edges', () => {
    let moved = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const next = stream(seed * 7919);
      const w = 20 + (seed % 5) * 7;
      const d = 14 + (seed % 3) * 6;
      const g = new SoilGrid(1, w, d);
      randomSection(g, 0, w, d, next, 30 + (seed % 4) * 9);
      const ent = [next() % w, next() % w];
      for (const cx of ent) g.setSoil(0, cx, 0, 0);
      const h = harness(g, ent);
      moved += compareAll(h, stream(seed), `seed ${seed}`);
      // entries are computed once per cell and commit, not per steer: a second pass is all hits
      const built = h.nav.stats.tableBuilds;
      expect(built).toBeGreaterThan(0);
      expect(built).toBeLessThanOrEqual(w * d * FIELD_COUNT);
      compareAll(h, stream(seed), `seed ${seed} again`);
      expect(h.nav.stats.tableBuilds).toBe(built);
    }
    expect(moved).toBeGreaterThan(500); // the table path is exercised, not only the early exits
  });

  it('stays equal after opened cells, closed cells, retags and a re-commit', () => {
    const next = stream(99_991);
    const g = new SoilGrid(1, 32, 22);
    randomSection(g, 0, 32, 22, next, 45);
    g.setSoil(0, 4, 0, 0);
    const h = harness(g, [4]);
    for (let k = 0; k < 60; k++) {
      const cx = next() % 32;
      const cy = next() % 22;
      const r = next() % 4;
      if (r === 0) g.setSoil(0, cx, cy, (Material.LOOSE << 4) | 8);
      else if (r === 1) g.setSoil(0, cx, cy, 0);
      else if (r === 2) g.setMark(0, cx, cy, markByte(next() % 12, g.getMark(0, cx, cy) & 15));
      else g.setMark(0, cx, cy, g.getMark(0, cx, cy) ^ 1);
      g.commitTopology();
      compareAll(h, next, `step ${k}`);
    }
  });

  it('a navigation rebuilt from the same planes (a loaded save) steers identically', () => {
    const next = stream(1234);
    const g = new SoilGrid(1, 30, 20);
    randomSection(g, 0, 30, 20, next, 42);
    g.setSoil(0, 7, 0, 0);
    const h1 = harness(g, [7]);
    const a = new Int32Array(2);
    const b = new Int32Array(2);
    // a second, freshly built navigation over the same grid stands for a load
    const h2 = harness(g, [7]);
    for (let field = 0; field < FIELD_COUNT; field++)
      for (let k = 0; k < 400; k++) {
        const x = next() % (30 * 256);
        const y = next() % (20 * 256);
        const tx = next() % (30 * 256);
        const ty = next() % (20 * 256);
        h1.nav.steer(0, field, x, y, tx, ty, a);
        h2.nav.steer(0, field, x, y, tx, ty, b);
        expect([a[0], a[1]]).toEqual([b[0], b[1]]);
      }
  });
});
