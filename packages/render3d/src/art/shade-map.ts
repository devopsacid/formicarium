/**
 * Ground shade of the 3D view (style guide `environments-art.md` section 4a): one byte per terrain
 * cell that says how much a prop darkens the ground there, 0 for open ground. It replaces a shadow
 * map: every stone, log, root, trunk, wall and tuft stamps a soft contact patch under itself and a
 * cast shadow that falls away from the sun by its height. The terrain shader reads it with one
 * linear fetch. Built on a world, prop-density or biome change, never per frame; pure numbers, so
 * a later lane (predators, a bird shadow) can stamp the same way with `stampCapsule`.
 */
import type { TerrainObject } from '@formicarium/protocol';
import { HQ_CM } from '../picking.ts';
import { keepMesh, propMeshFor, type PropMesh } from '../props.ts';
import type { Rgb } from './lighting.ts';

const PU_PER_CM = 256;

/** A cast shadow is never longer than this (cm): a 30 cm trunk under a low sun stays a patch. */
export const SHADOW_MAX_CM = 26;
/** Soft rim of every stamp, cm (the map has one texel per 2 cm cell, read with linear filtering). */
export const SHADE_SOFT_CM = 2.6;

/** Darkness of the contact patch and of the cast shadow per prop mesh, 0..1. */
export const SHADE_STRENGTH: Readonly<Record<PropMesh, readonly [number, number]>> = {
  stone: [0.62, 0.8],
  log: [0.6, 0.78],
  root: [0.45, 0.5],
  trunk: [0.7, 0.72],
  cards: [0.3, 0.26],
  wall: [0.55, 0.78],
  frond: [0.5, 0.4],
  planter: [0.7, 0.72],
  drum: [0.7, 0.76],
};

/**
 * Darken `out` (`tw` x `th` bytes, one per `cellCm` cell) along the capsule from (`ax`, `ay`) to
 * (`bx`, `by`) of radius `r` (cm, map space): full `strength` inside, fading over `SHADE_SOFT_CM`.
 * A stamp never lightens a cell (the darkest stamp wins).
 */
export function stampCapsule(
  out: Uint8Array,
  tw: number,
  th: number,
  cellCm: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  r: number,
  strength: number,
): void {
  const reach = r + SHADE_SOFT_CM;
  const x0 = Math.max(0, Math.floor((Math.min(ax, bx) - reach) / cellCm));
  const x1 = Math.min(tw - 1, Math.floor((Math.max(ax, bx) + reach) / cellCm));
  const y0 = Math.max(0, Math.floor((Math.min(ay, by) - reach) / cellCm));
  const y1 = Math.min(th - 1, Math.floor((Math.max(ay, by) + reach) / cellCm));
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const px = (x + 0.5) * cellCm - ax;
      const py = (y + 0.5) * cellCm - ay;
      const t = len2 > 0 ? Math.min(1, Math.max(0, (px * dx + py * dy) / len2)) : 0;
      const d = Math.hypot(px - dx * t, py - dy * t);
      if (d >= reach) continue;
      const k = d <= r ? 1 : 1 - (d - r) / SHADE_SOFT_CM;
      const v = Math.round(255 * strength * k * k * (3 - 2 * k));
      const i = y * tw + x;
      if (v > (out[i] as number)) out[i] = v;
    }
}

/**
 * Fill `out` for the props the preset keeps (the thinning of `buildProps`). `sunDir` is the scene
 * direction towards the sun (scene y is the mirrored map y), so shadows fall along
 * (-sunDir.x, +sunDir.y) on the map, `height / tan(elevation)` long.
 */
export function fillShadeMap(
  objects: readonly TerrainObject[],
  density: number,
  sunDir: Rgb,
  tw: number,
  th: number,
  cellCm: number,
  out: Uint8Array,
  biome = 0,
): void {
  out.fill(0);
  const flat = Math.hypot(sunDir[0], sunDir[1]);
  const reachPerCm = flat / Math.max(sunDir[2], 0.2);
  const sx = flat > 0 ? -sunDir[0] / flat : 0;
  const sy = flat > 0 ? sunDir[1] / flat : 0;
  for (let i = 0; i < objects.length; i++) {
    const o = objects[i] as TerrainObject;
    const mesh = propMeshFor(o, biome);
    if (mesh === null || !keepMesh(mesh, i, density)) continue;
    const [contact, cast] = SHADE_STRENGTH[mesh];
    const x = o.x / PU_PER_CM;
    const y = o.y / PU_PER_CM;
    const r = Math.max(o.radiusPu / PU_PER_CM, 0.05);
    const h = Math.max(o.heightHq * HQ_CM, 0.05);
    const put = (ax: number, ay: number, bx: number, by: number, rad: number, s: number): void =>
      stampCapsule(out, tw, th, cellCm, ax, ay, bx, by, rad, s);
    if (mesh !== 'log' && mesh !== 'root' && mesh !== 'wall') {
      const len = Math.min(SHADOW_MAX_CM, h * reachPerCm);
      const leafy = mesh === 'cards' || mesh === 'frond';
      put(x, y, x + sx * len, y + sy * len, leafy ? r * 0.7 : r * 0.92, cast);
      if (mesh !== 'cards') put(x, y, x, y, leafy ? r * 0.8 : r * 1.2, contact);
      continue;
    }
    // log, root, wall: a segment; the shadow is the segment swept away from the sun
    const x2 = o.x2 / PU_PER_CM;
    const y2 = o.y2 / PU_PER_CM;
    const top = mesh === 'wall' ? h : r * 1.6;
    const len = Math.min(SHADOW_MAX_CM, top * reachPerCm);
    put(x, y, x2, y2, r * 1.15, contact);
    const steps = Math.max(1, Math.ceil(len / Math.max(r, cellCm)));
    for (let k = 1; k <= steps; k++) {
      const d = (len * k) / steps;
      put(x + sx * d, y + sy * d, x2 + sx * d, y2 + sy * d, r, cast);
    }
  }
}
