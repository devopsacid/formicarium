/** A rectangle in viewport px. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
  /** In `avoid`: covering it is a last resort, not forbidden (the nest and the food in the world). */
  soft?: boolean;
}

/** `free`: no arrow, placed by `x`/`y` (or, on a phone, by guide.css above the dock). */
export type Side = 'top' | 'right' | 'bottom' | 'left' | 'free';

export interface Placement {
  x: number;
  y: number;
  side: Side;
}

const GAP = 8;
const ARROW = 8;

const intersects = (a: Rect, b: Rect): boolean =>
  a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

const grow = (r: Rect, by: number): Rect => ({
  x: r.x - by,
  y: r.y - by,
  w: r.w + 2 * by,
  h: r.h + 2 * by,
});

const inside = (r: Rect, bounds: Rect): boolean =>
  r.x >= bounds.x &&
  r.y >= bounds.y &&
  r.x + r.w <= bounds.x + bounds.w &&
  r.y + r.h <= bounds.y + bounds.h;

/**
 * Where to put a bubble of `size` next to `anchor` (docs/design/ux-direction.md 5.1): prefer the
 * side that faces the centre of `bounds`, then the other sides; the bubble stays inside `bounds`
 * (shifted along the side, never clipped), and clear of the anchor grown by 8 px and of every
 * rectangle in `avoid`. When nothing fits, a strip at the top of `bounds` (no arrow); on a phone
 * (`strip: true`) always a strip at the bottom, above `bottomInset`.
 */
export function placeBubble(opts: {
  anchor: Rect | null;
  size: { w: number; h: number };
  bounds: Rect;
  avoid: readonly Rect[];
  strip?: boolean;
  bottomInset?: number;
}): Placement {
  const { anchor, size, bounds, avoid } = opts;
  const w = Math.min(size.w, bounds.w);
  const h = size.h;
  const bottomStrip = (): Placement => ({
    x: bounds.x + (bounds.w - w) / 2,
    y: bounds.y + bounds.h - (opts.bottomInset ?? 0) - h - GAP,
    side: 'free',
  });
  const topStrip = (): Placement => ({
    x: bounds.x + (bounds.w - w) / 2,
    y: bounds.y + GAP,
    side: 'free',
  });
  if (opts.strip === true) return bottomStrip();
  if (anchor === null) return bottomStrip();
  const cx = bounds.x + bounds.w / 2;
  const cy = bounds.y + bounds.h / 2;
  const ax = anchor.x + anchor.w / 2;
  const ay = anchor.y + anchor.h / 2;
  const horizontal: Side[] = ax < cx ? ['right', 'left'] : ['left', 'right'];
  const vertical: Side[] = ay < cy ? ['bottom', 'top'] : ['top', 'bottom'];
  // a control near a vertical edge faces sideways, one near a horizontal edge faces up or down
  const wide = Math.abs(ax - cx) / bounds.w > Math.abs(ay - cy) / bounds.h;
  const order: Side[] = wide ? [...horizontal, ...vertical] : [...vertical, ...horizontal];
  const keepOut = [grow(anchor, GAP), ...avoid];
  const clamp = (v: number, lo: number, hi: number): number => Math.min(Math.max(v, lo), hi);
  for (const side of order) {
    let x: number;
    let y: number;
    const gap = GAP + ARROW;
    if (side === 'right') {
      x = anchor.x + anchor.w + gap;
      y = clamp(ay - h / 2, bounds.y + GAP, bounds.y + bounds.h - h - GAP);
    } else if (side === 'left') {
      x = anchor.x - gap - w;
      y = clamp(ay - h / 2, bounds.y + GAP, bounds.y + bounds.h - h - GAP);
    } else if (side === 'bottom') {
      y = anchor.y + anchor.h + gap;
      x = clamp(ax - w / 2, bounds.x + GAP, bounds.x + bounds.w - w - GAP);
    } else {
      y = anchor.y - gap - h;
      x = clamp(ax - w / 2, bounds.x + GAP, bounds.x + bounds.w - w - GAP);
    }
    const r: Rect = { x, y, w, h };
    if (inside(r, grow(bounds, 0)) && !keepOut.some((k) => intersects(r, k))) return { x, y, side };
  }
  // last resort: no arrow, wherever the bubble overlaps the least (nothing at all, if there is room),
  // as near the anchor as that allows
  const area = (r: Rect, k: Rect): number =>
    Math.max(0, Math.min(r.x + r.w, k.x + k.w) - Math.max(r.x, k.x)) *
    Math.max(0, Math.min(r.y + r.h, k.y + k.h) - Math.max(r.y, k.y));
  const loY = bounds.y + GAP;
  const hiY = bounds.y + bounds.h - h - GAP;
  const loX = bounds.x + GAP;
  const hiX = bounds.x + bounds.w - w - GAP;
  if (hiX >= loX && hiY >= loY) {
    let best: { x: number; y: number; cost: number; dist: number } | null = null;
    for (let y = loY; y <= hiY + 0.5; y += 12)
      for (let x = loX; x <= hiX + 0.5; x += 12) {
        const r: Rect = { x, y, w, h };
        const cost = keepOut.reduce((sum, k) => sum + area(r, k) * (k.soft === true ? 1 : 50), 0);
        const dist = Math.hypot(x + w / 2 - ax, y + h / 2 - ay);
        if (best === null || cost < best.cost || (cost === best.cost && dist < best.dist))
          best = { x, y, cost, dist };
      }
    if (best !== null) return { x: best.x, y: best.y, side: 'free' };
  }
  return topStrip();
}

export { intersects };
