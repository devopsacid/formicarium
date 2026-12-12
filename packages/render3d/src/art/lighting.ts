/**
 * Light of the 3D view per theme, biome and quality preset (ADR-012 section 4.9; style guide
 * `docs/design/environments-art.md` section 4). Pure numbers, no three.js.
 *
 * The terrain shader lights a texel as `albedo * (ambient + sun * max(n . sunDir, 0))`, in the
 * sRGB values of `terrain-colors.ts`. Every preset is normalised so that flat ground gets the
 * same luminance factor `FLAT_LIT[theme]` whatever the biome's light colour: the contrast of ants
 * and trails measured on the 2D palette then holds in 3D on flat ground (a test checks it).
 * Biomes differ by the colour of the sun and the sky light, the sun's height and the haze;
 * presets by how much of the light is direct sun (shading contrast) and by the terrain detail.
 */
import type { CanvasTheme } from '@formicarium/render/tokens';
import type { QualityPreset } from '../lod.ts';

export type Rgb = readonly [number, number, number];

/** Luminance factor of flat, sunlit ground: at most 1 in the dark theme, at least 1 in the light. */
export const FLAT_LIT: Readonly<Record<CanvasTheme, number>> = { dark: 0.96, light: 1.03 };

/** Share of the flat-ground light that comes from the sun, per preset (the rest is sky light). */
export const SUN_SHARE: Readonly<Record<QualityPreset, number>> = {
  low: 0.35,
  medium: 0.5,
  high: 0.58,
};

interface BiomeLight {
  /** Sun colour and sky (ambient) colour, each scaled to luminance 1 below. */
  sun: Rgb;
  sky: Rgb;
  /** Sun elevation, degrees; the azimuth is the 2D hillshade's (from the upper left of the map). */
  elevationDeg: number;
  /** Haze per cm of view depth. */
  fog: number;
  /**
   * View-only vertical scale of a mound (ADR-012 addendum G7, `moundViewScale`, 1..3). The 3D
   * view does not draw mounds yet; the token is here for the lane that does.
   */
  moundViewScale: number;
}

/** Garden, forest floor, steppe, urban (`BIOME_IDS` order). */
export const BIOME_LIGHT: readonly BiomeLight[] = [
  // garden: soft warm sun, neutral sky
  {
    sun: [1.0, 0.97, 0.9],
    sky: [0.95, 0.98, 1.0],
    elevationDeg: 52,
    fog: 0.00035,
    moundViewScale: 1,
  },
  // forest floor: low warm light pools under a cool green-grey canopy, humid haze
  {
    sun: [1.0, 0.93, 0.8],
    sky: [0.9, 0.98, 0.95],
    elevationDeg: 44,
    fog: 0.0006,
    moundViewScale: 2.5,
  },
  // steppe: high, white-hot noon sun, pale sky, clear air
  {
    sun: [1.0, 0.98, 0.94],
    sky: [1.0, 0.99, 0.96],
    elevationDeg: 64,
    fog: 0.0002,
    moundViewScale: 1.2,
  },
  // urban: warm afternoon light raking across the slabs, cooler shade
  {
    sun: [1.0, 0.94, 0.84],
    sky: [0.94, 0.96, 1.0],
    elevationDeg: 38,
    fog: 0.0003,
    moundViewScale: 1,
  },
];

export interface SceneLight {
  /** Scene-space direction towards the sun (scene y is the mirrored map y), unit length. */
  sunDir: Rgb;
  /** Terrain shader factors (sRGB space). */
  sun: Rgb;
  ambient: Rgb;
  /** three.js light intensities and colours for the props (linear lighting, see `propLight`). */
  propSun: number;
  propAmbient: number;
  sunColor: Rgb;
  skyColor: Rgb;
  fog: number;
  /** 0: flat kinds (low preset); 1: sub-cell grain and soft kind borders. */
  detail: number;
  /** View depth (cm) at which the grain has faded out, so far views do not shimmer. */
  detailFar: number;
}

const lum = (c: Rgb): number => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const scaled = (c: Rgb, k: number): Rgb => [c[0] * k, c[1] * k, c[2] * k];

/** Luminance factor that `light` gives a surface whose normal is `n` (scene space). */
export function litFactor(light: SceneLight, n: Rgb): number {
  const d = Math.max(0, n[0] * light.sunDir[0] + n[1] * light.sunDir[1] + n[2] * light.sunDir[2]);
  return lum(light.ambient) + lum(light.sun) * d;
}

export function sceneLight(theme: CanvasTheme, biome: number, preset: QualityPreset): SceneLight {
  const b = BIOME_LIGHT[biome >= 0 && biome < BIOME_LIGHT.length ? biome : 0] as BiomeLight;
  const flat = FLAT_LIT[theme];
  const share = SUN_SHARE[preset];
  const el = (b.elevationDeg * Math.PI) / 180;
  // azimuth: from the upper left of the map (scene x -, scene y + is map up)
  const h = Math.cos(el) / Math.SQRT2;
  const sunDir: Rgb = [-h, h, Math.sin(el)];
  const sunHue = scaled(b.sun, 1 / lum(b.sun));
  const skyHue = scaled(b.sky, 1 / lum(b.sky));
  // flat ground: ambient + sun * sunDir.z = flat
  const sun = scaled(sunHue, (flat * share) / sunDir[2]);
  const ambient = scaled(skyHue, flat * (1 - share));
  // props: three's Lambert works in linear light and divides by pi; match the terrain on flat
  // ground: (ambient + sun * z) / pi = flat^2.2
  const linFlat = Math.PI * Math.pow(flat, 2.2);
  return {
    sunDir,
    sun,
    ambient,
    propSun: (linFlat * share) / sunDir[2],
    propAmbient: linFlat * (1 - share),
    sunColor: b.sun,
    skyColor: b.sky,
    fog: b.fog,
    detail: preset === 'low' ? 0 : 1,
    detailFar: preset === 'high' ? 900 : 600,
  };
}

/** `moundViewScale` of a biome (1..3). */
export function moundViewScale(biome: number): number {
  return (BIOME_LIGHT[biome] ?? (BIOME_LIGHT[0] as BiomeLight)).moundViewScale;
}
