/**
 * Helpers of the navigation tests (rooms, flow fields, climate): small sections drawn as text, a
 * seeded random section generator and an independent reference for the distance fields.
 */
import { SOIL_HEADROOM, SoilGrid, Material, GRAINS_PER_CELL, markByte, soilByte } from './soil.ts';

/**
 * A one-row soil grid whose section is drawn as text, one string per soil row: `#` topsoil, `.`
 * air, a digit `1`..`9` or a letter `a`..`f` air with that tag (hex digit).
 */
export function gridOf(lines: readonly string[], extraCols = 0): SoilGrid {
  const w = lines.reduce((m, l) => Math.max(m, l.length), 1) + extraCols;
  const g = new SoilGrid(1, w, Math.max(1, lines.length));
  g.beginSection(0, w, lines.length);
  g.fillMaterial(0, Material.TOPSOIL);
  lines.forEach((line, cy) => {
    for (let cx = 0; cx < line.length; cx++) {
      const ch = line[cx] as string;
      if (ch === '#') continue;
      g.setSoil(0, cx, cy, 0);
      const tag = ch === '.' ? 0 : parseInt(ch, 16);
      if (tag > 0) g.setMark(0, cx, cy, markByte(tag, 0));
    }
  });
  return g;
}

/** A xorshift stream (tests only), so random sections are the same everywhere. */
export function stream(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s;
  };
}

/** Fill a grid row with random air (density `airPct`), some tags and a few DIG and FILL marks. */
export function randomSection(
  g: SoilGrid,
  row: number,
  w: number,
  d: number,
  next: () => number,
  airPct: number,
): void {
  g.beginSection(row, w, d);
  g.fillMaterial(row, Material.TOPSOIL);
  for (let cy = 0; cy < d; cy++)
    for (let cx = 0; cx < w; cx++) {
      if (next() % 100 < airPct) g.setSoil(row, cx, cy, 0);
    }
  // a few blobs of air so that real rooms exist
  for (let k = 0; k < 4; k++) {
    const bx = next() % w;
    const by = next() % d;
    const bw = 3 + (next() % 6);
    const bh = 3 + (next() % 5);
    g.carve(row, bx, by, Math.min(bw, w - bx), Math.min(bh, d - by), 0);
  }
  for (let cy = 0; cy < d; cy++)
    for (let cx = 0; cx < w; cx++) {
      const r = next() % 100;
      if (g.getSoil(row, cx, cy) === 0) {
        if (r < 14) g.setMark(row, cx, cy, markByte(1 + (next() % 10), 0));
        else if (r < 16) g.setMark(row, cx, cy, markByte(0, 2)); // FILL
      } else if (r < 3) g.setMark(row, cx, cy, markByte(0, 1)); // DIG
    }
}

export const COST_ORTHO = 2;
export const COST_DIAG = 3;

/**
 * Reference distances: Bellman-Ford style sweeps to a fixed point over air cells of the section,
 * orthogonal step 2, diagonal 3 (both orthogonal neighbours must be air), saturating at 65,534,
 * 65,535 unreachable. Returns costs by plane index. Independent of the production code.
 */
export function referenceField(
  g: SoilGrid,
  row: number,
  isSeed: (cx: number, cy: number) => boolean,
): Uint16Array {
  const w = g.width(row);
  const d = g.depth(row);
  const out = new Uint16Array(g.stride * g.rowsAllocated).fill(65_535);
  const air = (cx: number, cy: number): boolean => g.passable(row, cx, cy);
  for (let cy = 0; cy < d; cy++)
    for (let cx = 0; cx < w; cx++) if (air(cx, cy) && isSeed(cx, cy)) out[g.index(cx, cy)] = 0;
  const steps: [number, number, number][] = [
    [0, -1, 2],
    [1, 0, 2],
    [0, 1, 2],
    [-1, 0, 2],
    [1, -1, 3],
    [1, 1, 3],
    [-1, 1, 3],
    [-1, -1, 3],
  ];
  let changed = true;
  while (changed) {
    changed = false;
    for (let cy = 0; cy < d; cy++)
      for (let cx = 0; cx < w; cx++) {
        if (!air(cx, cy)) continue;
        let best = out[g.index(cx, cy)] as number;
        for (const [dx, dy, c] of steps) {
          const nx = cx + dx;
          const ny = cy + dy;
          if (!air(nx, ny)) continue;
          if (dx !== 0 && dy !== 0 && (!air(cx + dx, cy) || !air(cx, cy + dy))) continue;
          const nv = out[g.index(nx, ny)] as number;
          if (nv === 65_535) continue;
          const v = Math.min(nv + c, 65_534);
          if (v < best) best = v;
        }
        if (best < (out[g.index(cx, cy)] as number)) {
          out[g.index(cx, cy)] = best;
          changed = true;
        }
      }
  }
  return out;
}

export { SOIL_HEADROOM, GRAINS_PER_CELL, soilByte };

// ---- a navigation harness over a bare grid ----
import { TUNING } from '@formicarium/data';
import { NestTable } from './nest.ts';
import { WorldTables, EntranceFlag } from './world.ts';
import { loadNestTuning } from './runtime/index.ts';
import { NestNavigation } from './flowfield.ts';

export const NEST_TUNING = loadNestTuning(TUNING);

export interface Harness {
  grid: SoilGrid;
  nests: NestTable;
  nav: NestNavigation;
}

/**
 * A nest row 0 over `grid`, with entrances (ground-row cells; the first is the main one) and a
 * navigation system registered as a topology consumer. Planes are committed once.
 */
export function harness(
  grid: SoilGrid,
  entrances: readonly number[] = [],
  temp = 25 * 256,
): Harness {
  const world = new WorldTables(1_000_000, 1_000_000, 2);
  const nests = new NestTable(world, grid);
  nests.add({
    colony: 0,
    active: true,
    sectionW: grid.width(0),
    sectionD: grid.depth(0),
    anchorXPu: 0,
    anchorYPu: 0,
    axisBam: 0,
    middenXPu: 0,
    middenYPu: 0,
  });
  entrances.forEach((cx, k) =>
    nests.registerEntrance(0, cx, EntranceFlag.OPEN | (k === 0 ? EntranceFlag.MAIN : 0)),
  );
  const nav = new NestNavigation(nests, NEST_TUNING, { surfaceTempCQ8: temp });
  grid.commitTopology();
  // beginSection flagged the row before the nest existed: make sure one commit ran
  nav.commit(0);
  return { grid, nests, nav };
}
