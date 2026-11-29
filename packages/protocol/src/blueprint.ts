/**
 * `blueprint` intent and its log record payload (ADR-006 section 7.5, protocol 5, log kind 7).
 * The UI sends one intent per drag rectangle, split into pieces of at most 64 x 64 cells.
 * Payload, 12 bytes: `u8 nest, u8 op, u8 tag, u8 0, i16 x0, i16 y0, i16 x1, i16 y1`.
 *
 * Decision on the generic bounds (the ADR text `0 <= x0 < x1 <= x0 + 64 <= 512` read literally
 * would forbid a rectangle starting right of cell 448): the rectangle is half-open, at most 64
 * cells wide and high, and inside the largest section: `0 <= x0 < x1 <= min(x0 + 64, 512)` and
 * `-32 <= y0 < y1 <= min(y0 + 64, 200)`. Scenario bounds (nest owned by the player, rectangle
 * inside the section) are checked by the sim.
 */

export const BlueprintOp = { MARK_DIG: 0, UNMARK: 1, TAG: 2, TAG_ROOM: 3, SEAL: 4 } as const;
export type BlueprintOp = (typeof BlueprintOp)[keyof typeof BlueprintOp];

export interface BlueprintIntent {
  kind: 'blueprint';
  /** Nest row 0..15. */
  nest: number;
  op: BlueprintOp;
  /** Zone kind 0..15 for MARK_DIG, TAG and TAG_ROOM (0 = general / clear). */
  tag: number;
  /** Cells, section frame, half-open rectangle. */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export const BLUEPRINT_PAYLOAD_BYTES = 12;
export const BLUEPRINT_MAX_NEST = 16;
export const BLUEPRINT_MAX_SIDE = 64;
export const BLUEPRINT_MAX_X = 512;
export const BLUEPRINT_MIN_Y = -32;
export const BLUEPRINT_MAX_Y = 200;
export const BLUEPRINT_MAX_TAG = 15;

/** Reason a blueprint fails the generic bounds, or null when it passes. */
export function blueprintBoundsError(b: Omit<BlueprintIntent, 'kind'>): string | null {
  const ints = [b.nest, b.op, b.tag, b.x0, b.y0, b.x1, b.y1];
  if (!ints.every((v) => Number.isInteger(v))) return 'blueprint fields must be integers';
  if (b.nest < 0 || b.nest >= BLUEPRINT_MAX_NEST) return 'blueprint nest row out of range';
  if (b.op < BlueprintOp.MARK_DIG || b.op > BlueprintOp.SEAL) return 'blueprint op out of range';
  if (b.tag < 0 || b.tag > BLUEPRINT_MAX_TAG) return 'blueprint tag out of range';
  if (!(b.x0 >= 0 && b.x0 < b.x1 && b.x1 <= Math.min(b.x0 + BLUEPRINT_MAX_SIDE, BLUEPRINT_MAX_X)))
    return 'blueprint x range out of bounds';
  if (!(
    b.y0 >= BLUEPRINT_MIN_Y &&
    b.y0 < b.y1 &&
    b.y1 <= Math.min(b.y0 + BLUEPRINT_MAX_SIDE, BLUEPRINT_MAX_Y)
  ))
    return 'blueprint y range out of bounds';
  return null;
}

export function isBlueprintInBounds(b: Omit<BlueprintIntent, 'kind'>): boolean {
  return blueprintBoundsError(b) === null;
}

/** Write the payload; throws when the generic bounds fail (validate, then log, then apply). */
export function writeBlueprintPayload(view: DataView, at: number, b: BlueprintIntent): void {
  const err = blueprintBoundsError(b);
  if (err !== null) throw new Error(err);
  view.setUint8(at, b.nest);
  view.setUint8(at + 1, b.op);
  view.setUint8(at + 2, b.tag);
  view.setUint8(at + 3, 0);
  view.setInt16(at + 4, b.x0, true);
  view.setInt16(at + 6, b.y0, true);
  view.setInt16(at + 8, b.x1, true);
  view.setInt16(at + 10, b.y1, true);
}

/** Read a payload; throws on a non-zero pad byte or a failed generic bound (a log reader rule). */
export function readBlueprintPayload(view: DataView, at: number): Omit<BlueprintIntent, 'kind'> {
  if (view.getUint8(at + 3) !== 0) throw new Error('blueprint record pad byte is not zero');
  const b = {
    nest: view.getUint8(at),
    op: view.getUint8(at + 1) as BlueprintOp,
    tag: view.getUint8(at + 2),
    x0: view.getInt16(at + 4, true),
    y0: view.getInt16(at + 6, true),
    x1: view.getInt16(at + 8, true),
    y1: view.getInt16(at + 10, true),
  };
  const err = blueprintBoundsError(b);
  if (err !== null) throw new Error(err);
  return b;
}
