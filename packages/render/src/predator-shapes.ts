/**
 * Body plans of the three hunters (ADR-015 section 9, placeholder art), in the 64 x 64 px canvas of
 * the 2D sprite with the animal facing +x and its axis on y = 32. The 2D view strokes and fills
 * them; the 3D layer lifts the same plans into low-poly meshes, so a spider reads the same in both.
 * Art polish later replaces this file's data, or the sprites and meshes outright.
 */

/** A leg: hip x on the body axis, knee (x, y offset), foot (x, y offset); mirrored across the axis. */
export type Leg = readonly [
  hipX: number,
  kneeX: number,
  kneeDy: number,
  footX: number,
  footDy: number,
];
/** A body part: centre x, half length, half width. */
export type Blob = readonly [cx: number, rx: number, ry: number];
/** A feeler: from (x0, dy0) to (x1, dy1), mirrored across the axis. */
export type Feeler = readonly [x0: number, dy0: number, x1: number, dy1: number];

export interface BodyPlan {
  legs: readonly Leg[];
  /** Leg stroke width, canvas px. */
  legWidth: number;
  blobs: readonly Blob[];
  feelers: readonly Feeler[];
}

/** By `AnimalKind` - 1: wolf spider, jumping spider, ground beetle. */
export const BODY_PLANS: readonly BodyPlan[] = [
  {
    // four long splayed pairs, a stout abdomen and a smaller cephalothorax, two pedipalps
    legs: [
      [38, 50, 20, 61, 29],
      [34, 40, 25, 48, 30],
      [29, 24, 26, 14, 30],
      [24, 12, 22, 3, 28],
    ],
    legWidth: 2,
    blobs: [
      [21, 11, 9],
      [37, 8, 7],
    ],
    feelers: [[40, 4, 52, 8]],
  },
  {
    // short stocky legs, the front pair raised, a big square head
    legs: [
      [40, 54, 18, 60, 24],
      [35, 42, 22, 47, 27],
      [30, 26, 22, 22, 27],
      [25, 12, 19, 6, 24],
    ],
    legWidth: 3,
    blobs: [
      [19, 11, 8],
      [41, 11, 10],
    ],
    feelers: [],
  },
  {
    // three short pairs under a long shell, a narrow head with antennae
    legs: [
      [38, 40, 20, 42, 26],
      [30, 30, 22, 29, 28],
      [22, 20, 20, 16, 26],
    ],
    legWidth: 2.4,
    blobs: [
      [26, 22, 12],
      [48, 6, 6],
    ],
    feelers: [[52, 3, 62, 9]],
  },
];
