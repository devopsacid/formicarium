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

function setBar(out: Float32Array, o: number, x: number, y: number, w: number, h: number): void {
  out[o] = x;
  out[o + 1] = y;
  out[o + 2] = w;
  out[o + 3] = h;
}

/** Index of a blueprint kind in `BLUEPRINT_KINDS`. */
export const BLUEPRINT_KINDS = ['dig', 'unmark', 'tag', 'room', 'seal'] as const;

/**
 * The four bars of the outline of a rectangle, `t` thick and centred on its edge, written to `out`
 * from `at`. `rect` holds `x0, y0, x1, y1, t` (a typed array, so that no float is passed boxed
 * between calls: the page calls this every frame and allocates nothing).
 */
export function rectBars(rect: Float32Array, out: Float32Array, at = 0): void {
  const x0 = rect[0] as number;
  const y0 = rect[1] as number;
  const x1 = rect[2] as number;
  const y1 = rect[3] as number;
  const t = rect[4] as number;
  const w = x1 - x0;
  const h = y1 - y0;
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  setBar(out, at, cx, y0, w + t, t); // top
  setBar(out, at + BAR_STRIDE, cx, y1, w + t, t); // bottom
  setBar(out, at + 2 * BAR_STRIDE, x0, cy, t, h - t); // left (the corners belong to the top and bottom bars)
  setBar(out, at + 3 * BAR_STRIDE, x1, cy, t, h - t); // right
}
