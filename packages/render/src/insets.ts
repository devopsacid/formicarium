/**
 * The page covers parts of the canvas with a top bar, panels and a dock (CSS px). The camera
 * works in the free rectangle that is left: Fit and the zoom floor use its size, and its origin
 * is the inset on the left and the top.
 */
export interface Insets {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export const NO_INSETS: Insets = { left: 0, right: 0, top: 0, bottom: 0 };

const px = (v: number | undefined): number =>
  v === undefined || !Number.isFinite(v) ? 0 : Math.max(0, Math.round(v));

export function normalizeInsets(i: Partial<Insets>): Insets {
  return { left: px(i.left), right: px(i.right), top: px(i.top), bottom: px(i.bottom) };
}

export function sameInsets(a: Insets, b: Insets): boolean {
  return a.left === b.left && a.right === b.right && a.top === b.top && a.bottom === b.bottom;
}

/** Size of the free rectangle of a `w` x `h` canvas (at least 1 px each way). */
export function freeSize(w: number, h: number, i: Insets): { w: number; h: number } {
  return { w: Math.max(1, w - i.left - i.right), h: Math.max(1, h - i.top - i.bottom) };
}

/**
 * How far (canvas px) the centre of the free rectangle moves when the insets change. The camera
 * moves by the same amount (over the zoom) so the content under the pointer stays where it was.
 */
export function centreShift(from: Insets, to: Insets): { dx: number; dy: number } {
  return {
    dx: (to.left - to.right - (from.left - from.right)) / 2,
    dy: (to.top - to.bottom - (from.top - from.bottom)) / 2,
  };
}

/**
 * True when a screen box (canvas px) overlaps a band the page covers: the part of it that is on
 * the canvas but under the top bar, a panel or the dock. World labels hide instead of sitting
 * under a button (ux-mobile M10). A box outside the canvas does not count.
 */
export function overlapsInsets(
  box: { x: number; y: number; w: number; h: number },
  canvas: { w: number; h: number },
  i: Insets,
): boolean {
  const onCanvasX = box.x < canvas.w && box.x + box.w > 0;
  const onCanvasY = box.y < canvas.h && box.y + box.h > 0;
  if (!onCanvasX || !onCanvasY) return false;
  return (
    (i.top > 0 && box.y < i.top) ||
    (i.bottom > 0 && box.y + box.h > canvas.h - i.bottom) ||
    (i.left > 0 && box.x < i.left) ||
    (i.right > 0 && box.x + box.w > canvas.w - i.right)
  );
}
