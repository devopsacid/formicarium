/**
 * The work badge shapes (docs/design/nest-detail-view.md 3.2), one table for the 2D renderer's
 * baked textures and the HUD legend's SVG so key and map cannot drift. Units are the badge's own:
 * the plate has radius `BADGE_PLATE_R`, a shape fits inside about 0.9, y is down.
 */

/** Part kinds: filled circle, stroked circle, filled polygon (x y pairs), open strokes (two x y segments, drawn 1.1 times as wide as a ring). */
export const BadgePart = { DISC: 0, RING: 1, POLY: 2, LINES: 3 } as const;
export type BadgePart = (typeof BadgePart)[keyof typeof BadgePart];

/** A shape: its parts, drawn in order in the task's colour. */
export type BadgeShape = readonly (readonly [kind: BadgePart, ...nums: number[]])[];

export const BADGE_PLATE_R = 1.15;
export const BADGE_RIM_W = 0.16;
export const BADGE_STROKE_W = 0.36;
/** Strokes of LINES parts are this much wider than a RING's. */
export const BADGE_LINE_K = 1.1;

const D = BadgePart.DISC;
const R = BadgePart.RING;
const P = BadgePart.POLY;
const L = BadgePart.LINES;

/** Index = task id: idle ring, forage triangle, nurse disc, undertake cross, guard diamond, dig square, store bar, scout plus, fight bowtie. */
export const BADGE_SHAPES: readonly BadgeShape[] = [
  [[R, 0.6]],
  [[P, 0, -0.84, 0.79, 0.6, -0.79, 0.6]],
  [[D, 0.72]],
  [[L, -0.6, -0.6, 0.6, 0.6, 0.6, -0.6, -0.6, 0.6]],
  [[P, 0, -0.9, 0.9, 0, 0, 0.9, -0.9, 0]],
  [[P, -0.66, -0.66, 0.66, -0.66, 0.66, 0.66, -0.66, 0.66]],
  [[P, -0.86, -0.36, 0.86, -0.36, 0.86, 0.36, -0.86, 0.36]],
  [[L, 0, -0.78, 0, 0.78, -0.78, 0, 0.78, 0]],
  [
    [P, -0.9, -0.6, 0, 0, -0.9, 0.6],
    [P, 0.9, -0.6, 0, 0, 0.9, 0.6],
  ],
];
