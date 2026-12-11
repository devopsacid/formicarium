/** Helpers of the terrain tests: synthetic worlds on a real runtime's tables. */
import { loadDefaultRuntime } from '../runtime/load.ts';
import type { RuntimeTerrain } from '../runtime/terrain.ts';
import { TerrainPlanes } from './planes.ts';
import { TerrainSim } from './sim.ts';

export const BIOME_SCENARIOS = ['env-garden', 'env-forest', 'env-steppe', 'env-urban'] as const;

export function terrainRuntime(scenario = 'env-garden', seed = 7): RuntimeTerrain {
  const rt = loadDefaultRuntime(scenario, { seed }).terrain;
  if (rt === null) throw new Error('no terrain');
  return rt;
}

/**
 * A flat `tw x th` world of one feature kind at height `h`, with the derived environment planes
 * filled the way the generator does (ground = height, dominant = the kind).
 */
export function flatWorld(
  rt: RuntimeTerrain,
  tw: number,
  th: number,
  kind: number,
  h = 2000,
): { planes: TerrainPlanes; sim: TerrainSim } {
  const p = new TerrainPlanes(tw, th);
  p.heightHq.fill(h);
  p.feature.fill(kind);
  p.groundHq.fill(h);
  p.dominant.fill(kind);
  p.hasBlocking = rt.blocks[kind] === 1;
  return { planes: p, sim: new TerrainSim(rt, p) };
}

/** Write a rectangle of terrain cells to `kind`; refresh the environment dominant kind and flags. */
export function paint(
  sim: TerrainSim,
  x0: number,
  y0: number,
  w: number,
  h: number,
  kind: number,
): void {
  const p = sim.planes;
  for (let y = y0; y < y0 + h; y++)
    for (let x = x0; x < x0 + w; x++) p.feature[y * p.tw + x] = kind;
  for (let ey = 0; ey < p.eh; ey++)
    for (let ex = 0; ex < p.ew; ex++) {
      const counts = new Map<number, number>();
      for (let y = ey * 8; y < Math.min(p.th, ey * 8 + 8); y++)
        for (let x = ex * 8; x < Math.min(p.tw, ex * 8 + 8); x++) {
          const k = p.feature[y * p.tw + x] as number;
          counts.set(k, (counts.get(k) ?? 0) + 1);
        }
      let best = 0;
      let n = -1;
      for (const [k, c] of [...counts.entries()].sort((a, b) => a[0] - b[0]))
        if (c > n) {
          best = k;
          n = c;
        }
      p.dominant[ey * p.ew + ex] = best;
    }
  p.hasBlocking = false;
  for (let i = 0; i < p.feature.length; i++)
    if (sim.rt.blocks[p.feature[i] as number] === 1) p.hasBlocking = true;
  sim.refreshStatic();
}
