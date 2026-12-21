/**
 * Validation of stamped intents, shared by the log reader, the replay and the worker host
 * (which validates before it stamps and logs an intent). Pure; no allocation of note.
 * Applying a valid stroke is unchanged: this only refuses values that would make the sim loop
 * for billions of steps or index outside its tables.
 */
import {
  AnimalKind,
  BRUSH_POINTS_MAX,
  BRUSH_POINTS_MIN,
  BRUSH_RADIUS_MAX,
  BRUSH_RADIUS_MIN,
  BRUSH_STRENGTH_MAX,
  BRUSH_STRENGTH_MIN,
  PheromoneType,
  blueprintBoundsError,
  isPolicyKey,
  isPolicyValue,
  isSpeedLevel,
} from '@formicarium/protocol';
import type { Intent } from '@formicarium/protocol';
import { CELL_SHIFT } from './fields.ts';
import { MAX_COLONIES } from './world.ts';

/** Most ticks a run may have (115 days at 10 ticks/s); caps untrusted end ticks and stamps. */
export const MAX_END_TICK = 10_000_000;
/** Largest world edge any log may name before the real world is known: 4,096 cm in pu. */
export const MAX_WORLD_PU = 4096 * 256;

export interface WorldBounds {
  widthPu: number;
  heightPu: number;
  /** Colonies of the scenario; default `MAX_COLONIES`. */
  colonyCount?: number;
  /**
   * The run's predators flag (ADR-015): `false` refuses `placePredator`; `undefined` (a log read
   * without its scenario) checks the shape only.
   */
  predators?: boolean;
}

/** Bounds used when the world is not known (reading a log without its scenario). */
export const GENERIC_BOUNDS: WorldBounds = {
  widthPu: MAX_WORLD_PU,
  heightPu: MAX_WORLD_PU,
  colonyCount: MAX_COLONIES,
};

const isUint = (v: unknown, max: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= max;
const isInt16 = (v: unknown): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= -32768 && v <= 32767;

/**
 * Null when `intent` is safe to stamp, log and apply in a world of `bounds`; otherwise a short
 * reason. Brush points may lie up to one brush radius outside the world (a stroke that starts
 * off the edge still paints its inside).
 */
export function validateIntent(intent: Intent, bounds: WorldBounds): string | null {
  if (!isUint(intent.tick, MAX_END_TICK)) return `bad tick ${String(intent.tick)}`;
  if (!isUint(intent.seq, 0xffff_ffff)) return `bad seq ${String(intent.seq)}`;
  switch (intent.kind) {
    case 'speed':
      return isSpeedLevel(intent.level) ? null : `bad speed level ${String(intent.level)}`;
    case 'pause':
      return typeof intent.paused === 'boolean' ? null : 'bad pause flag';
    case 'focus':
      if (
        !isUint(intent.layer, 255) ||
        !isInt16(intent.cx0) ||
        !isInt16(intent.cy0) ||
        !isInt16(intent.cx1) ||
        !isInt16(intent.cy1) ||
        intent.cx0 > intent.cx1 ||
        intent.cy0 > intent.cy1
      )
        return 'bad focus rectangle';
      return null;
    case 'brush': {
      if (!Number.isInteger(intent.pheromone) || !validPheromone(intent.pheromone))
        return `bad pheromone ${String(intent.pheromone)}`;
      if (!isUint(intent.colony, (bounds.colonyCount ?? MAX_COLONIES) - 1))
        return `bad colony ${String(intent.colony)}`;
      if (!isUint(intent.layer, 255)) return `bad layer ${String(intent.layer)}`;
      if (!isUint(intent.strength, BRUSH_STRENGTH_MAX) || intent.strength < BRUSH_STRENGTH_MIN)
        return `bad brush strength ${String(intent.strength)}`;
      if (!isUint(intent.radiusCells, BRUSH_RADIUS_MAX) || intent.radiusCells < BRUSH_RADIUS_MIN)
        return `bad brush radius ${String(intent.radiusCells)}`;
      const pts = intent.points;
      const n = pts.length;
      if (n % 2 !== 0 || n / 2 < BRUSH_POINTS_MIN || n / 2 > BRUSH_POINTS_MAX)
        return `brush needs ${BRUSH_POINTS_MIN}..${BRUSH_POINTS_MAX} points, got ${n / 2}`;
      const margin = intent.radiusCells << CELL_SHIFT;
      const maxX = bounds.widthPu + margin;
      const maxY = bounds.heightPu + margin;
      for (let i = 0; i < n; i += 2) {
        const x = pts[i] as number;
        const y = pts[i + 1] as number;
        if (x < -margin || x > maxX || y < -margin || y > maxY)
          return `brush point ${i / 2} is outside the world`;
      }
      return null;
    }
    case 'policy':
      if (!isUint(intent.colony, (bounds.colonyCount ?? MAX_COLONIES) - 1))
        return `bad colony ${String(intent.colony)}`;
      if (!isPolicyKey(intent.key)) return `bad policy key ${String(intent.key)}`;
      return isPolicyValue(intent.key, intent.value)
        ? null
        : `bad policy value ${String(intent.value)} for key ${intent.key}`;
    case 'blueprint':
      // generic bounds (ADR-006 section 7.5); the nest row and the section are checked where the
      // intent is applied (`DigSystem.applyBlueprint`), so a replay applies the same decision
      return blueprintBoundsError(intent);
    case 'nestSite':
      // inside the world (ADR-006 section 8); the spacing to other entrances and the founding state
      // are checked where the intent is applied (`FoundingSystem.applyNestSite`), so a replay agrees
      if (!isUint(intent.colony, (bounds.colonyCount ?? MAX_COLONIES) - 1))
        return `bad colony ${String(intent.colony)}`;
      if (!isUint(intent.x, bounds.widthPu) || !isUint(intent.y, bounds.heightPu))
        return 'nest site outside the world';
      return null;
    case 'placePredator':
      if (bounds.predators === false) return 'predators are off in this run';
      if (!isUint(intent.animal, AnimalKind.BIRD) || intent.animal === AnimalKind.NONE)
        return `bad animal ${String(intent.animal)}`;
      if (!isUint(intent.x, bounds.widthPu - 1) || !isUint(intent.y, bounds.heightPu - 1))
        return 'predator outside the world';
      return null;
    default:
      return 'unknown intent kind';
  }
}

function validPheromone(p: number): boolean {
  return p >= PheromoneType.FoodTrail && p <= PheromoneType.Territory;
}
