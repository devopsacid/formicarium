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
  // stored in place, not through a helper: a call that is not inlined boxes each double it is given
  out[at] = cx; // top
  out[at + 1] = y0;
  out[at + 2] = w + t;
  out[at + 3] = t;
  out[at + BAR_STRIDE] = cx; // bottom
  out[at + BAR_STRIDE + 1] = y1;
  out[at + BAR_STRIDE + 2] = w + t;
  out[at + BAR_STRIDE + 3] = t;
  out[at + 2 * BAR_STRIDE] = x0; // left (the corners belong to the top and bottom bars)
  out[at + 2 * BAR_STRIDE + 1] = cy;
  out[at + 2 * BAR_STRIDE + 2] = t;
  out[at + 2 * BAR_STRIDE + 3] = h - t;
  out[at + 3 * BAR_STRIDE] = x1; // right
  out[at + 3 * BAR_STRIDE + 1] = cy;
  out[at + 3 * BAR_STRIDE + 2] = t;
  out[at + 3 * BAR_STRIDE + 3] = h - t;
}

/**
 * The filled rectangle of `rect` (`x0, y0, x1, y1, ...`) as one bar, centre and size, written to
 * `out` at `at`. Done from the typed array, for the same reason as `rectBars`: nothing is boxed.
 */
export function fillBar(rect: Float32Array, out: Float32Array, at = 0): void {
  out[at] = ((rect[0] as number) + (rect[2] as number)) / 2;
  out[at + 1] = ((rect[1] as number) + (rect[3] as number)) / 2;
  out[at + 2] = (rect[2] as number) - (rect[0] as number);
  out[at + 3] = (rect[3] as number) - (rect[1] as number);
}
