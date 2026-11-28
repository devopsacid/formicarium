import {
  EntityFlag,
  KindCode,
  LarvaVisual,
  Nutrient,
  WorkerVisual,
  decodeVisual,
} from '@formicarium/protocol';

/**
 * Sprite classes of the entity layer (ADR-008 section i.3): what an entity looks like is a
 * function of its `visual` byte and flags only. Kept free of Pixi so it is unit-testable.
 */
export const SpriteClass = {
  WORKER: 0,
  QUEEN: 1,
  EGG: 2,
  LARVA: 3,
  PUPA: 4,
  CORPSE: 5,
} as const;
export type SpriteClass = (typeof SpriteClass)[keyof typeof SpriteClass];
export const SPRITE_CLASS_COUNT = 6;
export const SPRITE_CLASS_NAMES = ['worker', 'queen', 'egg', 'larva', 'pupa', 'corpse'] as const;

/** Ring drawn around an entity to flag a state. Shape and hue both differ (colour-blind safe). */
export const Marker = { NONE: 0, STARVING: 1, HUNGRY: 2, STALLED: 3 } as const;
export type Marker = (typeof Marker)[keyof typeof Marker];
export const MARKER_COUNT = 4;

/** What a worker carries in its mandibles (crumb sprite). */
export const Crumb = { NONE: 0, SUGAR: 1, PREY: 2 } as const;
export type Crumb = (typeof Crumb)[keyof typeof Crumb];

export function spriteClassOf(visual: number): SpriteClass {
  switch (decodeVisual(visual).kind) {
    case KindCode.QUEEN:
    case KindCode.GYNE:
      return SpriteClass.QUEEN;
    case KindCode.EGG:
      return SpriteClass.EGG;
    case KindCode.LARVA:
      return SpriteClass.LARVA;
    case KindCode.PUPA:
      return SpriteClass.PUPA;
    case KindCode.CORPSE:
      return SpriteClass.CORPSE;
    default:
      return SpriteClass.WORKER; // workers, males and unknown codes
  }
}

export function markerOf(visual: number, flags: number): Marker {
  const { kind, detail } = decodeVisual(visual);
  if (kind === KindCode.LARVA) {
    // stalled outranks hungry: a stalled larva is hungry by definition
    if ((detail & LarvaVisual.STALLED) !== 0) return Marker.STALLED;
    if ((detail & LarvaVisual.HUNGRY) !== 0) return Marker.HUNGRY;
    return Marker.NONE;
  }
  if (kind === KindCode.WORKER && (flags & EntityFlag.STARVING) !== 0) return Marker.STARVING;
  return Marker.NONE;
}

export function crumbOf(visual: number, flags: number): Crumb {
  const { kind, detail } = decodeVisual(visual);
  if (kind !== KindCode.WORKER) return Crumb.NONE;
  if (detail === WorkerVisual.CARRYING_PREY) return Crumb.PREY;
  if (detail === WorkerVisual.CARRYING_SUGAR) return Crumb.SUGAR;
  // toy scenarios only set the carrying flag: they carry sugar
  return (flags & EntityFlag.CARRYING) !== 0 ? Crumb.SUGAR : Crumb.NONE;
}

/** Body length in cm per class (a worker is `ANT_LENGTH_CM`, see camera.ts). */
export const CLASS_LENGTH_FACTOR: readonly number[] = [1, 1.8, 0.6, 0.9, 1, 1];

/** Pile appearance by nutrient id: sugar a disc, prey a diamond. */
export type PileShape = 'disc' | 'diamond';
export function pileShapeOf(nutrient: number): PileShape {
  return nutrient === Nutrient.PREY ? 'diamond' : 'disc';
}
