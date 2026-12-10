/** Pure orbit-camera maths (ADR-012 section 4.7). World: x, y on the ground in cm, z up. */
export interface OrbitState {
  /** Ground target, cm. */
  tx: number;
  ty: number;
  /** Radians, free. 0 looks along +y. */
  yaw: number;
  /** Radians above the ground plane, clamped to PITCH_MIN..PITCH_MAX. */
  pitch: number;
  /** Eye distance from the target, cm. */
  dist: number;
}

export const PITCH_MIN = (15 * Math.PI) / 180;
export const PITCH_MAX = (89 * Math.PI) / 180;
export const DIST_MIN = 3;

export interface OrbitLimits {
  distMax: number;
  worldW: number;
  worldH: number;
}

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

export function clampOrbit(s: OrbitState, lim: OrbitLimits): OrbitState {
  return {
    tx: clamp(s.tx, 0, lim.worldW),
    ty: clamp(s.ty, 0, lim.worldH),
    yaw: s.yaw,
    pitch: clamp(s.pitch, PITCH_MIN, PITCH_MAX),
    dist: clamp(s.dist, DIST_MIN, lim.distMax),
  };
}

/** Eye position for a state. */
export function eyeOf(s: OrbitState): { x: number; y: number; z: number } {
  const cp = Math.cos(s.pitch);
  return {
    x: s.tx - Math.sin(s.yaw) * cp * s.dist,
    y: s.ty - Math.cos(s.yaw) * cp * s.dist,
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
  const sy = Math.sin(s.yaw);
  const cy = Math.cos(s.yaw);
  // Screen right is (cos yaw, -sin yaw); screen up on the ground is (sin yaw, cos yaw).
  const rx = cy;
  const ry = -sy;
  const fx = sy;
  const fy = cy;
  const fScale = 1 / Math.sin(s.pitch);
  return clampOrbit(
    {
      ...s,
      tx: s.tx - (dxPx * rx - dyPx * fx * fScale) * k,
      ty: s.ty - (dxPx * ry - dyPx * fy * fScale) * k,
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
  const RAD_PER_PX = 0.006;
  return clampOrbit(
    { ...s, yaw: s.yaw + dYawPx * RAD_PER_PX, pitch: s.pitch + dPitchPx * RAD_PER_PX },
    lim,
  );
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
