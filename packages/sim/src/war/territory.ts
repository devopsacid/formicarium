/**
 * Home ground (ADR-011 section 3.4). Territory marks do not exist yet, so the colony's own Home
 * field stands in for them: an ant is on home ground where its own Home field is at least
 * `homeGroundMinUnits`. M4.1 replaces the body of `isHomeGround` with the per-colony Territory
 * field (type 8); every call site stays as it is.
 */
import type { FieldSet } from '../fields.ts';

export function isHomeGround(
  fields: FieldSet,
  homeField: Int32Array,
  colony: number,
  x: number,
  y: number,
  tick: number,
  minUnits: number,
): boolean {
  const f = homeField[colony] as number;
  if (f < 0 || fields.fieldChunkCount(f) === 0) return false;
  return fields.sample(f, x, y, tick) >= minUnits;
}
