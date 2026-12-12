/**
 * Terrain colours, the single colour source of the 2D and the 3D view (ADR-012 section 4.2, lanes
 * R2D-TER and ART; style guide `docs/design/environments-art.md`). One palette per biome and theme
 * for all 19 feature kinds, the water colours, the hillshade and the 2D chunk bake: one RGBA texel
 * per terrain cell (2 cm), built from the `heightHq` and `feature` planes of a streamed chunk,
 * shaded by a hillshade and tinted by the water depth of its environment cell. Pure: no Pixi, no
 * DOM, and no allocation per texel or per chunk.
 *
 * Art rules (environments.md section 1.6, ux-direction section 8.2): every kind an ant can stand on
 * stays inside a narrow lightness band per theme (dark: relative luminance at most 0.032; light: at
 * least 0.642), so every map meaning of palette P2 keeps at least 3:1 on every ground of every
 * biome, and ants at least 4.5:1. Biomes differ by hue, chroma and texture, not by brightness.
 * CRACK (a one-cell joint line) is darker than the band; the blocking kinds (WALL, WATER, TRUNK)
 * are free. `terrain-colors.test.ts` asserts all of it.
 */
import {
  BIOME_IDS,
  FEATURE_KIND_COUNT,
  FeatureKind,
  TERRAIN_CHUNK_AREA,
  TERRAIN_CHUNK_CELLS,
} from '@formicarium/protocol';
import type { CanvasTheme } from './tokens.ts';

/** Height unit: 1/4 mm. One terrain cell is 2 cm = 80 hq. */
export const CELL_HQ = 80;
/** Slope exaggeration: real relief is a few mm per cell, far too flat to read as light. */
export const HILLSHADE_GAIN = 3;
/** Light from the upper left (screen y grows down) and above. */
const LIGHT = { x: -0.55, y: -0.55, z: 0.63 } as const;
/** Hillshade bounds: tight enough that ants keep 3:1 on the steepest slope (tested). */
export const SHADE_MIN = 0.78;
export const SHADE_MAX = 1.18;
/** Strength of the hillshade term (the first pass had 1.1 within 0.55..1.45: relief read as stains). */
const SHADE_K = 0.75;
/** Per-cell brightness variation of the 2D bake (a cheap hash of the cell), +-this share. */
export const CELL_VARIANT = 0.035;
/** Water tint: opacity from the shallowest to a deep (`WATER_DEEP_HQ`) cell. */
export const WATER_ALPHA_MIN = 0.4;
export const WATER_ALPHA_MAX = 0.8;
export const WATER_DEEP_HQ = 80;

const UNKNOWN = 0xff00ff;

/** Biome index of the garden, the fallback for an unknown index. */
export const GARDEN_BIOME = 0;

type Pair = readonly [dark: number, light: number];

// Generated in OKLCH from a lightness rank inside the band, a hue and a chroma per kind and biome
// (environments-art.md section 2 has the recipe); edit the tables and the tests together.
/** garden: [dark, light] per kind. */
const GARDEN_PAL: readonly Pair[] = [
  [0x271703, 0xf7debb], // BARE
  [0x1d2104, 0xe0edb6], // SHORT_GRASS
  [0x181900, 0xdfe4ad], // TALL_GRASS
  [0x281301, 0xffd9ad], // LEAF_LITTER
  [0x231000, 0xfcd6a9], // NEEDLE_LITTER
  [0x1f1e01, 0xe8e8b0], // MOSS
  [0x2d2923, 0xf5efe3], // STONE
  [0x2a2319, 0xf3e9d7], // GRAVEL
  [0x3b2b09, 0xfff0bc], // SAND
  [0x1e0d00, 0xf0d5b3], // LOG
  [0x1b0c01, 0xedd3b7], // ROOT
  [0x0f1000, 0xd7dca5], // PLANT
  [0x302b25, 0xf7f0e5], // PAVING
  [0x0b0401, 0xab9b8e], // CRACK
  [0x9c917e, 0x908472], // WALL
  [0x2f261d, 0xf8ecda], // FLOOR
  [0x1e1a14, 0xa39e94], // WATER
  [0x30240c, 0xfceac4], // DRY_CRUST
  [0x4a392e, 0x675040], // TRUNK
];
/** forest_floor: [dark, light] per kind. */
const FOREST: readonly Pair[] = [
  [0x201203, 0xf0d9bb], // BARE
  [0x1f2102, 0xe6eab7], // SHORT_GRASS
  [0x1b1a00, 0xe4e5ad], // TALL_GRASS
  [0x2a1501, 0xffdbae], // LEAF_LITTER
  [0x251200, 0xfed7ab], // NEEDLE_LITTER
  [0x222203, 0xe9ecb4], // MOSS
  [0x2a281f, 0xf1eedf], // STONE
  [0x2a2319, 0xf3e9d7], // GRAVEL
  [0x3b2b09, 0xfff0bc], // SAND
  [0x190b00, 0xead2b5], // LOG
  [0x160901, 0xe6d1b9], // ROOT
  [0x111200, 0xd8dda7], // PLANT
  [0x302b25, 0xf7f0e5], // PAVING
  [0x0b0401, 0xab9b8e], // CRACK
  [0x8d8579, 0x877f73], // WALL
  [0x2f261d, 0xf8ecda], // FLOOR
  [0x1b1812, 0x9d978e], // WATER
  [0x30240c, 0xfceac4], // DRY_CRUST
  [0x51453c, 0x5a493d], // TRUNK
];
/** steppe: [dark, light] per kind. */
const STEPPE: readonly Pair[] = [
  [0x2b1b01, 0xfae2b8], // BARE
  [0x262101, 0xf1e9b5], // SHORT_GRASS
  [0x251c00, 0xf5e3ad], // TALL_GRASS
  [0x281301, 0xffd9ad], // LEAF_LITTER
  [0x231000, 0xfcd6a9], // NEEDLE_LITTER
  [0x1f1e01, 0xe8e8b0], // MOSS
  [0x322b21, 0xfaf0df], // STONE
  [0x1e180f, 0xe9dfcf], // GRAVEL
  [0x3a2e0a, 0xfff3bd], // SAND
  [0x1e0d00, 0xf0d5b3], // LOG
  [0x1b0c01, 0xedd3b7], // ROOT
  [0x191600, 0xe2e0b2], // PLANT
  [0x302b25, 0xf7f0e5], // PAVING
  [0x0b0401, 0xab9b8e], // CRACK
  [0xa89d8a, 0x9b917e], // WALL
  [0x2f261d, 0xf8ecda], // FLOOR
  [0x231f17, 0xaaa49a], // WATER
  [0x33260e, 0xfeecc5], // DRY_CRUST
  [0x544438, 0x6f5947], // TRUNK
];
/** urban: [dark, light] per kind. */
const URBAN: readonly Pair[] = [
  [0x221404, 0xf1dbbc], // BARE
  [0x1d2104, 0xe0edb6], // SHORT_GRASS
  [0x181900, 0xdfe4ad], // TALL_GRASS
  [0x281301, 0xffd9ad], // LEAF_LITTER
  [0x231000, 0xfcd6a9], // NEEDLE_LITTER
  [0x1f1e01, 0xe8e8b0], // MOSS
  [0x2e2923, 0xf5eee4], // STONE
  [0x27211a, 0xf0e7da], // GRAVEL
  [0x3b2b09, 0xfff0bc], // SAND
  [0x1e0d00, 0xf0d5b3], // LOG
  [0x1b0c01, 0xedd3b7], // ROOT
  [0x101200, 0xd6deab], // PLANT
  [0x312b21, 0xf9f0df], // PAVING
  [0x0b0401, 0xab9b8d], // CRACK
  [0xae9b7f, 0xbda788], // WALL
  [0x2b251e, 0xf4eadd], // FLOOR
  [0x1d1a15, 0xa29e96], // WATER
  [0x30240c, 0xfceac4], // DRY_CRUST
  [0x4d3f35, 0x625145], // TRUNK
];

const BY_BIOME: readonly (readonly Pair[])[] = [GARDEN_PAL, FOREST, STEPPE, URBAN];

function themeColumn(theme: 0 | 1): readonly (readonly number[])[] {
  return BY_BIOME.map((pairs) => pairs.map((p) => p[theme]));
}

/** `TERRAIN_PALETTES[theme][biomeIndex][kind]`, 0xRRGGBB; biome indices follow `BIOME_IDS`. */
export const TERRAIN_PALETTES: Readonly<Record<CanvasTheme, readonly (readonly number[])[]>> = {
  dark: themeColumn(0),
  light: themeColumn(1),
};

/** The garden palette per theme (the default when a run has no biome). */
export const TERRAIN_COLORS: Readonly<Record<CanvasTheme, readonly number[]>> = {
  dark: TERRAIN_PALETTES.dark[GARDEN_BIOME] as readonly number[],
  light: TERRAIN_PALETTES.light[GARDEN_BIOME] as readonly number[],
};

/** Palette of a biome (index into `BIOME_IDS`); an unknown index gets the garden. */
export function terrainPalette(theme: CanvasTheme, biome: number): readonly number[] {
  const t = TERRAIN_PALETTES[theme] ?? TERRAIN_PALETTES.dark;
  return (biome >= 0 && biome < BIOME_IDS.length ? t[biome] : t[GARDEN_BIOME]) as readonly number[];
}

/** Base colour of a feature kind; an unknown id gets a loud magenta so it is noticed. */
export function terrainColor(theme: CanvasTheme, kind: number, biome = GARDEN_BIOME): number {
  if (kind < 0 || kind >= FEATURE_KIND_COUNT) return UNKNOWN;
  return terrainPalette(theme, biome)[kind] ?? UNKNOWN;
}

/**
 * Water per biome and theme: slate or peaty grey-brown, never sky blue (sugar). `shallow` and
 * `deep` are the tint at the shoreline and at `WATER_DEEP_HQ`; `shore` is the 3D wet-edge line
 * (lighter on dark ground, darker on paper).
 */
export interface WaterColors {
  shallow: number;
  deep: number;
  shore: number;
}
const water = (shallow: number, deep: number, shore: number): WaterColors => ({
  shallow,
  deep,
  shore,
});
export const WATER_COLORS: Readonly<Record<CanvasTheme, readonly WaterColors[]>> = {
  dark: [
    water(0x434f55, 0x1d282e, 0x6a777d), // garden: slate pond
    water(0x544c41, 0x2c251c, 0x7c7368), // forest floor: peaty
    water(0x534c3e, 0x2c2619, 0x7b7465), // steppe: muddy buff
    water(0x454f53, 0x1f282c, 0x6c767b), // urban: grey puddle
  ],
  light: [
    water(0xa0adb4, 0x707d83, 0x5f6b71),
    water(0xb2a99d, 0x81796e, 0x70685c),
    water(0xb2aa9a, 0x817a6b, 0x6f685a),
    water(0xa2adb1, 0x727c81, 0x616b6f),
  ],
};

export function waterColors(theme: CanvasTheme, biome: number): WaterColors {
  const t = WATER_COLORS[theme] ?? WATER_COLORS.dark;
  return (biome >= 0 && biome < t.length ? t[biome] : t[GARDEN_BIOME]) as WaterColors;
}

/**
 * Albedo of the 3D props per biome and theme, where it differs from the ground kind under them: a
 * prop is an object standing on its cells, so it is lighter than the band in the dark theme and
 * darker in the light one, and its 3D shading does the rest. Stones grey-brown, wood warm brown,
 * foliage olive to straw (never bluish green). TRUNK and WALL use their kind colour.
 */
export interface PropColors {
  stone: number;
  log: number;
  root: number;
  /** TALL_GRASS tufts (steppe: straw tussocks). */
  tuft: number;
  /** PLANT clumps. */
  plant: number;
}
const props = (
  stone: number,
  log: number,
  root: number,
  tuft: number,
  plant: number,
): PropColors => ({
  stone,
  log,
  root,
  tuft,
  plant,
});
export const PROP_COLORS: Readonly<Record<CanvasTheme, readonly PropColors[]>> = {
  dark: [
    props(0x5c5751, 0x4d3828, 0x443025, 0x4f5820, 0x3f4e1d),
    props(0x54534a, 0x463326, 0x3e2c22, 0x4e5124, 0x3e471d),
    props(0x696259, 0x554434, 0x493a2d, 0x786833, 0x555530),
    props(0x615d58, 0x503e2f, 0x443429, 0x4f5824, 0x414e20),
  ],
  light: [
    props(0xafaaa3, 0x876f5e, 0x7a6457, 0x8e9960, 0x778855),
    props(0xa09f95, 0x796456, 0x6d594e, 0x8a8d5f, 0x727d51),
    props(0xbab3a9, 0x8f7c6b, 0x7f6e60, 0xb9a771, 0x8f8f68),
    props(0xb2ada7, 0x8a7666, 0x7a685c, 0x8b9661, 0x798758),
  ],
};

/** Albedo of the prop drawn for an object of feature `kind`. */
export function propColor(theme: CanvasTheme, biome: number, kind: number): number {
  const t = PROP_COLORS[theme] ?? PROP_COLORS.dark;
  const p = (biome >= 0 && biome < t.length ? t[biome] : t[GARDEN_BIOME]) as PropColors;
  switch (kind) {
    case FeatureKind.STONE:
      return p.stone;
    case FeatureKind.LOG:
      return p.log;
    case FeatureKind.ROOT:
      return p.root;
    case FeatureKind.TALL_GRASS:
      return p.tuft;
    case FeatureKind.PLANT:
      return p.plant;
    default:
      return terrainColor(theme, kind, biome);
  }
}

const LIGHT_LEN = Math.sqrt(LIGHT.x * LIGHT.x + LIGHT.y * LIGHT.y + LIGHT.z * LIGHT.z);
const LX = LIGHT.x / LIGHT_LEN;
const LY = LIGHT.y / LIGHT_LEN;
const LZ = LIGHT.z / LIGHT_LEN;

/**
 * Brightness factor of a cell from its height gradient (`dzdx`, `dzdy`: rise over run, already
 * in world ratio). 1 on flat ground, above 1 on slopes facing the light.
 */
export function hillshade(dzdx: number, dzdy: number): number {
  const nx = -dzdx * HILLSHADE_GAIN;
  const ny = -dzdy * HILLSHADE_GAIN;
  const len = Math.sqrt(nx * nx + ny * ny + 1);
  const lambert = (nx * LX + ny * LY + LZ) / len;
  const f = 1 + SHADE_K * (lambert - LZ);
  return f < SHADE_MIN ? SHADE_MIN : f > SHADE_MAX ? SHADE_MAX : f;
}

/** Brightness factor of terrain cell (`x`, `y`) in 1 +- `CELL_VARIANT`: an integer hash, no state. */
export function cellVariant(x: number, y: number): number {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h ^= h >>> 12;
  return 1 + CELL_VARIANT * (((h & 1023) / 1023) * 2 - 1);
}

/** Opacity of the water tint for a depth in hq (0 = dry: no tint). */
export function waterAlpha(depthHq: number): number {
  if (depthHq <= 0) return 0;
  const t = depthHq >= WATER_DEEP_HQ ? 1 : depthHq / WATER_DEEP_HQ;
  return WATER_ALPHA_MIN + (WATER_ALPHA_MAX - WATER_ALPHA_MIN) * t;
}

export interface TerrainPlanes {
  tw: number;
  th: number;
  heightHq: Uint16Array;
  feature: Uint8Array;
  /** Environment grid (16 cm cells): water above the cell's mean ground, and that mean (`groundHq`). */
  ew: number;
  eh: number;
  waterHq: Uint16Array | null;
  groundHq: Uint16Array | null;
  /** Biome index (`BIOME_IDS`) whose palette paints the planes; the garden when absent. */
  biome?: number;
}

const clamp8 = (v: number): number => (v < 0 ? 0 : v > 255 ? 255 : (v + 0.5) | 0);

/**
 * Fill `out` (64 x 64 x 4 bytes, premultiplied RGBA) for chunk (`cx`, `cy`). Texels beyond the
 * world edge are transparent. Neighbour heights are read across chunk borders, clamped at the
 * world edge.
 */
export function buildTerrainChunkRgba(
  p: TerrainPlanes,
  cx: number,
  cy: number,
  theme: CanvasTheme,
  out: Uint8Array,
): void {
  if (out.length !== TERRAIN_CHUNK_AREA * 4) throw new Error('terrain chunk buffer size');
  const biome = p.biome ?? GARDEN_BIOME;
  const colors = terrainPalette(theme, biome);
  const wc = waterColors(theme, biome);
  const sr = (wc.shallow >> 16) & 255;
  const sg = (wc.shallow >> 8) & 255;
  const sb = wc.shallow & 255;
  const dr = ((wc.deep >> 16) & 255) - sr;
  const dg = ((wc.deep >> 8) & 255) - sg;
  const db = (wc.deep & 255) - sb;
  const { tw, th, heightHq: h, feature: f, waterHq: water, groundHq: ground } = p;
  const x0 = cx * TERRAIN_CHUNK_CELLS;
  const y0 = cy * TERRAIN_CHUNK_CELLS;
  const inv = 1 / (2 * CELL_HQ);
  let o = 0;
  for (let ly = 0; ly < TERRAIN_CHUNK_CELLS; ly++) {
    const y = y0 + ly;
    for (let lx = 0; lx < TERRAIN_CHUNK_CELLS; lx++, o += 4) {
      const x = x0 + lx;
      if (x >= tw || y >= th) {
        out[o] = out[o + 1] = out[o + 2] = out[o + 3] = 0;
        continue;
      }
      const i = y * tw + x;
      const xl = x > 0 ? i - 1 : i;
      const xr = x < tw - 1 ? i + 1 : i;
      const yu = y > 0 ? i - tw : i;
      const yd = y < th - 1 ? i + tw : i;
      const dzdx = ((h[xr] as number) - (h[xl] as number)) * (xr - xl === 2 ? inv : inv * 2);
      const dzdy = ((h[yd] as number) - (h[yu] as number)) * (yd - yu === 2 * tw ? inv : inv * 2);
      const s = hillshade(dzdx, dzdy) * cellVariant(x, y);
      const c = colors[f[i] as number] ?? UNKNOWN;
      let r = ((c >> 16) & 255) * s;
      let g = ((c >> 8) & 255) * s;
      let b = (c & 255) * s;
      if (water !== null && ground !== null) {
        // the water surface of the environment cell is flat: ground mean + water; a texel is wet
        // where the terrain lies below it, so a pond keeps its shape inside a 16 cm cell
        const e = (y >> 3) * p.ew + (x >> 3);
        const w = water[e] as number;
        const depth = w === 0 ? 0 : (ground[e] as number) + w - (h[i] as number);
        const a = waterAlpha(depth);
        if (a > 0) {
          const t = depth >= WATER_DEEP_HQ ? 1 : depth / WATER_DEEP_HQ;
          r += (sr + dr * t - r) * a;
          g += (sg + dg * t - g) * a;
          b += (sb + db * t - b) * a;
        }
      }
      out[o] = clamp8(r);
      out[o + 1] = clamp8(g);
      out[o + 2] = clamp8(b);
      out[o + 3] = 255;
    }
  }
}
