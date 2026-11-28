/**
 * Picking for the inspect tool: pure functions over the snapshot columns and the world objects.
 * Positions are cm in the frame of the viewed layer (what `Renderer.screenToWorld` returns), the
 * radius is in cm too (a few screen pixels divided by the zoom). No DOM, no Pixi.
 */
import {
  EntityFlag,
  Hdr,
  PU_PER_CM,
  type FoodPile,
  type Nest,
  type SlotViews,
} from '@formicarium/protocol';

/** An entity id is `gen * 2^18 + index` (ADR-003). */
export const ENTITY_INDEX_BITS = 18;
const INDEX_RANGE = 2 ** ENTITY_INDEX_BITS;

export interface EntityHit {
  index: number;
  id: number;
  distCm: number;
}

/** Entity id of snapshot row `index`. */
export function entityIdAt(views: SlotViews, index: number): number {
  return (views.gen[index] as number) * INDEX_RANGE + index;
}

/**
 * The alive entity of `layer` nearest to (xCm, yCm) within `radiusCm`, or null. Ties go to the
 * lower index, so a click is stable from frame to frame.
 */
export function pickEntity(
  views: SlotViews,
  layer: number,
  xCm: number,
  yCm: number,
  radiusCm: number,
): EntityHit | null {
  const hwm = Math.min(views.header[Hdr.HWM] as number, views.capacity);
  const { posX, posY, flags, layer: layers } = views;
  let best = -1;
  let bestD2 = radiusCm * radiusCm;
  for (let i = 0; i < hwm; i++) {
    if (((flags[i] as number) & EntityFlag.ALIVE) === 0 || layers[i] !== layer) continue;
    const dx = (posX[i] as number) / PU_PER_CM - xCm;
    const dy = (posY[i] as number) / PU_PER_CM - yCm;
    const d2 = dx * dx + dy * dy;
    if (d2 <= bestD2 && (best < 0 || d2 < bestD2)) {
      best = i;
      bestD2 = d2;
    }
  }
  if (best < 0) return null;
  return { index: best, id: entityIdAt(views, best), distCm: Math.sqrt(bestD2) };
}

/** Flags of the live entity `id` in this snapshot, or null (unknown, stale generation, dead). */
export function entityFlagsOf(views: SlotViews, id: number): number | null {
  if (id <= 0) return null;
  const index = id % INDEX_RANGE;
  const gen = Math.floor(id / INDEX_RANGE);
  const hwm = Math.min(views.header[Hdr.HWM] as number, views.capacity);
  if (index >= hwm || views.gen[index] !== gen) return null;
  const f = views.flags[index] as number;
  return (f & EntityFlag.ALIVE) === 0 ? null : f;
}

/**
 * Index of the food pile of `layer` under the point: inside its disc, or within `minRadiusCm`
 * of its centre (a small pile stays clickable). The nearest centre wins.
 */
export function pickPile(
  piles: readonly FoodPile[],
  layer: number,
  xCm: number,
  yCm: number,
  minRadiusCm: number,
): number | null {
  let best: number | null = null;
  let bestD = Infinity;
  piles.forEach((p, i) => {
    if (p.layer !== layer) return;
    const reach = Math.max(p.radiusPu / PU_PER_CM, minRadiusCm);
    const d = Math.hypot(p.x / PU_PER_CM - xCm, p.y / PU_PER_CM - yCm);
    if (d <= reach && d < bestD) {
      best = i;
      bestD = d;
    }
  });
  return best;
}

export interface ZoneHit {
  nest: number;
  zone: number;
  kind: number;
}

/** The zone under a point in the nest frame (cm) of the nest on `layer`; later zones win overlaps. */
export function pickZone(
  nests: readonly Nest[],
  layer: number,
  xCm: number,
  yCm: number,
): ZoneHit | null {
  const x = xCm * PU_PER_CM;
  const y = yCm * PU_PER_CM;
  for (let n = 0; n < nests.length; n++) {
    const nest = nests[n] as Nest;
    if (nest.layer !== layer) continue;
    for (let z = nest.zones.length - 1; z >= 0; z--) {
      const zone = nest.zones[z] as Nest['zones'][number];
      if (x >= zone.x0 && x < zone.x1 && y >= zone.y0 && y < zone.y1) {
        return { nest: n, zone: z, kind: zone.kind };
      }
    }
  }
  return null;
}
