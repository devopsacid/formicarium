/**
 * The nest in 3D (ADR-012 section 4.6): a vertical slice under the nest anchor along its section
 * axis, the cut-away plane that removes the terrain on the camera's side, and the camera that
 * faces the slice. Pure.
 */
import { eyeOf, FOV_Y, PITCH_MAX, type OrbitState } from './camera3d.ts';
import { slicePoint, type SliceFrame } from './picking.ts';

const BAM_TO_RAD = (Math.PI * 2) / 65536;
/** The section axis is east unless the page knows better (the wire carries no axis yet). */
export const DEFAULT_AXIS_BAM = 0;

export function sliceFrameOf(
  anchorXCm: number,
  anchorYCm: number,
  axisBam: number,
  sectionW: number,
  sectionD: number,
  groundZ: number,
): SliceFrame {
  const a = axisBam * BAM_TO_RAD;
  return {
    ax: anchorXCm,
    ay: anchorYCm,
    dirX: Math.cos(a),
    dirY: Math.sin(a),
    groundZ,
    sectionW,
    sectionD,
  };
}

/** Which side of the slice plane the eye is on: +1 along (-dirY, dirX), -1 the other way. */
export function eyeSide(f: SliceFrame, eyeX: number, eyeY: number): 1 | -1 {
  const d = (eyeX - f.ax) * -f.dirY + (eyeY - f.ay) * f.dirX;
  return d >= 0 ? 1 : -1;
}

/** Plane (nx, ny, nz, w) in world coordinates: points with `dot + w > 0` are on the eye's side and are cut away. */
export function cutPlane(f: SliceFrame, side: 1 | -1): [number, number, number, number] {
  const nx = -f.dirY * side;
  const ny = f.dirX * side;
  return [nx, ny, 0, -(nx * f.ax + ny * f.ay)];
}

/** The camera state that faces the slice from `side`, with the whole section in view. */
export function faceSlice(f: SliceFrame, side: 1 | -1, viewW: number, viewH: number): OrbitState {
  const gx = f.dirY * side; // ground direction the camera looks toward: -side * normal
  const gy = -f.dirX * side;
  const pitch = (28 * Math.PI) / 180;
  const pxPerCm = Math.min(viewW / (f.sectionW * 1.15), viewH / (f.sectionD * 1.5));
  return {
    tx: f.ax + (f.dirX * f.sectionW) / 2,
    ty: f.ay + (f.dirY * f.sectionW) / 2,
    yaw: Math.atan2(gx, -gy),
    pitch: Math.min(pitch, PITCH_MAX),
    dist: viewH / (2 * Math.tan(FOV_Y / 2) * pxPerCm),
  };
}

/**
 * The camera state that puts the section point (`sx` along the axis, `sy` down from the ground
 * line, cm) at the centre of the view. The orbit pivots on the ground plane, so the pivot moves
 * toward the eye by `depth / tan(pitch)` (the eye ray through a point below ground meets the
 * ground that much earlier). A camera that looks along the slice (more than 60
 * degrees off the normal) is turned to face it from the side the eye is on. Pitch and distance
 * are kept. `groundAt` is the terrain height (the pivot's plane follows it).
 */
export function centreOnSlice(
  o: OrbitState,
  f: SliceFrame,
  sx: number,
  sy: number,
  groundAt: (x: number, y: number) => number,
): OrbitState {
  const e = eyeOf(o);
  const side = eyeSide(f, e.x, e.y);
  let yaw = o.yaw;
  if (Math.abs(Math.sin(yaw) * -f.dirY + -Math.cos(yaw) * f.dirX) < 0.5) {
    yaw = faceSlice(f, side, 1, 1).yaw;
  }
  const fx = Math.sin(yaw);
  const fy = -Math.cos(yaw);
  const p = slicePoint(f, sx, sy);
  const run = 1 / Math.tan(o.pitch);
  let tx = p.x;
  let ty = p.y;
  for (let i = 0; i < 6; i++) {
    const d = groundAt(tx, ty) - p.z; // the point's depth below the pivot plane
    tx = p.x - fx * d * run;
    ty = p.y - fy * d * run;
  }
  return { ...o, tx, ty, yaw };
}
