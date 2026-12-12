/**
 * Picking (ADR-012 section 4.8): a ray marched over the CPU height copy in 2 cm steps and refined
 * by bisection, and a ray against a nest's section plane. Pure.
 */
import type { Ray } from './camera3d.ts';

/** 1 hq = 1/4 mm = 0.025 cm. */
export const HQ_CM = 0.025;
export const MARCH_STEP_CM = 2;

export interface HeightField {
  tw: number;
  th: number;
  /** Cell size, cm (2). */
  cellCm: number;
  heightHq: Uint16Array;
  /** Height of the lowest cell, cm: the scene's z = 0 (default 0). */
  baseCm?: number;
}

/** Terrain height (cm) under a world point, bilinear; the nearest edge cell outside the world. */
export function heightAtCm(hf: HeightField, x: number, y: number): number {
  const fx = Math.min(Math.max(x / hf.cellCm - 0.5, 0), hf.tw - 1);
  const fy = Math.min(Math.max(y / hf.cellCm - 0.5, 0), hf.th - 1);
  const ix = Math.min(Math.floor(fx), hf.tw - 2 < 0 ? 0 : hf.tw - 2);
  const iy = Math.min(Math.floor(fy), hf.th - 2 < 0 ? 0 : hf.th - 2);
  const tx = fx - ix;
  const ty = fy - iy;
  const ix1 = Math.min(ix + 1, hf.tw - 1);
  const iy1 = Math.min(iy + 1, hf.th - 1);
  const h = hf.heightHq;
  const a = h[iy * hf.tw + ix] as number;
  const b = h[iy * hf.tw + ix1] as number;
  const c = h[iy1 * hf.tw + ix] as number;
  const d = h[iy1 * hf.tw + ix1] as number;
  return (a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty) * HQ_CM - (hf.baseCm ?? 0);
}

export interface GroundHit {
  x: number;
  y: number;
  z: number;
  t: number;
}

/** First crossing of the ray with the terrain surface within `maxT`, or null. */
export function marchHeightField(
  r: Ray,
  hf: HeightField,
  worldW: number,
  worldH: number,
  maxT = 20000,
): GroundHit | null {
  const above = (t: number): boolean => {
    const x = r.ox + r.dx * t;
    const y = r.oy + r.dy * t;
    return r.oz + r.dz * t > heightAtCm(hf, x, y);
  };
  const inside = (t: number): boolean => {
    const x = r.ox + r.dx * t;
    const y = r.oy + r.dy * t;
    return x >= 0 && y >= 0 && x <= worldW && y <= worldH;
  };
  let prev = 0;
  if (!above(0)) return null;
  for (let t = MARCH_STEP_CM; t <= maxT; t += MARCH_STEP_CM) {
    if (!inside(t) && r.dz >= 0) return null;
    if (!above(t)) {
      let lo = prev;
      let hi = t;
      for (let i = 0; i < 18; i++) {
        const mid = (lo + hi) / 2;
        if (above(mid)) lo = mid;
        else hi = mid;
      }
      const x = r.ox + r.dx * hi;
      const y = r.oy + r.dy * hi;
      if (x < 0 || y < 0 || x > worldW || y > worldH) return null;
      return { x, y, z: r.oz + r.dz * hi, t: hi };
    }
    prev = t;
  }
  return null;
}

/** A nest's vertical slice: under `anchor`, along the unit axis direction, `groundZ` its top edge. */
export interface SliceFrame {
  ax: number;
  ay: number;
  dirX: number;
  dirY: number;
  groundZ: number;
  sectionW: number;
  sectionD: number;
}

/** Section headroom above the ground line (cells), as `SOIL_HEADROOM_CELLS`. */
export const SLICE_HEADROOM = 32;

/** World point of a section point `(sx, sy)` (cm; `sy` positive down from the ground line). */
export function slicePoint(
  f: SliceFrame,
  sx: number,
  sy: number,
): { x: number; y: number; z: number } {
  return { x: f.ax + sx * f.dirX, y: f.ay + sx * f.dirY, z: f.groundZ - sy };
}

/** The section point (cm, `y` down from the ground line) where the ray meets the slice plane, or null. */
export function sliceCoords(r: Ray, f: SliceFrame): { x: number; y: number } | null {
  // the plane contains the anchor, the axis and the vertical: its normal is horizontal
  const nx = -f.dirY;
  const ny = f.dirX;
  const denom = r.dx * nx + r.dy * ny;
  if (Math.abs(denom) < 1e-9) return null;
  const t = ((f.ax - r.ox) * nx + (f.ay - r.oy) * ny) / denom;
  if (t < 0) return null;
  const px = r.ox + r.dx * t;
  const py = r.oy + r.dy * t;
  const pz = r.oz + r.dz * t;
  return { x: (px - f.ax) * f.dirX + (py - f.ay) * f.dirY, y: f.groundZ - pz };
}

/** The section cell (x, y) hit by the ray, or null. y runs from -32 (headroom) to D - 1. */
export function pickSliceCell(r: Ray, f: SliceFrame): { x: number; y: number } | null {
  const c = sliceCoords(r, f);
  if (c === null) return null;
  const x = Math.floor(c.x);
  const y = Math.floor(c.y);
  if (x < 0 || x >= f.sectionW || y < -SLICE_HEADROOM || y >= f.sectionD) return null;
  return { x, y };
}
