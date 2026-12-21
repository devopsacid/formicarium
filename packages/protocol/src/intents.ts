import type { BlueprintIntent } from './blueprint.ts';
import type { NestSiteIntent } from './nest-site.ts';
import type { PlacePredatorIntent } from './predators.ts';
import type { PolicyIntent } from './policy.ts';
import type { SpeedLevel } from './time.ts';

/** Pheromone type ids, fixed forever (ADR-004 section 7). */
export const PheromoneType = {
  FoodTrail: 0,
  Home: 1,
  Alarm: 2,
  Dig: 3,
  NoEntry: 4,
  BroodHunger: 5,
  Queen: 6,
  DeathCue: 7,
  Territory: 8,
} as const;
export type PheromoneType = (typeof PheromoneType)[keyof typeof PheromoneType];

export const BRUSH_STRENGTH_MIN = 1;
export const BRUSH_STRENGTH_MAX = 255;
export const BRUSH_RADIUS_MIN = 1;
export const BRUSH_RADIUS_MAX = 16;
export const BRUSH_POINTS_MIN = 1;
export const BRUSH_POINTS_MAX = 256;

export interface BrushIntent {
  kind: 'brush';
  pheromone: PheromoneType;
  colony: number;
  layer: number;
  /** 1..255; deposit = strength / 255 * brushMaxDeposit[type] (data). */
  strength: number;
  /** 1..16 field cells (2 cm). */
  radiusCells: number;
  /** x0, y0, x1, y1, ... in pu, 1..256 points. */
  points: Int32Array;
}
export interface SpeedIntent {
  kind: 'speed';
  level: SpeedLevel;
}
export interface PauseIntent {
  kind: 'pause';
  paused: boolean;
}
/** Field-chunk rectangle, inclusive. */
export interface FocusIntent {
  kind: 'focus';
  layer: number;
  cx0: number;
  cy0: number;
  cx1: number;
  cy1: number;
}

/** Unstamped intent as sent by the UI. */
export type IntentPayload =
  | BrushIntent
  | SpeedIntent
  | PauseIntent
  | FocusIntent
  | PolicyIntent
  | NestSiteIntent
  | BlueprintIntent
  | PlacePredatorIntent;
export type IntentKind = IntentPayload['kind'];

/** Stamped intent: `tick` is the tick it applies on, `seq` a run-wide uint32 counter. */
export type Intent = IntentPayload & { tick: number; seq: number };
