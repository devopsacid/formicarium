import type { Point } from './types.ts';

/** Squared distance from `p` to the segment a-b. */
export function distSqToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const ex = a.x + t * dx - p.x;
  const ey = a.y + t * dy - p.y;
  return ex * ex + ey * ey;
}

/** The stroke as a polyline of points (a single point is a dot). */
export function polyline(points: readonly number[]): Point[] {
  const out: Point[] = [];
  for (let i = 0; i + 1 < points.length; i += 2)
    out.push({ x: points[i] as number, y: points[i + 1] as number });
  return out;
}

/** Smallest distance (cm) from `p` to the stroke polyline; Infinity for an empty stroke. */
export function strokeDistanceTo(points: readonly number[], p: Point): number {
  const line = polyline(points);
  let best = Infinity;
  if (line.length === 1) return Math.hypot((line[0] as Point).x - p.x, (line[0] as Point).y - p.y);
  for (let i = 0; i + 1 < line.length; i++) {
    const d = distSqToSegment(p, line[i] as Point, line[i + 1] as Point);
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}

/**
 * True if the stroke (a polyline: the segments between its points count, not only the points,
 * because a fast drag leaves gaps) comes within `r` cm plus its own brush radius of `p`.
 */
export function touches(
  stroke: { points: readonly number[]; radiusCm: number },
  p: Point,
  r: number,
): boolean {
  return strokeDistanceTo(stroke.points, p) <= r + stroke.radiusCm;
}

/** Smallest distance between a polyline and the segment a-b (0 when they cross). */
export function strokeDistanceToSegment(points: readonly number[], a: Point, b: Point): number {
  const line = polyline(points);
  if (line.length === 0) return Infinity;
  let best = Infinity;
  const consider = (d: number): void => {
    if (d < best) best = d;
  };
  for (const p of line) consider(Math.sqrt(distSqToSegment(p, a, b)));
  for (let i = 0; i + 1 < line.length; i++) {
    const p = line[i] as Point;
    const q = line[i + 1] as Point;
    if (segmentsCross(p, q, a, b)) return 0;
    consider(Math.sqrt(distSqToSegment(a, p, q)));
    consider(Math.sqrt(distSqToSegment(b, p, q)));
  }
  return best;
}

function orient(a: Point, b: Point, c: Point): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function segmentsCross(p: Point, q: Point, a: Point, b: Point): boolean {
  const d1 = orient(a, b, p);
  const d2 = orient(a, b, q);
  const d3 = orient(p, q, a);
  const d4 = orient(p, q, b);
  return d1 * d2 < 0 && d3 * d4 < 0;
}
