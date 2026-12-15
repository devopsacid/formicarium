/**
 * Pure orbit-camera maths (ADR-012 section 4.7). Coordinates are the 2D ones: x right, y down on
 * the screen of the top-down view, z up, all in cm. Yaw 0 looks toward -y (screen up in 2D), so
 * at pitch 89 degrees the 3D view is the 2D view. The renderer mirrors y into the three.js scene
 * (`sceneY = -y`) at its boundary; nothing here knows about three.
 */
import type { CameraState } from '@formicarium/render/camera';

export interface OrbitState {
  /** Ground target, cm. */
  tx: number;
  ty: number;
  /** Radians, free. 0 looks toward -y. Positive turns the view clockwise seen from above. */
  yaw: number;
  /** Radians above the ground plane, clamped to PITCH_MIN..PITCH_MAX. */
  pitch: number;
  /** Eye distance from the target, cm. */
  dist: number;
}

/** Vertical field of view (radians). */
export const FOV_Y = (50 * Math.PI) / 180;
export const PITCH_MIN = (15 * Math.PI) / 180;
export const PITCH_MAX = (89 * Math.PI) / 180;
/** The camera starts, and Fit returns, tilted this far above the ground so the relief shows. */
export const START_PITCH = (50 * Math.PI) / 180;
export const DIST_MIN = 3;
const RAD_PER_PX = 0.006;

export interface OrbitLimits {
  distMax: number;
  worldW: number;
  worldH: number;
}

export interface Ray {
  ox: number;
  oy: number;
  oz: number;
  /** Unit direction. */
  dx: number;
  dy: number;
  dz: number;
}

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

export function clampOrbit(s: OrbitState, lim: OrbitLimits): OrbitState {
  return {
    tx: clamp(s.tx, 0, lim.worldW),
    ty: clamp(s.ty, 0, lim.worldH),
    yaw: s.yaw,
    pitch: clamp(s.pitch, PITCH_MIN, PITCH_MAX),
    dist: clamp(s.dist, DIST_MIN, Math.max(DIST_MIN, lim.distMax)),
  };
}

/** Ground direction the camera looks toward (screen up on the ground). */
function forwardOf(yaw: number): { x: number; y: number } {
  return { x: Math.sin(yaw), y: -Math.cos(yaw) };
}

/** Eye position for a state (z above the target's ground plane). */
export function eyeOf(s: OrbitState): { x: number; y: number; z: number } {
  const cp = Math.cos(s.pitch);
  const f = forwardOf(s.yaw);
  return {
    x: s.tx - f.x * cp * s.dist,
    y: s.ty - f.y * cp * s.dist,
    z: Math.sin(s.pitch) * s.dist,
  };
}

/** Pan so that content follows the pointer: dx, dy in screen px, `pxPerCm` at the target. */
export function panBy(
  s: OrbitState,
  dxPx: number,
  dyPx: number,
  pxPerCm: number,
  lim: OrbitLimits,
): OrbitState {
  const k = 1 / pxPerCm;
  const f = forwardOf(s.yaw);
  const rx = Math.cos(s.yaw);
  const ry = Math.sin(s.yaw);
  const fScale = 1 / Math.sin(s.pitch);
  return clampOrbit(
    {
      ...s,
      tx: s.tx - dxPx * rx * k + dyPx * f.x * k * fScale,
      ty: s.ty - dxPx * ry * k + dyPx * f.y * k * fScale,
    },
    lim,
  );
}

export function orbitBy(
  s: OrbitState,
  dYawPx: number,
  dPitchPx: number,
  lim: OrbitLimits,
): OrbitState {
  return clampOrbit(
    { ...s, yaw: s.yaw + dYawPx * RAD_PER_PX, pitch: s.pitch + dPitchPx * RAD_PER_PX },
    lim,
  );
}

/** Turn the view by `radians` (clockwise seen from above is positive). */
export function rotateBy(s: OrbitState, radians: number): OrbitState {
  return { ...s, yaw: s.yaw + radians };
}

/** Two-finger vertical drag of `dyPx`: dragging up (negative) raises the pitch toward top-down. */
export function tiltBy(s: OrbitState, dyPx: number, lim: OrbitLimits): OrbitState {
  return clampOrbit({ ...s, pitch: s.pitch - dyPx * RAD_PER_PX }, lim);
}

/** Wheel or pinch zoom: factor > 1 zooms in. */
export function zoomBy(s: OrbitState, factor: number, lim: OrbitLimits): OrbitState {
  return clampOrbit({ ...s, dist: s.dist / factor }, lim);
}

/** Pixels per cm on the ground at the target for a vertical fov (radians) and viewport height. */
export function pxPerCmAt(s: OrbitState, fovY: number, viewH: number): number {
  return viewH / (2 * Math.tan(fovY / 2) * s.dist);
}

/** Near and far planes scale with the distance (ADR-012 section 4.7). */
export function planesFor(s: OrbitState, worldDiag: number): { near: number; far: number } {
  return { near: Math.max(0.5, s.dist * 0.05), far: s.dist + worldDiag * 2 };
}

/** The world ray through a screen point (px, origin top left of the view). */
export function rayFromScreen(
  s: OrbitState,
  fovY: number,
  viewW: number,
  viewH: number,
  sx: number,
  sy: number,
): Ray {
  const e = eyeOf(s);
  const cp = Math.cos(s.pitch);
  const sp = Math.sin(s.pitch);
  const g = forwardOf(s.yaw);
  const th = Math.tan(fovY / 2);
  const ndcX = (sx / viewW) * 2 - 1;
  const ndcY = 1 - (sy / viewH) * 2;
  const a = th * (viewW / viewH) * ndcX;
  const b = th * ndcY;
  const rx = Math.cos(s.yaw);
  const ry = Math.sin(s.yaw);
  // forward = (g cp, -sp); right = (rx, ry, 0); up = (g sp, cp)
  let dx = g.x * cp + rx * a + g.x * sp * b;
  let dy = g.y * cp + ry * a + g.y * sp * b;
  let dz = -sp + cp * b;
  const n = Math.hypot(dx, dy, dz);
  dx /= n;
  dy /= n;
  dz /= n;
  return { ox: e.x, oy: e.y, oz: e.z, dx, dy, dz };
}

/** Where the ray meets the plane z = `z`, or null when it points away from it. */
export function rayPlaneZ(r: Ray, z: number): { x: number; y: number; t: number } | null {
  if (Math.abs(r.dz) < 1e-9) return null;
  const t = (z - r.oz) / r.dz;
  if (t < 0) return null;
  return { x: r.ox + r.dx * t, y: r.oy + r.dy * t, t };
}

/**
 * Zoom by `factor` keeping the ground point (plane z = 0) under screen (sx, sy) fixed: the
 * wheel zooms about the cursor (ADR-012 section 4.7).
 */
export function zoomAbout(
  s: OrbitState,
  factor: number,
  sx: number,
  sy: number,
  viewW: number,
  viewH: number,
  lim: OrbitLimits,
): OrbitState {
  const before = rayPlaneZ(rayFromScreen(s, FOV_Y, viewW, viewH, sx, sy), 0);
  const z = zoomBy(s, factor, lim);
  if (before === null) return z;
  const after = rayPlaneZ(rayFromScreen(z, FOV_Y, viewW, viewH, sx, sy), 0);
  if (after === null) return z;
  return clampOrbit({ ...z, tx: z.tx + before.x - after.x, ty: z.ty + before.y - after.y }, lim);
}

/** 2D camera to 3D: the centre is the target, the zoom sets the distance, pitch is as given (default top-down). */
export function fromCamera2D(cam: CameraState, yaw: number, pitch = PITCH_MAX): OrbitState {
  return {
    tx: cam.x,
    ty: cam.y,
    yaw,
    pitch,
    dist: cam.viewH / (2 * Math.tan(FOV_Y / 2) * cam.zoom),
  };
}

/** 3D to the 2D camera the page reads: the target and the px per cm at it. */
export function toCamera2D(
  s: OrbitState,
  viewW: number,
  viewH: number,
  worldW: number,
  worldH: number,
): CameraState {
  return { x: s.tx, y: s.ty, zoom: pxPerCmAt(s, FOV_Y, viewH), viewW, viewH, worldW, worldH };
}

/** Largest distance: the whole world fits the view (the 2D minimum zoom). */
export function distMaxFor(viewW: number, viewH: number, worldW: number, worldH: number): number {
  const minZoom = Math.min(viewW / worldW, viewH / worldH);
  return viewH / (2 * Math.tan(FOV_Y / 2) * minZoom);
}

/**
 * Smallest distance at which the whole world fits the view at `pitch`, yaw 0, looking at the
 * world centre (the corners must fall inside the frustum; the near edge is wider on screen than
 * the far one, so a tilted fit is farther than the top-down one). At least the top-down fit.
 */
export function fitDistFor(
  pitch: number,
  viewW: number,
  viewH: number,
  worldW: number,
  worldH: number,
): number {
  const top = distMaxFor(viewW, viewH, worldW, worldH);
  const th = Math.tan(FOV_Y / 2);
  const aspect = viewW / viewH;
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const fits = (d: number): boolean => {
    const ey = worldH / 2 + cp * d;
    const ez = sp * d;
    for (const [cx, cy] of [
      [0, 0],
      [worldW, 0],
      [0, worldH],
      [worldW, worldH],
    ] as const) {
      const dx = cx - worldW / 2;
      const dy = cy - ey;
      const f = -dy * cp + ez * sp;
      const u = -dy * sp - ez * cp;
      if (f <= 0 || Math.abs(dx / f) > th * aspect || Math.abs(u / f) > th) return false;
    }
    return true;
  };
  let lo = top;
  let hi = top * 4;
  if (fits(lo)) return top;
  for (let i = 0; i < 40; i++) {
    const m = (lo + hi) / 2;
    if (fits(m)) hi = m;
    else lo = m;
  }
  return hi;
}
