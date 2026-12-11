/**
 * Terrain colours for the 2D view (ADR-012 section 4.2, lane R2D-TER): one RGBA texel per terrain
 * cell (2 cm), built from the `heightHq` and `feature` planes of a streamed chunk, shaded by a
 * hillshade and tinted by the water depth of its environment cell. Pure: no Pixi, no DOM, and no
 * allocation per texel or per chunk.
 *
 * Kinds are told apart by lightness first and hue second (as the soil materials). The base
 * colours below are the first pass; the ART lane refines them per biome.
 */
import { FEATURE_KIND_COUNT, TERRAIN_CHUNK_AREA, TERRAIN_CHUNK_CELLS } from '@formicarium/protocol';
import type { CanvasTheme } from './tokens.ts';

/** Height unit: 1/4 mm. One terrain cell is 2 cm = 80 hq. */
export const CELL_HQ = 80;
/** Slope exaggeration: real relief is a few mm per cell, far too flat to read as light. */
export const HILLSHADE_GAIN = 3;
/** Light from the upper left (screen y grows down) and above. */
const LIGHT = { x: -0.55, y: -0.55, z: 0.63 } as const;
const SHADE_MIN = 0.55;
const SHADE_MAX = 1.45;
/** Strength of the hillshade term. */
const SHADE_K = 1.1;
/** Water tint: opacity from the shallowest to a deep (`WATER_DEEP_HQ`) cell. */
export const WATER_ALPHA_MIN = 0.4;
export const WATER_ALPHA_MAX = 0.8;
export const WATER_DEEP_HQ = 80;

const UNKNOWN = 0xff00ff;

/** Base colour per `FeatureKind` (index = kind id), 0xRRGGBB. */
const DARK: readonly number[] = [
  0x3a2e1d, // BARE: soil
  0x3f5a2a, // SHORT_GRASS
  0x4f6b30, // TALL_GRASS
  0x6b4a22, // LEAF_LITTER
  0x5a4426, // NEEDLE_LITTER
  0x2f6b45, // MOSS
  0x8c8f96, // STONE
  0x7d776b, // GRAVEL
  0xb59a5c, // SAND
  0x5e3f24, // LOG
  0x4a3320, // ROOT
  0x3f8a3a, // PLANT
  0x8a8780, // PAVING
  0x1f1a14, // CRACK
  0xa8a095, // WALL
  0x9a7f5a, // FLOOR
  0x2d6a9a, // WATER
  0x9c8a68, // DRY_CRUST
  0x4a2e18, // TRUNK
];
const LIGHT_THEME: readonly number[] = [
  0xc8b08a, // BARE
  0x9cc06a, // SHORT_GRASS
  0x7fa84a, // TALL_GRASS
  0xc89a52, // LEAF_LITTER
  0xb08a50, // NEEDLE_LITTER
  0x5fa078, // MOSS
  0xa9acb3, // STONE
  0xb8b2a4, // GRAVEL
  0xe8d28e, // SAND
  0x8a5e38, // LOG
  0x9a6c44, // ROOT
  0x58b04e, // PLANT
  0xc2bfb8, // PAVING
  0x6a5f52, // CRACK
  0x8a8478, // WALL
  0xd2b98c, // FLOOR
  0x5aa0d4, // WATER
  0xd2bd92, // DRY_CRUST
  0x6a4424, // TRUNK
];

export const TERRAIN_COLORS: Readonly<Record<CanvasTheme, readonly number[]>> = {
  dark: DARK,
  light: LIGHT_THEME,
};

/** Water tint colour per theme. */
export const WATER_TINT: Readonly<Record<CanvasTheme, number>> = {
  dark: 0x3b82c4,
  light: 0x2f7fc0,
};

/** Base colour of a feature kind; an unknown id gets a loud magenta so it is noticed. */
export function terrainColor(theme: CanvasTheme, kind: number): number {
  if (kind < 0 || kind >= FEATURE_KIND_COUNT) return UNKNOWN;
  return (TERRAIN_COLORS[theme] ?? DARK)[kind] ?? UNKNOWN;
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
  const colors = TERRAIN_COLORS[theme] ?? DARK;
  const wt = WATER_TINT[theme] ?? WATER_TINT.dark;
  const wr = (wt >> 16) & 255;
  const wg = (wt >> 8) & 255;
  const wb = wt & 255;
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
      const s = hillshade(dzdx, dzdy);
      const c = colors[f[i] as number] ?? UNKNOWN;
      let r = ((c >> 16) & 255) * s;
      let g = ((c >> 8) & 255) * s;
      let b = (c & 255) * s;
      if (water !== null && ground !== null) {
        // the water surface of the environment cell is flat: ground mean + water; a texel is wet
        // where the terrain lies below it, so a pond keeps its shape inside a 16 cm cell
        const e = (y >> 3) * p.ew + (x >> 3);
        const w = water[e] as number;
        const a = w === 0 ? 0 : waterAlpha((ground[e] as number) + w - (h[i] as number));
        if (a > 0) {
          r += (wr - r) * a;
          g += (wg - g) * a;
          b += (wb - b) * a;
        }
      }
      out[o] = clamp8(r);
      out[o + 1] = clamp8(g);
      out[o + 2] = clamp8(b);
      out[o + 3] = 255;
    }
  }
}
