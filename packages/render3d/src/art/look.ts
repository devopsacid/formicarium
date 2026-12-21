/**
 * Applies the art of one theme, biome and quality preset to the terrain layer's materials and
 * lights: the palette (`terrain-colors.ts`), the grain table, water colours, sun and sky light,
 * haze and detail. Runs on a theme, biome or preset change, never per frame, and allocates
 * nothing (the uniform vectors are written in place).
 */
import type { AmbientLight, DirectionalLight, Vector2, Vector3 } from 'three';
import { SRGBColorSpace } from 'three';
import { terrainPalette, waterColors } from '@formicarium/render/terrain-colors';
import { COLORS, type CanvasTheme } from '@formicarium/render/tokens';
import type { QualityPreset } from '../lod.ts';
import { blockColors } from './block-colors.ts';
import { sceneLight, type Rgb } from './lighting.ts';
import { markShadeTint } from './shade-map.ts';
import { SKIRT_CM, TERRAIN_GRAIN } from './terrain-shader.ts';

const markScratch = [1, 1, 1];

type Uniforms = Record<string, { value: unknown }>;

export interface LookTarget {
  terrain: Uniforms;
  water: Uniforms;
  /** The block's shadow on the table (`TABLE_FS`). */
  table: Uniforms;
  /** The shared `uSunDir` (terrain, ants). */
  sunDir: Vector3;
  /** The shared `uMarkShade`: tint of trails and ants at full shade (`markShadeTint`). */
  markShade: Vector3;
  ambient: AmbientLight;
  sun: DirectionalLight;
}

function hex(h: number, out: Vector3): void {
  out.set(((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255);
}
const vec = (u: Uniforms, k: string): Vector3 => (u[k] as { value: Vector3 }).value;
const rgb = (c: Rgb, out: Vector3): void => {
  out.set(c[0], c[1], c[2]);
};

export function applyLook(
  t: LookTarget,
  theme: CanvasTheme,
  biome: number,
  preset: QualityPreset,
): void {
  const pal = (t.terrain['uPalette'] as { value: Vector3[] }).value;
  const colors = terrainPalette(theme, biome);
  for (let i = 0; i < pal.length; i++) hex(colors[i] ?? 0xff00ff, pal[i] as Vector3);
  const grain = (t.terrain['uGrain'] as { value: Vector2[] }).value;
  for (let i = 0; i < grain.length; i++) {
    const g = TERRAIN_GRAIN[i] as readonly [number, number];
    (grain[i] as Vector2).set(g[0], g[1]);
  }
  hex(COLORS.border, vec(t.terrain, 'uEdge'));
  hex(COLORS.background, vec(t.terrain, 'uFogColor'));
  hex(COLORS.background, vec(t.water, 'uFogColor'));
  const w = waterColors(theme, biome);
  hex(w.shallow, vec(t.water, 'uWaterTint'));
  hex(w.deep, vec(t.water, 'uWaterDeep'));
  hex(w.shore, vec(t.water, 'uWaterShore'));
  const l = sceneLight(theme, biome, preset);
  const b = blockColors(theme, biome);
  hex(b.soilTop, vec(t.terrain, 'uSoilTop'));
  hex(b.soilSub, vec(t.terrain, 'uSoilSub'));
  hex(b.shade, vec(t.terrain, 'uShadeTint'));
  markShadeTint(theme, b.shade, markScratch);
  t.markShade.set(markScratch[0] as number, markScratch[1] as number, markScratch[2] as number);
  hex(b.table, vec(t.table, 'uShadowCol'));
  // the cast shadow of the block falls away from the sun by the height of its side
  const flat = Math.hypot(l.sunDir[0], l.sunDir[1]);
  const reach = (SKIRT_CM * flat) / Math.max(l.sunDir[2], 0.2);
  vec(t.table, 'uShadow').set(
    flat > 0 ? (-l.sunDir[0] / flat) * reach : 0,
    flat > 0 ? (l.sunDir[1] / flat) * reach : 0,
    b.tableAlpha,
  );
  rgb(l.ambient, vec(t.terrain, 'uAmbient'));
  rgb(l.sun, vec(t.terrain, 'uSun'));
  t.sunDir.set(l.sunDir[0], l.sunDir[1], l.sunDir[2]);
  (t.terrain['uFogDensity'] as { value: number }).value = l.fog;
  (t.water['uFogDensity'] as { value: number }).value = l.fog;
  (t.terrain['uDetail'] as { value: number }).value = l.detail;
  (t.terrain['uDetailFar'] as { value: number }).value = l.detailFar;
  t.ambient.color.setRGB(l.skyColor[0], l.skyColor[1], l.skyColor[2], SRGBColorSpace);
  t.ambient.intensity = l.propAmbient;
  t.sun.color.setRGB(l.sunColor[0], l.sunColor[1], l.sunColor[2], SRGBColorSpace);
  t.sun.intensity = l.propSun;
  t.sun.position.set(l.sunDir[0] * 100, l.sunDir[1] * 100, l.sunDir[2] * 100);
}
