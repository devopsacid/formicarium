/**
 * The nest in 3D (ADR-012 section 4.6): a vertical slice under the nest anchor along its section
 * axis, the cut-away plane that removes the terrain on the camera's side, and the camera that
 * faces the slice. Pure.
 */
import { FOV_Y, PITCH_MAX, type OrbitState } from './camera3d.ts';
import type { SliceFrame } from './picking.ts';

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
