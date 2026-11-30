import { PU_PER_CM, type WorldObjects } from '@formicarium/protocol';
import { clampCamera, minZoom, type CameraState, type RectCm } from './camera.ts';

/** A free area this much taller than wide counts as a portrait phone. */
const PORTRAIT_RATIO = 1.15;

export const isPortraitView = (viewW: number, viewH: number): boolean =>
  viewH > viewW * PORTRAIT_RATIO;

/** The nest entrances and food piles of the surface (cm, with pile radii), or null if there are none. */
export function contentBounds(world: WorldObjects): RectCm | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const e of world.entrances) {
    if (e.layer !== 0) continue;
    const x = e.x / PU_PER_CM;
    const y = e.y / PU_PER_CM;
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  for (const p of world.piles) {
    const x = p.x / PU_PER_CM;
    const y = p.y / PU_PER_CM;
    const r = p.radiusPu / PU_PER_CM;
    x0 = Math.min(x0, x - r);
    x1 = Math.max(x1, x + r);
    y0 = Math.min(y0, y - r);
    y1 = Math.max(y1, y + r);
  }
  return x0 > x1 || y0 > y1 ? null : { x0, y0, x1, y1 };
}

/**
 * Zoom to `rect` (cm) with `padPx` of screen margin on every side, centred, within the camera
 * limits. `topPx` is a band at the top that something covers (the mission tracker): the
 * rectangle is framed in the part below it.
 */
export function frameRect(cam: CameraState, rect: RectCm, padPx: number, topPx = 0): CameraState {
  const w = Math.max(1, rect.x1 - rect.x0);
  const h = Math.max(1, rect.y1 - rect.y0);
  const top = Math.min(Math.max(0, topPx), cam.viewH / 2);
  const zoom = Math.min((cam.viewW - 2 * padPx) / w, (cam.viewH - top - 2 * padPx) / h);
  const z = Math.max(zoom, minZoom(cam));
  return clampCamera({
    ...cam,
    zoom: z,
    x: (rect.x0 + rect.x1) / 2,
    // the view centre sits half the covered band above the middle of the uncovered part
    y: (rect.y0 + rect.y1) / 2 - top / 2 / z,
  });
}
