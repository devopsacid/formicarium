/**
 * Sizes of the predators on screen (ADR-015 section 9). Constants only, so the picking code and the
 * renderers can use them without pulling the drawing code (a lazy chunk) into the main bundle.
 */

/** Drawn length of a hunter (the sprite's canvas width, legs included), cm, by `AnimalKind`. */
export const ANIMAL_SPAN_CM: readonly number[] = [0, 3.4, 1.8, 2.2];
/** A hunter never draws shorter than this on screen, px (an ant is 3 px). */
export const ANIMAL_MIN_PX = 16;
/** Pick radius of an animal on screen, px (a finger on the touch layout). */
export const ANIMAL_PICK_PX = 14;

/** What a renderer drew of the predators in its last frame (`RenderInfo.predators`). */
export interface PredatorInfo {
  /** Hunters drawn, bird shadow drawn, kill-site marker drawn. */
  hunters: number;
  shadow: boolean;
  kill: boolean;
}

/** On-screen scale factor (>= 1) that keeps a hunter `ANIMAL_MIN_PX` long at `pxPerCm`. */
export function animalBoost(kind: number, pxPerCm: number): number {
  const span = (ANIMAL_SPAN_CM[kind] as number | undefined) ?? 0;
  if (span <= 0 || pxPerCm <= 0) return 1;
  return Math.max(1, ANIMAL_MIN_PX / (span * pxPerCm));
}
