/**
 * `nestSite` intent and its log record payload (ADR-009 sections 6.3 and 6.4, log version 4).
 * The player marks where the colony's next bud should go. The point is a surface position in pu;
 * the intent is valid when it lies inside the world, and the sim checks the site again when the
 * bud happens. A new intent replaces the colony's pending site.
 */

export interface NestSiteIntent {
  kind: 'nestSite';
  colony: number;
  /** Surface position, pu (1/256 cm). */
  x: number;
  y: number;
}

/** Log payload bytes of a `nestSite` record: u8 colony, u8 0, u16 0, i32 x, i32 y. */
export const NEST_SITE_PAYLOAD_BYTES = 12;

export function writeNestSitePayload(view: DataView, at: number, intent: NestSiteIntent): void {
  view.setUint8(at, intent.colony);
  view.setUint8(at + 1, 0);
  view.setUint16(at + 2, 0, true);
  view.setInt32(at + 4, intent.x, true);
  view.setInt32(at + 8, intent.y, true);
}

/** Read a payload; throws on non-zero pad bytes (the writer never produces them). */
export function readNestSitePayload(
  view: DataView,
  at: number,
): { colony: number; x: number; y: number } {
  if (view.getUint8(at + 1) !== 0 || view.getUint16(at + 2, true) !== 0)
    throw new Error('nestSite record pad bytes are not zero');
  return {
    colony: view.getUint8(at),
    x: view.getInt32(at + 4, true),
    y: view.getInt32(at + 8, true),
  };
}

/** True when the point is inside the world (the only check made when the intent arrives). */
export function isNestSiteInside(x: number, y: number, widthPu: number, heightPu: number): boolean {
  return (
    Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < widthPu && y < heightPu
  );
}
