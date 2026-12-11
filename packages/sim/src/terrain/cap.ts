/**
 * The cap hook of section fill (ADR-012 2.5 and the S-TER ruling 4): when a nest row's section is
 * filled, each column maps to its surface point by the section axis (ADR-006 section 2). If the
 * feature kind there has a `capMaterial`, rows `0 ... min(capDepthCm, D) - 1` of that column
 * become that material: STONE under STONE and PAVING, BEDROCK (the footing) under WALL. A
 * deterministic generation step; no tick work.
 */
import type { NestTable } from '../nest.ts';
import { GRAINS_PER_CELL, soilByte } from '../soil.ts';
import type { TerrainSim } from './sim.ts';

const CELL_PU = 256;

/**
 * Cap the columns of `row`, except `[skipFrom, skipTo)` (the columns a founding queen is about
 * to dig). Returns the number of columns capped.
 */
export function applySectionCap(
  t: TerrainSim,
  nests: NestTable,
  row: number,
  skipFrom = 0,
  skipTo = 0,
): number {
  const soil = nests.soil;
  const w = soil.width(row);
  const d = soil.depth(row);
  const pt = new Int32Array(2);
  const world = { w: t.tw * 512, h: t.th * 512 };
  let capped = 0;
  for (let cx = 0; cx < w; cx++) {
    if (cx >= skipFrom && cx < skipTo) continue;
    nests.surfacePoint(row, cx * CELL_PU + CELL_PU / 2, pt);
    const x = pt[0] as number;
    const y = pt[1] as number;
    if (x < 0 || y < 0 || x >= world.w || y >= world.h) continue;
    const kind = t.featureAt(x, y);
    const mat = t.rt.capMaterial[kind] as number;
    if (mat === 0) continue;
    const depth = Math.min(t.rt.capDepthCm[kind] as number, d);
    for (let cy = 0; cy < depth; cy++) soil.setSoil(row, cx, cy, soilByte(mat, GRAINS_PER_CELL));
    capped++;
  }
  return capped;
}
