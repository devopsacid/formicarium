/** Installation of the terrain on a biome run (ADR-012 2.6): generation, piles and the sim. */
import type { PileDef } from '@formicarium/data';
import type { Runtime } from '../runtime/load.ts';
import { generateTerrain } from './generate.ts';
import { placePiles } from './piles.ts';
import { TerrainSim } from './sim.ts';

export interface InstalledTerrain {
  readonly sim: TerrainSim;
  /** The biome's piles on the generated terrain, in rule order. */
  readonly piles: PileDef[];
}

/** Generate the terrain of `rt.terrain` and place the biome's piles. */
export function installTerrain(rt: Runtime): InstalledTerrain {
  const tr = rt.terrain;
  if (tr === null) throw new Error(`scenario ${rt.scenario.id} has no biome`);
  const planes = generateTerrain(tr);
  const e = tr.biome.world.entrance;
  const ex = Math.round(e.xFraction * tr.biome.world.worldWidthCm * 256);
  const ey = Math.round(e.yFraction * tr.biome.world.worldHeightCm * 256);
  const piles = placePiles(tr, planes, ex, ey);
  return { sim: new TerrainSim(tr, planes), piles };
}
