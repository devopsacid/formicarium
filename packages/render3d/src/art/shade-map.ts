/**
 * Ground shade of the 3D view (style guide `environments-art.md` section 4a): one byte per terrain
 * cell that says how much a prop darkens the ground there, 0 for open ground. It replaces a shadow
 * map: every stone, log, root, trunk, wall and tuft stamps a soft contact patch under itself and a
 * cast shadow that falls away from the sun by its height. The terrain shader reads it with one
 * linear fetch. Built on a world, prop-density or biome change, never per frame; pure numbers, so
 * a later lane (predators, a bird shadow) can stamp the same way with `stampCapsule`.
 */
import { FeatureKind, type TerrainObject } from '@formicarium/protocol';
import { HQ_CM } from '../picking.ts';
import type { CanvasTheme } from '@formicarium/render/tokens';
import { TRUNK_CUT_CM, keepMesh, propMeshFor, propViewHeight, type PropMesh } from '../props.ts';
import type { Rgb } from './lighting.ts';

const PU_PER_CM = 256;

/** A cast shadow is never longer than this (cm): a 30 cm trunk under a low sun stays a patch. */
export const SHADOW_MAX_CM = 26;
/** Soft rim of every stamp, cm (the map has one texel per 2 cm cell, read with linear filtering). */
export const SHADE_SOFT_CM = 2.6;

/**
 * A cut trunk (`TRUNK_CUT_CM`) tells its crown by a dappled shade: `CANOPY_BLOBS` soft patches
 * inside a disc of `CANOPY_REACH` trunk radii (at most `CANOPY_MAX_CM`), pushed away from the sun,
 * each at most `CANOPY_STRENGTH` dark. Light enough that the ground under a tree stays in the
 * lightness band; the trunk's own contact patch and short shadow are stamped as before.
 */
export const CANOPY_BLOBS = 9;
export const CANOPY_REACH = 4.5;
export const CANOPY_MAX_CM = 60;
export const CANOPY_STRENGTH = 0.42;

/** Darkness of a food pile's contact patch and of its short cast shadow. */
export const PILE_SHADE: readonly [number, number] = [0.5, 0.55];

/**
 * How the marks on the ground (pheromone overlay, density heat, ants) are tinted inside a prop's
 * shadow. In the light theme the marks are darker than the ground, so a shadow that darkens only
 * the ground eats their contrast (home trail, no-entry and colony A fell under 3:1): there the
 * marks sink deeper than the ground, by the shade tint to the power `MARK_SHADE_POWER`. In the
 * dark theme the marks are lighter than the ground and stay as they are, so a shadow raises their
 * contrast. `out` receives the factor at full shade; the shaders mix towards it by the shade value.
 */
export const MARK_SHADE_POWER = 1.5;
export function markShadeTint(theme: CanvasTheme, shadeHex: number, out: number[]): number[] {
  for (let k = 0; k < 3; k++) {
    const v = ((shadeHex >> (16 - 8 * k)) & 255) / 255;
    out[k] = theme === 'light' ? Math.pow(v, MARK_SHADE_POWER) : 1;
  }
  return out;
}

/** Deterministic 0..1 from two small integers (the canopy's dapple; no state, no `Math.random`). */
function dapple(a: number, b: number): number {
  let h = Math.imul(a + 1, 0x9e3779b1) ^ Math.imul(b + 7, 0x85ebca6b);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

/**
 * Stamp the shade of one food pile (centre and footprint radius in cm, map space): a contact
 * patch and a short shadow away from the sun, by the pile's height. `dir` is `shadowDirection` of
 * the sun.
 */
export function stampPileShade(
  out: Uint8Array,
  tw: number,
  th: number,
  cellCm: number,
  dir: readonly [number, number, number],
  x: number,
  y: number,
  r: number,
  heightCm: number,
): void {
  const len = Math.min(SHADOW_MAX_CM, heightCm * dir[2]);
  stampCapsule(
    out,
    tw,
    th,
    cellCm,
    x,
    y,
    x + dir[0] * len,
    y + dir[1] * len,
    r * 0.85,
    PILE_SHADE[1],
  );
  stampCapsule(out, tw, th, cellCm, x, y, x, y, r * 1.08, PILE_SHADE[0]);
}

/**
 * Map direction away from the sun (x, y, unit) and the shadow length per cm of height (z), from
 * the scene direction towards the sun (scene y is the mirrored map y).
 */
export function shadowDirection(sunDir: Rgb): [number, number, number] {
  const flat = Math.hypot(sunDir[0], sunDir[1]);
  return [
    flat > 0 ? -sunDir[0] / flat : 0,
    flat > 0 ? sunDir[1] / flat : 0,
    flat / Math.max(sunDir[2], 0.2),
  ];
}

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
  const [sx, sy, reachPerCm] = shadowDirection(sunDir);
  for (let i = 0; i < objects.length; i++) {
    const o = objects[i] as TerrainObject;
    const mesh = propMeshFor(o, biome);
    if (mesh === null || !keepMesh(mesh, i, density)) continue;
    const [contact, cast] = SHADE_STRENGTH[mesh];
    const x = o.x / PU_PER_CM;
    const y = o.y / PU_PER_CM;
    const r = Math.max(o.radiusPu / PU_PER_CM, 0.05);
    const full = Math.max(o.heightHq * HQ_CM, 0.05);
    const h = propViewHeight(mesh, full);
    const put = (ax: number, ay: number, bx: number, by: number, rad: number, s: number): void =>
      stampCapsule(out, tw, th, cellCm, ax, ay, bx, by, rad, s);
    if (mesh !== 'log' && mesh !== 'root' && mesh !== 'wall') {
      const len = Math.min(SHADOW_MAX_CM, h * reachPerCm);
      const leafy = mesh === 'cards' || mesh === 'frond';
      put(x, y, x + sx * len, y + sy * len, leafy ? r * 0.7 : r * 0.92, cast);
      if (mesh !== 'cards') put(x, y, x, y, leafy ? r * 0.8 : r * 1.2, contact);
      if (o.kind === FeatureKind.TRUNK && full > TRUNK_CUT_CM) {
        // the crown of the cut tree: dappled shade round the stump, pushed away from the sun
        const reach = Math.min(CANOPY_MAX_CM, r * CANOPY_REACH);
        const cx = x + sx * reach * 0.35;
        const cy = y + sy * reach * 0.35;
        for (let k = 0; k < CANOPY_BLOBS; k++) {
          const a = k * 2.399963 + (o.variant & 255) * 0.0245;
          const d = reach * 0.72 * Math.sqrt((k + 0.5) / CANOPY_BLOBS);
          const br = Math.max(reach * (0.24 + 0.16 * dapple(k, o.variant)) - SHADE_SOFT_CM, 0.5);
          const s = CANOPY_STRENGTH * (0.55 + 0.45 * dapple(o.variant, k));
          put(
            cx + Math.cos(a) * d,
            cy + Math.sin(a) * d,
            cx + Math.cos(a) * d,
            cy + Math.sin(a) * d,
            br,
            s,
          );
        }
      }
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
