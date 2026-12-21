/**
 * Soil chunk colours (ADR-006 section 11.5): one texel per cell (1 cm), built from the `soil`
 * and `mark` planes of a streamed chunk. Pure: no Pixi, no DOM.
 *
 * Colour-blind safety: the nine materials differ in lightness first and hue second, and every
 * material also carries its own texture pattern (stripes, dots, blocks), so no pair relies on
 * hue alone. Marks are patterns too: DIG_MARK is a diagonal hatch, FILL_MARK a checker, WET a
 * blue tint with ripple lines. Zone tags tint dug air with the Okabe-Ito zone colours.
 */
import {
  GRAINS_PER_CELL,
  MarkBit,
  Material,
  SOIL_CHUNK_AREA,
  SOIL_CHUNK_CELLS,
  SOIL_HEADROOM_CELLS,
  markBits,
  markTag,
  soilGrains,
  soilMaterial,
} from '@formicarium/protocol';
import { COLORS } from './tokens.ts';
import { ZONE_COLORS } from './nest-geometry.ts';

/**
 * Base colour of each material (0xRRGGBB). Index = `Material` id.
 *
 * The solids are the soil family of the 3D block's cut side (render3d `art/block-colors.ts`,
 * environments-art.md section 4a): dark topsoil over a paler, muted subsoil, sand as the palest
 * earth. Until 2026-12-21 clay was a saturated orange-brown and sand a pale yellow, and a section
 * of clay with sand grains read as bright speckle in both themes. The lightness ranks did not
 * move (bedrock, topsoil, root, clay, loose, stone, sand), so the colour-blind rule below holds.
 */
export const SOIL_COLORS: readonly number[] = [
  COLORS.nestChamber, // AIR (dug)
  0x402c1a, // TOPSOIL: dark loam
  0x7a5b3b, // CLAY (subsoil): muted mid brown
  0xc4ad7c, // SAND: pale earth
  0x8e8068, // LOOSE: grey-tan (mound, backfill)
  0x1d5e46, // ROOT: dark bluish green
  0x9da0a6, // STONE: neutral grey
  0x6e4228, // WOOD
  0x120e0a, // BEDROCK: near black
];

/** Dug air above the ground line (the headroom rows): sky behind the mound. */
export const SOIL_SKY = 0x26323b;
/** Pattern stripes of a DIG_MARK without a tag. */
export const DIG_MARK_COLOR = 0xf0e442;
export const FILL_MARK_COLOR = 0xffffff;
export const WET_COLOR = 0x3b82c4;
/** Share of a tag colour over a dug air cell (as the legacy zone rectangles). */
export const TAG_TINT_ALPHA = 0.3;

/** i18n key suffix of each material (`nest.material.<name>`). */
export const MATERIAL_NAMES: readonly string[] = [
  'air',
  'topsoil',
  'clay',
  'sand',
  'loose',
  'root',
  'stone',
  'wood',
  'bedrock',
];

const chan = (c: number, sh: number): number => (c >> sh) & 255;
const mix = (a: number, b: number, t: number): number => {
  const m = (sh: number): number => Math.round(chan(a, sh) * (1 - t) + chan(b, sh) * t) & 255;
  return (m(16) << 16) | (m(8) << 8) | m(0);
};

/** Cheap deterministic hash of a cell position, 0..255 (texture speckle). */
export function cellNoise(x: number, y: number): number {
  let h = Math.imul(x | 0, 0x1b873593) ^ Math.imul(y | 0, 0x85ebca6b);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return h & 255;
}

/** Darker or lighter variant of a solid material's colour at a cell, so each has a texture. */
function materialTexel(material: number, x: number, y: number): number {
  const base = SOIL_COLORS[material] ?? SOIL_COLORS[Material.BEDROCK]!;
  const n = cellNoise(x, y);
  const dark = 0x000000;
  const light = 0xffffff;
  switch (material) {
    case Material.TOPSOIL:
      return n < 40 ? mix(base, dark, 0.22) : base;
    case Material.CLAY:
      return y % 3 === 0 ? mix(base, dark, 0.2) : n < 30 ? mix(base, dark, 0.1) : base;
    case Material.SAND:
      return n < 70 ? mix(base, 0xa89060, 0.5) : (x + y) % 5 === 0 ? mix(base, light, 0.2) : base;
    case Material.LOOSE:
      return (x + y) % 2 === 0 ? mix(base, dark, 0.18) : mix(base, light, 0.08);
    case Material.ROOT:
      return (x + y) % 4 < 2 ? base : mix(base, light, 0.28);
    case Material.STONE:
      return n < 90
        ? mix(base, dark, 0.28)
        : (x >> 1) % 3 === 0 && y % 4 === 0
          ? mix(base, light, 0.25)
          : base;
    case Material.WOOD:
      return x % 3 === 0 ? mix(base, dark, 0.3) : base;
    case Material.BEDROCK:
      return (x + y) % 4 === 0 ? mix(base, light, 0.1) : base;
    default:
      return base;
  }
}

export interface SoilTexelOptions {
  /** Colour of a tag (zone kind), 0 when none. Default: the zone tint table. */
  tagColor?: (tag: number) => number | undefined;
  /** Section size in cells: texels outside it (the 64-cell padding) are transparent. */
  sectionW?: number;
  sectionD?: number;
}

/**
 * The colour of the cell with planes `(soil, mark)` at section cell `(x, y)` (`y` negative above
 * the ground line). Returns 0xRRGGBB.
 */
export function soilTexelColor(
  soil: number,
  mark: number,
  x: number,
  y: number,
  opts: SoilTexelOptions = {},
): number {
  const material = soilMaterial(soil);
  const grains = soilGrains(soil);
  const bits = markBits(mark);
  const tag = markTag(mark);
  const tagOf = opts.tagColor ?? ((k: number): number | undefined => ZONE_COLORS[k]);
  const air = grains === 0 || material === Material.AIR;
  let c: number;
  if (air) {
    c = y < 0 ? SOIL_SKY : SOIL_COLORS[Material.AIR]!;
    if (tag !== 0 && y >= 0) {
      const tc = tagOf(tag);
      if (tc !== undefined) c = mix(c, tc, TAG_TINT_ALPHA);
    }
    if ((bits & MarkBit.FILL_MARK) !== 0 && (x + y) % 2 === 0) c = mix(c, FILL_MARK_COLOR, 0.6);
  } else {
    c = materialTexel(material, x, y);
    if (grains < GRAINS_PER_CELL) {
      // a partly dug cell fades toward the dug colour: fewer grains, darker
      c = mix(
        c,
        SOIL_COLORS[Material.AIR]!,
        ((GRAINS_PER_CELL - grains) / (GRAINS_PER_CELL + 1)) * 0.85,
      );
    }
    if ((bits & MarkBit.DIG_MARK) !== 0) {
      const stripe = (tag !== 0 ? tagOf(tag) : undefined) ?? DIG_MARK_COLOR;
      c = (x + y) % 4 < 2 ? mix(c, stripe, 0.7) : mix(c, 0x000000, 0.25);
    }
  }
  if ((bits & MarkBit.WET) !== 0) {
    c = mix(c, WET_COLOR, air ? (y % 2 === 0 ? 0.55 : 0.35) : 0.25);
  }
  return c;
}

/**
 * Write one chunk's planes as premultiplied RGBA (alpha 255) into `out` (4096 * 4 bytes). `cy` is
 * the chunk row counted from the top of the headroom, `cx` the chunk column.
 */
export function buildChunkRgba(
  soil: Uint8Array,
  mark: Uint8Array,
  cx: number,
  cy: number,
  out: Uint8Array,
  opts: SoilTexelOptions = {},
): void {
  if (soil.length !== SOIL_CHUNK_AREA || mark.length !== SOIL_CHUNK_AREA)
    throw new Error('soil chunk planes must be 4096 bytes');
  if (out.length < SOIL_CHUNK_AREA * 4) throw new Error('chunk texture buffer is too small');
  const x0 = cx * SOIL_CHUNK_CELLS;
  const y0 = cy * SOIL_CHUNK_CELLS - SOIL_HEADROOM_CELLS;
  for (let ly = 0; ly < SOIL_CHUNK_CELLS; ly++) {
    for (let lx = 0; lx < SOIL_CHUNK_CELLS; lx++) {
      const i = ly * SOIL_CHUNK_CELLS + lx;
      const cellX = x0 + lx;
      const cellY = y0 + ly;
      if (
        (opts.sectionW !== undefined && cellX >= opts.sectionW) ||
        (opts.sectionD !== undefined && cellY >= opts.sectionD)
      ) {
        out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = out[i * 4 + 3] = 0;
        continue;
      }
      const c = soilTexelColor(soil[i] as number, mark[i] as number, x0 + lx, y0 + ly, opts);
      out[i * 4] = (c >> 16) & 255;
      out[i * 4 + 1] = (c >> 8) & 255;
      out[i * 4 + 2] = c & 255;
      out[i * 4 + 3] = 255;
    }
  }
}
