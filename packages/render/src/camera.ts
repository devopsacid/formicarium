/**
 * Pure camera maths. World units are cm; the camera centre is a world point and `zoom` is
 * screen px per cm. No DOM, no Pixi.
 */
export const ANT_LENGTH_CM = 0.5;
/** An ant (0.5 cm) fills about 20 px at the closest zoom. */
export const ANT_PX_AT_MAX_ZOOM = 20;
export const MAX_ZOOM = ANT_PX_AT_MAX_ZOOM / ANT_LENGTH_CM;
/** Level of detail thresholds in px per cm (spec section 11). */
export const CLOSE_MIN_ZOOM = 12;
export const MID_MIN_ZOOM = 1.5;

export type LodBand = 'close' | 'mid' | 'far';

export function lodBand(zoom: number): LodBand {
  return zoom >= CLOSE_MIN_ZOOM ? 'close' : zoom >= MID_MIN_ZOOM ? 'mid' : 'far';
}

export interface CameraState {
  /** World point at the view centre, cm. */
  readonly x: number;
  readonly y: number;
  /** px per cm. */
  readonly zoom: number;
  readonly viewW: number;
  readonly viewH: number;
  readonly worldW: number;
  readonly worldH: number;
}

export interface RectCm {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Zoom at which the whole world fits the view. */
export function minZoom(c: Pick<CameraState, 'viewW' | 'viewH' | 'worldW' | 'worldH'>): number {
  return Math.min(c.viewW / c.worldW, c.viewH / c.worldH);
}

function clampAxis(center: number, half: number, size: number): number {
  if (half * 2 >= size) return size / 2;
  return Math.min(Math.max(center, half), size - half);
}

/** Clamp zoom to its range and the centre so the view stays inside the world. */
export function clampCamera(c: CameraState): CameraState {
  const zoom = Math.min(Math.max(c.zoom, minZoom(c)), Math.max(MAX_ZOOM, minZoom(c)));
  return {
    ...c,
    zoom,
    x: clampAxis(c.x, c.viewW / (2 * zoom), c.worldW),
    y: clampAxis(c.y, c.viewH / (2 * zoom), c.worldH),
  };
}

export function createCamera(
  worldW: number,
  worldH: number,
  viewW: number,
  viewH: number,
): CameraState {
  const base = { x: worldW / 2, y: worldH / 2, zoom: 1, viewW, viewH, worldW, worldH };
  return clampCamera({ ...base, zoom: minZoom(base) });
}

/** The whole world fits and is centred: the view the page starts with ("reset view"). */
export function fitCamera(c: CameraState): CameraState {
  return clampCamera({ ...c, x: c.worldW / 2, y: c.worldH / 2, zoom: minZoom(c) });
}

export function resizeCamera(c: CameraState, viewW: number, viewH: number): CameraState {
  return clampCamera({ ...c, viewW, viewH });
}

export function setWorldSize(c: CameraState, worldW: number, worldH: number): CameraState {
  return clampCamera({ ...c, worldW, worldH });
}

export function worldToScreen(c: CameraState, x: number, y: number): { x: number; y: number } {
  return { x: (x - c.x) * c.zoom + c.viewW / 2, y: (y - c.y) * c.zoom + c.viewH / 2 };
}

export function screenToWorld(c: CameraState, sx: number, sy: number): { x: number; y: number } {
  return { x: (sx - c.viewW / 2) / c.zoom + c.x, y: (sy - c.viewH / 2) / c.zoom + c.y };
}

/** Drag by (dx, dy) screen px: the content follows the pointer. */
export function panByPx(c: CameraState, dx: number, dy: number): CameraState {
  return clampCamera({ ...c, x: c.x - dx / c.zoom, y: c.y - dy / c.zoom });
}

/** Multiply the zoom by `factor` keeping the world point under screen (sx, sy) fixed. */
export function zoomAbout(c: CameraState, factor: number, sx: number, sy: number): CameraState {
  const anchor = screenToWorld(c, sx, sy);
  const zoom = Math.min(Math.max(c.zoom * factor, minZoom(c)), Math.max(MAX_ZOOM, minZoom(c)));
  return clampCamera({
    ...c,
    zoom,
    x: anchor.x - (sx - c.viewW / 2) / zoom,
    y: anchor.y - (sy - c.viewH / 2) / zoom,
  });
}

export function visibleRectCm(c: CameraState): RectCm {
  const hx = c.viewW / (2 * c.zoom);
  const hy = c.viewH / (2 * c.zoom);
  return {
    x0: Math.max(0, c.x - hx),
    y0: Math.max(0, c.y - hy),
    x1: Math.min(c.worldW, c.x + hx),
    y1: Math.min(c.worldH, c.y + hy),
  };
}
