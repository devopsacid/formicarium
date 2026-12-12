/**
 * Pure helpers of the markers drawn on a nest slice in 3D: the blueprint rectangle and the
 * inspected-cell outline. A rectangle is four thin bars; the 2D renderer draws the same shapes
 * (a wide black outline under a thin coloured or white one).
 */

/** Floats per bar: centre x, centre y, width, height, in section cells (1 cell = 1 cm). */
export const BAR_STRIDE = 4;

/** Blueprint rectangle colour per kind, as the 2D renderer draws it. */
export function blueprintColor(kind: 'dig' | 'unmark' | 'tag' | 'room' | 'seal'): number {
  return kind === 'dig'
    ? 0xf0e442
    : kind === 'unmark'
      ? 0xcc79a7
      : kind === 'seal'
        ? 0xe69f00
        : 0x56b4e9;
}

/**
 * The four bars of the outline of the rectangle `x0..x1` x `y0..y1`, `t` thick and centred on its
 * edge, written to `out` from `at` (a `Float32Array` of at least `at + 16`).
 */
export function rectBars(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  t: number,
  out: Float32Array,
  at = 0,
): void {
  const w = x1 - x0;
  const h = y1 - y0;
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const set = (k: number, x: number, y: number, bw: number, bh: number): void => {
    const o = at + k * BAR_STRIDE;
    out[o] = x;
    out[o + 1] = y;
    out[o + 2] = bw;
    out[o + 3] = bh;
  };
  set(0, cx, y0, w + t, t); // top
  set(1, cx, y1, w + t, t); // bottom
  set(2, x0, cy, t, h - t); // left (the corners belong to the top and bottom bars)
  set(3, x1, cy, t, h - t); // right
}
