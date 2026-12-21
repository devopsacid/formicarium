/**
 * Colours of the 3D-only art (style guide `environments-art.md` section 4a): they live here, not in
 * `terrain-colors.ts`, because the 2D view never draws them and the main bundle must not carry them.
 */
import type { CanvasTheme } from '@formicarium/render/tokens';
import type { PropMesh } from '../props.ts';

const GARDEN_BIOME = 0;

/**
 * The soil block the 3D world stands on (environments-art.md section 4a): the cut side shows dark
 * topsoil over paler subsoil; `shade` is the factor a prop's shadow multiplies the ground by at
 * full darkness, `table` the colour and `tableAlpha` the strength of the block's own shadow on the
 * page background. Sides are lighter than the ground band in the dark theme and darker in the
 * light one, as the props are.
 */
export interface BlockColors {
  soilTop: number;
  soilSub: number;
  shade: number;
  table: number;
  tableAlpha: number;
}
const block = (
  soilTop: number,
  soilSub: number,
  shade: number,
  table: number,
  tableAlpha: number,
): BlockColors => ({ soilTop, soilSub, shade, table, tableAlpha });
export const BLOCK_COLORS: Readonly<Record<CanvasTheme, readonly BlockColors[]>> = {
  dark: [
    block(0x3a2714, 0x5a4630, 0x80808f, 0x000000, 0.55), // garden: loam over clay
    block(0x2e1f12, 0x4b3a2a, 0x7c8088, 0x000000, 0.55), // forest floor: humus
    block(0x4a3a1c, 0x70603a, 0x85858f, 0x000000, 0.55), // steppe: loess
    block(0x35302a, 0x57504a, 0x7e808c, 0x000000, 0.55), // urban: rubble and fill
  ],
  light: [
    block(0x8a6a48, 0xc4a67e, 0xb9bccb, 0x5a4a30, 0.36),
    block(0x7a5c42, 0xb39878, 0xb4bac6, 0x5a4a30, 0.36),
    block(0xb09560, 0xdcc592, 0xbcbdcb, 0x5a4a30, 0.36),
    block(0x8f857a, 0xbdb4a8, 0xb8bbca, 0x5a4a30, 0.36),
  ],
};

/**
 * The cut-away nest section is drawn with the one soil palette of `soil-colors.ts` (the 2D view and
 * the soil key use the same values). The block's cut side is darker on night soil and lighter on
 * paper, so the section's soil is scaled by this factor to sit beside it: the same family, dark
 * topsoil over paler subsoil, in both themes. Lightness ranks, and so the key, are unchanged.
 */
export const SLICE_SOIL_GAIN: Readonly<Record<CanvasTheme, number>> = { dark: 0.82, light: 1.15 };

export function blockColors(theme: CanvasTheme, biome: number): BlockColors {
  const t = BLOCK_COLORS[theme] ?? BLOCK_COLORS.dark;
  return (biome >= 0 && biome < t.length ? t[biome] : t[GARDEN_BIOME]) as BlockColors;
}

/**
 * Fixtures of the courtyard that have no ground kind of their own: the terracotta of the planters
 * (a brown-orange well below the chroma of prey vermillion, environments.md section 5.8) and the
 * muted grey-green of the bin and the bench. Like every prop, lighter than the ground band in the
 * dark theme and darker in the light one.
 */
export const FIXTURE_COLORS: Readonly<Record<CanvasTheme, { planter: number; drum: number }>> = {
  dark: { planter: 0x6e4a3a, drum: 0x4e574b },
  light: { planter: 0xa77b66, drum: 0x8d9886 },
};

/** Albedo of a fixture mesh, or null for a mesh that takes its colour from `PROP_COLORS`. */
export function fixtureColor(theme: CanvasTheme, mesh: PropMesh): number | null {
  const t = FIXTURE_COLORS[theme] ?? FIXTURE_COLORS.dark;
  return mesh === 'planter' ? t.planter : mesh === 'drum' ? t.drum : null;
}

/**
 * The table shadow's mesh: a frame `margin` wide round the world rectangle at height `z`, in scene
 * space (y mirrored), eight triangles wound counter-clockwise seen from above. A frame, not a
 * quad: nothing is rasterised under the block, where the shadow could never show.
 */
export function tableRing(
  worldW: number,
  worldH: number,
  margin: number,
  z: number,
): { positions: number[]; index: number[] } {
  const m = margin;
  const positions = [
    // outer corners, clockwise from the top left
    ...[-m, m, z],
    ...[worldW + m, m, z],
    ...[worldW + m, -worldH - m, z],
    ...[-m, -worldH - m, z],
    // the world's corners, in the same order
    ...[0, 0, z],
    ...[worldW, 0, z],
    ...[worldW, -worldH, z],
    ...[0, -worldH, z],
  ];
  const index: number[] = [];
  for (let k = 0; k < 4; k++) {
    const n = (k + 1) % 4;
    index.push(k, 4 + k, 4 + n, k, 4 + n, n);
  }
  return { positions, index };
}
