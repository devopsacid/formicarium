import {
  BRUSH_POINTS_MAX,
  BRUSH_RADIUS_MAX,
  BRUSH_RADIUS_MIN,
  BRUSH_STRENGTH_MAX,
  BRUSH_STRENGTH_MIN,
  FIELD_CELL_CM,
  FIELD_CHUNK_CM,
  PU_PER_CM,
  PheromoneType,
  blueprintBoundsError,
  isPolicyValue,
  isPlaceAnimalKind,
  isSpeedLevel,
  type IntentPayload,
} from '@formicarium/protocol';

/** World extent the coordinate checks use. */
export interface WorldBounds {
  widthPu: number;
  heightPu: number;
}

const PHEROMONE_IDS: ReadonlySet<number> = new Set(Object.values(PheromoneType));
/** Colony and layer ids are small; anything beyond is not a real id. */
const MAX_COLONY = 15;
const MAX_LAYER = 15;
const INT32_MAX = 2 ** 31 - 1;

const isInt = (v: unknown, lo: number, hi: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;

/**
 * Why `payload` must not reach the sim, or null if it is acceptable. An intent that passes is
 * safe to stamp, apply and write to the input log (the log stores strength as one byte, so a
 * strength of 300 would apply in the live run and replay differently). Worker side: input
 * from the page is not trusted.
 */
export function validateIntentPayload(payload: unknown, world: WorldBounds): string | null {
  if (typeof payload !== 'object' || payload === null) return 'intent is not an object';
  const p = payload as Partial<IntentPayload> & Record<string, unknown>;
  switch (p.kind) {
    case 'speed':
      return isSpeedLevel(p['level']) ? null : 'unknown speed level';
    case 'pause':
      return typeof p['paused'] === 'boolean' ? null : 'pause needs a boolean';
    case 'focus': {
      const maxX = Math.ceil(world.widthPu / PU_PER_CM / FIELD_CHUNK_CM) - 1;
      const maxY = Math.ceil(world.heightPu / PU_PER_CM / FIELD_CHUNK_CM) - 1;
      if (!isInt(p['layer'], 0, MAX_LAYER)) return 'focus layer out of range';
      const { cx0, cy0, cx1, cy1 } = p as Record<string, unknown>;
      if (!isInt(cx0, 0, maxX) || !isInt(cx1, 0, maxX)) return 'focus x out of range';
      if (!isInt(cy0, 0, maxY) || !isInt(cy1, 0, maxY)) return 'focus y out of range';
      if ((cx0 as number) > (cx1 as number) || (cy0 as number) > (cy1 as number)) {
        return 'focus rectangle is inverted';
      }
      return null;
    }
    case 'brush': {
      if (!isInt(p['pheromone'], 0, 255) || !PHEROMONE_IDS.has(p['pheromone'])) {
        return 'unknown pheromone type';
      }
      if (!isInt(p['colony'], 0, MAX_COLONY)) return 'colony out of range';
      if (!isInt(p['layer'], 0, MAX_LAYER)) return 'layer out of range';
      if (!isInt(p['strength'], BRUSH_STRENGTH_MIN, BRUSH_STRENGTH_MAX)) {
        return `strength must be an integer ${BRUSH_STRENGTH_MIN}..${BRUSH_STRENGTH_MAX}`;
      }
      if (!isInt(p['radiusCells'], BRUSH_RADIUS_MIN, BRUSH_RADIUS_MAX)) {
        return `radius must be an integer ${BRUSH_RADIUS_MIN}..${BRUSH_RADIUS_MAX}`;
      }
      const points = p['points'];
      if (!(points instanceof Int32Array)) return 'points must be an Int32Array';
      if (points.length < 2 || points.length % 2 !== 0 || points.length > BRUSH_POINTS_MAX * 2) {
        return `points must hold 1..${BRUSH_POINTS_MAX} x,y pairs`;
      }
      const margin = Math.min(INT32_MAX, (p['radiusCells'] as number) * FIELD_CELL_CM * PU_PER_CM);
      for (let i = 0; i < points.length; i += 2) {
        const x = points[i] as number;
        const y = points[i + 1] as number;
        if (
          x < -margin ||
          x > world.widthPu + margin ||
          y < -margin ||
          y > world.heightPu + margin
        ) {
          return 'brush point outside the world';
        }
      }
      return null;
    }
    case 'policy':
      return isInt(p['colony'], 0, MAX_COLONY) &&
        isPolicyValue(p['key'] as number, p['value'] as number)
        ? null
        : 'bad policy intent';
    case 'blueprint':
      // generic bounds only (ADR-006 section 7.5); the sim checks the nest row and the section
      return blueprintBoundsError({
        nest: p['nest'] as number,
        op: p['op'] as number,
        tag: p['tag'] as number,
        x0: p['x0'] as number,
        y0: p['y0'] as number,
        x1: p['x1'] as number,
        y1: p['y1'] as number,
      } as Parameters<typeof blueprintBoundsError>[0]);
    case 'nestSite': {
      if (!isInt(p['colony'], 0, MAX_COLONY)) return 'colony out of range';
      const { x, y } = p as Record<string, unknown>;
      if (!isInt(x, 0, world.widthPu) || !isInt(y, 0, world.heightPu))
        return 'nest site outside the world';
      return null;
    }
    case 'placePredator': {
      const { animal, x, y } = p as Record<string, unknown>;
      if (typeof animal !== 'number' || !isPlaceAnimalKind(animal)) return 'unknown predator kind';
      if (!isInt(x, 0, world.widthPu) || !isInt(y, 0, world.heightPu))
        return 'predator outside the world';
      return null;
    }
    default:
      return 'unknown intent kind';
  }
}
