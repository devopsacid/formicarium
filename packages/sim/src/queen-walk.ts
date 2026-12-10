/**
 * One step of a queen walking toward a point, shared by the founding phase (shaft, seal, settling)
 * and the walk to the preferred BROOD room (ADR-006 addendum M2-BAL3, rule S2). Pure integer
 * arithmetic; allocates nothing.
 */
import type { AntStore } from './store.ts';

/**
 * Move the queen `q` by at most `step` pu toward `(tx, ty)` (section pu): vertical first, then
 * horizontal, so a 4-neighbour walk stays in a straight line. Sets her heading. True when she is there.
 */
export function stepQueenTo(
  cols: AntStore['cols'],
  q: number,
  tx: number,
  ty: number,
  step: number,
): boolean {
  let x = cols.posX[q] as number;
  let y = cols.posY[q] as number;
  if (y !== ty) {
    y = y < ty ? Math.min(ty, y + step) : Math.max(ty, y - step);
    cols.heading[q] = ty > (cols.posY[q] as number) ? 16_384 : 49_152;
  } else if (x !== tx) {
    x = x < tx ? Math.min(tx, x + step) : Math.max(tx, x - step);
    cols.heading[q] = tx > (cols.posX[q] as number) ? 0 : 32_768;
  }
  cols.posX[q] = x;
  cols.posY[q] = y;
  return x === tx && y === ty;
}
