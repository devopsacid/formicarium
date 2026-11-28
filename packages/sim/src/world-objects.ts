/**
 * The world objects message (protocol format 2) built from the sim tables: entrances, piles with
 * nutrient and cap, and nests with zones and the midden point. The host sends it after `ready`
 * and again when it changes.
 *
 * Toy tables (format 1) report the pile stock in food units, as the M0 host did. Living tables
 * keep ng; the wire carries ug, rounded down.
 */
import type { WorldObjects } from '@formicarium/protocol';
import { NEST_ZONES, type NestTable } from './nest.ts';
import type { WorldTables } from './world.ts';

export function buildWorldObjects(t: WorldTables, nests: NestTable): WorldObjects {
  const entrances: WorldObjects['entrances'] = [];
  for (let i = 0; i < t.entranceCount; i++)
    entrances.push({
      x: t.entranceX[i] as number,
      y: t.entranceY[i] as number,
      layer: t.entranceLayer[i] as number,
      colony: t.entranceColony[i] as number,
    });
  const ug = t.format === 2 ? 1000 : 1;
  const piles: WorldObjects['piles'] = [];
  for (let i = 0; i < t.pileCount; i++)
    piles.push({
      x: t.pileX[i] as number,
      y: t.pileY[i] as number,
      layer: t.pileLayer[i] as number,
      radiusPu: t.pileRadiusPu[i] as number,
      amount: Math.floor((t.pileStock[i] as number) / ug),
      nutrient: t.pileNutrient[i] as number,
      capUg: Math.floor((t.pileCap[i] as number) / ug),
    });
  const out: WorldObjects['nests'] = [];
  for (let n = 0; n < nests.count; n++) {
    const zones: NonNullable<WorldObjects['nests']>[number]['zones'] = [];
    for (let z = 0, zc = nests.zoneCount[n] as number; z < zc; z++) {
      const at = n * NEST_ZONES + z;
      zones.push({
        kind: nests.zoneKind[at] as number,
        x0: nests.zoneX0[at] as number,
        y0: nests.zoneY0[at] as number,
        x1: nests.zoneX1[at] as number,
        y1: nests.zoneY1[at] as number,
      });
    }
    out.push({
      layer: nests.layer[n] as number,
      colony: nests.colony[n] as number,
      entrance: nests.entrance[n] as number,
      widthPu: nests.widthPu[n] as number,
      heightPu: nests.heightPu[n] as number,
      portalX: nests.portalX[n] as number,
      portalY: nests.portalY[n] as number,
      middenX: nests.middenX[n] as number,
      middenY: nests.middenY[n] as number,
      zones,
    });
  }
  return { widthPu: t.widthPu, heightPu: t.heightPu, entrances, piles, nests: out };
}
