/**
 * Picking for the inspect tool: pure functions over the snapshot columns and the world objects.
 * Positions are cm in the frame of the viewed layer (what `Renderer.screenToWorld` returns), the
 * radius is in cm too (a few screen pixels divided by the zoom). No DOM, no Pixi.
 */
import {
  ANIMAL_ROWS,
  ANIMAL_ROW_WORDS,
  Agg,
  AnimalCol,
  AnimalKind,
  AnimalRowFlag,
  EntityFlag,
  Hdr,
  PU_PER_CM,
  type FoodPile,
  type Nest,
  type SlotViews,
} from '@formicarium/protocol';
import { ANIMAL_PICK_PX, ANIMAL_SPAN_CM } from './predator-size.ts';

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

export interface AnimalHit {
  /** Animal row (slot) in the snapshot's animal block; `readAnimalRow(views.animals, index)`. */
  index: number;
  /** Generation of the row: a card that shows the animal checks it, as an entity id does. */
  gen: number;
  kind: number;
  distCm: number;
}

/**
 * The live hunter of `layer` nearest to (xCm, yCm) within `radiusCm`, or null (ADR-015 section 6.2:
 * a nearest-row test on the latest snapshot; in 3D the point is the ground hit of the ray). The
 * bird has no row. Ties go to the lower row.
 */
export function pickAnimal(
  views: SlotViews,
  layer: number,
  xCm: number,
  yCm: number,
  radiusCm: number,
): AnimalHit | null {
  if (views.animals === undefined) return null;
  const hwm = Math.min(Math.max(views.aggregates[Agg.PRED_HWM] as number, 0), ANIMAL_ROWS);
  const w = views.animals;
  let best = -1;
  let bestD2 = radiusCm * radiusCm;
  for (let i = 0; i < hwm; i++) {
    const at = i * ANIMAL_ROW_WORDS;
    const ks = w[at + AnimalCol.KIND_STATE] as number;
    const kind = ks & 0xff;
    if (
      ((ks >>> 24) & AnimalRowFlag.ALIVE) === 0 ||
      kind < AnimalKind.WOLF_SPIDER ||
      kind > AnimalKind.GROUND_BEETLE ||
      ((ks >>> 16) & 0xff) !== layer
    )
      continue;
    const dx = (w[at + AnimalCol.POS_X] as number) / PU_PER_CM - xCm;
    const dy = (w[at + AnimalCol.POS_Y] as number) / PU_PER_CM - yCm;
    const d2 = dx * dx + dy * dy;
    if (d2 <= bestD2 && (best < 0 || d2 < bestD2)) {
      best = i;
      bestD2 = d2;
    }
  }
  if (best < 0) return null;
  const at = best * ANIMAL_ROW_WORDS;
  return {
    index: best,
    gen: ((w[at + AnimalCol.HEADING_GEN] as number) >>> 16) & 0xffff,
    kind: (w[at + AnimalCol.KIND_STATE] as number) & 0xff,
    distCm: Math.sqrt(bestD2),
  };
}

/** Pick radius for `pickAnimal` at `pxPerCm`: half the biggest hunter's span, or a fingertip. */
export function animalPickRadiusCm(pxPerCm: number): number {
  const half = (ANIMAL_SPAN_CM[AnimalKind.WOLF_SPIDER] as number) / 2;
  return Math.max(half, pxPerCm > 0 ? ANIMAL_PICK_PX / pxPerCm : half);
}
