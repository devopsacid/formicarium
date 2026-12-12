/**
 * Ground footprint of the view (ADR-012 section 4.7): the frustum meets the ground plane, the
 * result is clipped to a square of `FOCUS_MAX_CHUNKS` chunks around the target, so a view toward
 * the horizon never makes the whole world "near". Pure.
 */
import { FIELD_CHUNK_CM } from '@formicarium/protocol';
import { FOV_Y, eyeOf, rayFromScreen, rayPlaneZ, type OrbitState } from './camera3d.ts';

export const FOCUS_MAX_CHUNKS = 12;
export const FOCUS_MAX_CM = FOCUS_MAX_CHUNKS * FIELD_CHUNK_CM;

export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Bounding box of the view on the ground, clipped to the focus square and to the world. */
export function groundFootprint(
  s: OrbitState,
  viewW: number,
  viewH: number,
  worldW: number,
  worldH: number,
): Rect {
  const half = FOCUS_MAX_CM / 2;
  const e = eyeOf(s);
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  const corners = [
    [0, 0],
    [viewW, 0],
    [viewW, viewH],
    [0, viewH],
  ] as const;
  for (const [cx, cy] of corners) {
    const r = rayFromScreen(s, FOV_Y, viewW, viewH, cx, cy);
    const hit = rayPlaneZ(r, 0);
    let x: number;
    let y: number;
    if (hit === null) {
      // above the horizon: the far point of the focus square along that ray's ground direction
      const g = Math.hypot(r.dx, r.dy) || 1;
      x = e.x + (r.dx / g) * FOCUS_MAX_CM;
      y = e.y + (r.dy / g) * FOCUS_MAX_CM;
    } else {
      x = hit.x;
      y = hit.y;
    }
    x = Math.min(Math.max(x, s.tx - half), s.tx + half);
    y = Math.min(Math.max(y, s.ty - half), s.ty + half);
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return {
    x0: Math.max(0, x0),
    y0: Math.max(0, y0),
    x1: Math.min(worldW, x1),
    y1: Math.min(worldH, y1),
  };
}
