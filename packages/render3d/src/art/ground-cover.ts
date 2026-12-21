/**
 * Ground cover of the 3D view (style guide `environments-art.md` section 3c): small view-only
 * detail scattered over the feature plane so a lawn reads as turf and a forest floor as litter when
 * the camera is close. Two instanced meshes, so two draw calls: `sprig` (the tuft mesh, a few
 * blades) and `chip` (a flat leaf or pebble lying on the ground, under the ants). Which kinds carry
 * what is a rule table per biome. The scatter is a jittered grid hashed from the cell, so it is the
 * same on every load and needs no state; nothing here reads the simulation beyond the feature
 * plane the terrain already draws. Built on a world, biome or preset change, never per frame.
 */
import { FeatureKind } from '@formicarium/protocol';
import { propColor, terrainColor } from '@formicarium/render/terrain-colors';
import type { CanvasTheme } from '@formicarium/render/tokens';
import type { QualityPreset } from '../lod.ts';
import type { PropSoup } from './prop-geometry.ts';

export type CoverMesh = 'sprig' | 'chip';
export const COVER_MESHES: readonly CoverMesh[] = ['sprig', 'chip'];

/** Share of the scatter each preset draws (`low` draws none: phones). */
export const COVER_DENSITY: Readonly<Record<QualityPreset, number>> = {
  low: 0,
  medium: 0.5,
  high: 1,
};
/**
 * The cover is drawn only from this zoom (px per cm) up: further out a sprig is a few px, and
 * its vertices would cost a frame's time for specks (measured on software GL: section 7 of
 * docs/design/environments-art.md).
 */
export const COVER_MIN_ZOOM = 2.4;
export function coverShown(zoomPxPerCm: number): boolean {
  return zoomPxPerCm >= COVER_MIN_ZOOM;
}
/** One candidate per this many cm, jittered inside its square. */
export const COVER_STEP_CM = 8;
/** Hard cap of instances per mesh, whatever the world size. */
export const COVER_MAX = 4000;

interface CoverRule {
  mesh: CoverMesh;
  /** Chance that a candidate on this kind carries an instance, 0..1 (before the preset's share). */
  chance: number;
  /** Radius range, cm. */
  size: readonly [number, number];
  /** Height as a share of the radius (sprigs); chips are flat. */
  tall: number;
  /** The colour: a prop colour of this feature kind, or the ground colour of the kind shifted. */
  paint: 'tuft' | 'plant' | 'wood' | 'stone' | 'ground';
}
const rule = (
  mesh: CoverMesh,
  chance: number,
  lo: number,
  hi: number,
  paint: CoverRule['paint'],
  tall = 1.2,
): CoverRule => ({ mesh, chance, size: [lo, hi], tall, paint });

type Rules = Partial<Record<number, CoverRule>>;
const K = FeatureKind;
/** Garden, forest floor, steppe, urban (`BIOME_IDS` order). */
export const COVER_RULES: readonly Rules[] = [
  {
    [K.SHORT_GRASS]: rule('sprig', 0.2, 1.1, 2.2, 'tuft'),
    [K.TALL_GRASS]: rule('sprig', 0.6, 1.8, 3.4, 'tuft', 1.6),
    [K.PLANT]: rule('sprig', 0.5, 1.6, 3, 'plant', 0.9),
    [K.BARE]: rule('chip', 0.1, 0.6, 1.3, 'stone'),
    [K.GRAVEL]: rule('chip', 0.5, 0.6, 1.4, 'stone'),
  },
  {
    [K.LEAF_LITTER]: rule('chip', 0.42, 1.4, 3.2, 'wood'),
    [K.NEEDLE_LITTER]: rule('chip', 0.3, 0.8, 1.8, 'wood'),
    [K.MOSS]: rule('sprig', 0.4, 1, 2, 'plant', 0.7),
    [K.BARE]: rule('chip', 0.14, 1.2, 2.6, 'wood'),
    [K.SHORT_GRASS]: rule('sprig', 0.25, 1.2, 2.4, 'tuft'),
    [K.TALL_GRASS]: rule('sprig', 0.5, 1.8, 3.2, 'tuft', 1.5),
  },
  {
    [K.SHORT_GRASS]: rule('sprig', 0.12, 1.2, 2.4, 'tuft', 1.5),
    [K.DRY_CRUST]: rule('chip', 0.12, 0.6, 1.5, 'stone'),
    [K.BARE]: rule('chip', 0.1, 0.5, 1.3, 'stone'),
    [K.SAND]: rule('chip', 0.06, 0.4, 1, 'stone'),
    [K.GRAVEL]: rule('chip', 0.55, 0.6, 1.6, 'stone'),
  },
  {
    [K.CRACK]: rule('sprig', 0.55, 0.8, 1.6, 'tuft', 1.1),
    [K.BARE]: rule('sprig', 0.25, 1.2, 2.4, 'plant', 1),
    [K.GRAVEL]: rule('chip', 0.5, 0.6, 1.4, 'stone'),
    [K.SHORT_GRASS]: rule('sprig', 0.25, 1.1, 2.2, 'tuft'),
    [K.MOSS]: rule('sprig', 0.4, 0.8, 1.6, 'plant', 0.6),
  },
];

/** Integer hash of a candidate and a salt, in [0, 1). */
export function coverHash(cx: number, cy: number, salt: number): number {
  let h = Math.imul(cx + 0x9e37, 0x27d4eb2d) ^ Math.imul(cy + salt * 0x1f35, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
}

export interface CoverSet {
  /** Instances per mesh (`COVER_MESHES` order). */
  counts: number[];
  /** Column-major instance matrices, 16 floats each. */
  matrices: Float32Array[];
  /** Feature kind and a variant byte per instance (the tint is rebuilt from them on a theme change). */
  kinds: Uint8Array[];
  variants: Uint8Array[];
}

export function createCoverSet(): CoverSet {
  return {
    counts: COVER_MESHES.map(() => 0),
    matrices: COVER_MESHES.map(() => new Float32Array(COVER_MAX * 16)),
    kinds: COVER_MESHES.map(() => new Uint8Array(COVER_MAX)),
    variants: COVER_MESHES.map(() => new Uint8Array(COVER_MAX)),
  };
}

/**
 * Scatter the cover of `biome` over the feature plane (`tw` x `th` cells of `cellCm`). `zAt` is
 * the scene z of a cell. Scene space mirrors y. Returns the counts written into `set`.
 */
export function buildCover(
  feature: Uint8Array,
  tw: number,
  th: number,
  cellCm: number,
  zAt: (tx: number, ty: number) => number,
  biome: number,
  density: number,
  set: CoverSet,
): number[] {
  set.counts.fill(0);
  const rules = COVER_RULES[biome] ?? (COVER_RULES[0] as Rules);
  if (density <= 0) return set.counts;
  const nx = Math.floor((tw * cellCm) / COVER_STEP_CM);
  const ny = Math.floor((th * cellCm) / COVER_STEP_CM);
  for (let cy = 0; cy < ny; cy++)
    for (let cx = 0; cx < nx; cx++) {
      const x = (cx + coverHash(cx, cy, 1)) * COVER_STEP_CM;
      const y = (cy + coverHash(cx, cy, 2)) * COVER_STEP_CM;
      const tx = Math.min(tw - 1, Math.floor(x / cellCm));
      const ty = Math.min(th - 1, Math.floor(y / cellCm));
      const kind = feature[ty * tw + tx] as number;
      const r = rules[kind];
      if (r === undefined || coverHash(cx, cy, 3) >= r.chance * density) continue;
      const k = COVER_MESHES.indexOf(r.mesh);
      const n = set.counts[k] as number;
      if (n >= COVER_MAX) continue;
      const s = r.size[0] + (r.size[1] - r.size[0]) * coverHash(cx, cy, 4);
      const a = coverHash(cx, cy, 5) * Math.PI * 2;
      const c = Math.cos(a) * s;
      const sn = Math.sin(a) * s;
      // a chip is longer than wide (a leaf); a sprig is round and `tall` times its radius high
      const wide = r.mesh === 'chip' ? 0.5 + 0.4 * coverHash(cx, cy, 6) : 1;
      const up = r.mesh === 'chip' ? 1 : s * r.tall;
      const m = set.matrices[k] as Float32Array;
      const o = n * 16;
      m[o] = c;
      m[o + 1] = sn;
      m[o + 2] = 0;
      m[o + 3] = 0;
      m[o + 4] = -sn * wide;
      m[o + 5] = c * wide;
      m[o + 6] = 0;
      m[o + 7] = 0;
      m[o + 8] = 0;
      m[o + 9] = 0;
      m[o + 10] = up;
      m[o + 11] = 0;
      m[o + 12] = x;
      m[o + 13] = -y;
      m[o + 14] = zAt(tx, ty) + (r.mesh === 'chip' ? CHIP_LIFT_CM : 0);
      m[o + 15] = 1;
      (set.kinds[k] as Uint8Array)[n] = kind;
      (set.variants[k] as Uint8Array)[n] = (coverHash(cx, cy, 7) * 256) | 0;
      set.counts[k] = n + 1;
    }
  return set.counts;
}

/** Chips lie this far above the ground: under the ants (which walk at 0.08 cm), over the terrain. */
export const CHIP_LIFT_CM = 0.04;

const toLinear = (c: number): number => {
  const v = Math.min(255, c) / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
};

/**
 * How far a cover colour moves towards its ground: sprigs are part of the turf, and leaves and
 * pebbles must not pepper the far view with dark dots.
 */
export const COVER_GROUND = { sprig: 0.35, wood: 0.5, stone: 0.3 } as const;
function blend(a: number, b: number, t: number): number {
  const ch = (sh: number): number =>
    Math.round(((a >> sh) & 255) * (1 - t) + ((b >> sh) & 255) * t);
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

/**
 * Albedo of an instance: sprigs take the tuft or plant colour of the biome, chips the wood or
 * stone colour, each moved towards the colour of its ground (`COVER_GROUND`). Varied +-12 % per
 * instance.
 */
export function coverColor(theme: CanvasTheme, biome: number, kind: number): number {
  const r = (COVER_RULES[biome] ?? (COVER_RULES[0] as Rules))[kind];
  const ground = terrainColor(theme, kind, biome);
  const prop = (k: number): number => propColor(theme, biome, k);
  switch (r?.paint) {
    case 'tuft':
      return blend(prop(FeatureKind.TALL_GRASS), ground, COVER_GROUND.sprig);
    case 'plant':
      return blend(prop(FeatureKind.PLANT), ground, COVER_GROUND.sprig);
    case 'wood':
      return blend(prop(FeatureKind.LOG), ground, COVER_GROUND.wood);
    case 'stone':
      return blend(prop(FeatureKind.STONE), ground, COVER_GROUND.stone);
    default:
      return ground;
  }
}

/** Fill `out[k]` (3 floats per instance, linear RGB) for the instances of `set`. */
export function fillCoverTints(
  set: CoverSet,
  theme: CanvasTheme,
  biome: number,
  out: readonly Float32Array[],
): void {
  for (let k = 0; k < COVER_MESHES.length; k++) {
    const n = set.counts[k] as number;
    const kinds = set.kinds[k] as Uint8Array;
    const variants = set.variants[k] as Uint8Array;
    const arr = out[k] as Float32Array;
    let lastKind = -1;
    let c = 0;
    for (let i = 0; i < n; i++) {
      const kind = kinds[i] as number;
      if (kind !== lastKind) {
        c = coverColor(theme, biome, kind);
        lastKind = kind;
      }
      const f = 1 + 0.12 * (((variants[i] as number) / 255) * 2 - 1);
      arr[i * 3] = toLinear(((c >> 16) & 255) * f);
      arr[i * 3 + 1] = toLinear(((c >> 8) & 255) * f);
      arr[i * 3 + 2] = toLinear((c & 255) * f);
    }
  }
}

/**
 * A chip: a flat pointed oval (leaf, bark flake, pebble) as two triangles on the long axis, a
 * lighter and a darker half. Unit half-length 1, half-width 0.75.
 */
export function chipSoup(): PropSoup {
  const s: PropSoup = { p: [], n: [], c: [] };
  for (const side of [1, -1]) {
    const shade = side > 0 ? 1.08 : 0.84;
    // counter-clockwise seen from above on both halves
    if (side > 0) s.p.push(1, 0, 0, -0.1, 0.75, 0, -1, 0, 0);
    else s.p.push(-1, 0, 0, -0.1, -0.75, 0, 1, 0, 0);
    s.n.push(0, 0, 1, 0, 0, 1, 0, 0, 1);
    s.c.push(shade, shade, shade, shade, shade, shade, shade, shade, shade);
  }
  return s;
}

/**
 * A sprig: three blades fanned 120 degrees apart and leaning out, each one triangle, dark at the
 * base and light at the tip, normals leaning up (the tuft's look at under half its vertices).
 */
export function sprigSoup(): PropSoup {
  const s: PropSoup = { p: [], n: [], c: [] };
  const lean = [0.62, 0.4, 0.7];
  const tall = [1, 0.72, 0.86];
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.4;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const w = 0.13;
    const l = lean[i] as number;
    s.p.push(-sa * w, ca * w, 0, sa * w, -ca * w, 0, ca * l, sa * l, tall[i] as number);
    const nx = ca * 0.35;
    const ny = sa * 0.35;
    const nz = Math.sqrt(1 - nx * nx - ny * ny);
    s.n.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    s.c.push(0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 1.22, 1.22, 1.22);
  }
  return s;
}
