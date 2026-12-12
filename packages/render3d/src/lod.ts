/**
 * Quality presets and level-of-detail choices (ADR-012 sections 4.3, 4.5, 4.9). Pure.
 */
import { lodBand, type LodBand } from '@formicarium/render/camera';

export type QualityPreset = 'low' | 'medium' | 'high';
export const QUALITY_PRESETS: readonly QualityPreset[] = ['low', 'medium', 'high'];

export interface PresetSpec {
  /** Cap on `devicePixelRatio`. */
  pixelRatioCap: number;
  /** Which ant bands use the near mesh; the others use camera-facing billboards. */
  antMesh: 'none' | 'near' | 'near-mid';
  /** Share of the props drawn (the sim cells do not change). */
  propDensity: number;
  shadow: boolean;
  /** Eye distances (cm) at which a terrain tile drops to the 33, 17 and 9 vertex grids. */
  tileLodDist: readonly [number, number, number];
}

export const PRESETS: Readonly<Record<QualityPreset, PresetSpec>> = {
  low: {
    pixelRatioCap: 1,
    antMesh: 'none',
    propDensity: 0.25,
    shadow: false,
    tileLodDist: [120, 320, 800],
  },
  medium: {
    pixelRatioCap: 1.5,
    antMesh: 'near',
    propDensity: 0.5,
    shadow: false,
    tileLodDist: [220, 560, 1300],
  },
  high: {
    pixelRatioCap: 2,
    antMesh: 'near-mid',
    propDensity: 1,
    shadow: true,
    tileLodDist: [360, 900, 2000],
  },
};

/** `medium`, or `low` on a coarse pointer (a phone); players may raise it. */
export function defaultPreset(coarsePointer: boolean): QualityPreset {
  return coarsePointer ? 'low' : 'medium';
}

/** At most this many ants draw as billboards at the far zoom; more become the density heat. */
export const FAR_DOTS_MAX = 3000;

export type AntBand = 'mesh' | 'billboard' | 'density';

/**
 * How ants draw for the camera's px per cm at the target (the 2D thresholds of spec section 11):
 * close and mid use the mesh where the preset allows, otherwise billboards; the far band shows
 * a few ants as billboards and a crowd as the `DensityGrid` heat.
 */
export function antBand(pxPerCm: number, preset: QualityPreset, count: number): AntBand {
  const band: LodBand = lodBand(pxPerCm);
  const mesh = PRESETS[preset].antMesh;
  if (band === 'close') return mesh === 'none' ? 'billboard' : 'mesh';
  if (band === 'mid') return mesh === 'near-mid' ? 'mesh' : 'billboard';
  return count <= FAR_DOTS_MAX ? 'billboard' : 'density';
}

/** Grid vertices per side of the four tile levels (level 0 is one vertex per 2 cm cell). */
export const TILE_VERTS = [65, 33, 17, 9] as const;

/** Tile level 0..3 for an eye distance (cm). */
export function tileLevel(distCm: number, preset: QualityPreset): 0 | 1 | 2 | 3 {
  const t = PRESETS[preset].tileLodDist;
  return distCm < t[0] ? 0 : distCm < t[1] ? 1 : distCm < t[2] ? 2 : 3;
}
