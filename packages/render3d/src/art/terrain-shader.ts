/**
 * Terrain and water fragment shaders of the 3D view (ADR-012 sections 4.3 and 4.4: litter as
 * decal noise in the terrain shader; the water look of the P3 correction). The vertex shaders and
 * the uniform plumbing stay in `shaders.ts` and `terrain-layer.ts`; this file is the look.
 *
 * Terrain: the feature colour of `terrain-colors.ts` (via `uPalette`), a per-cell brightness
 * variant, a sub-cell value-noise grain per kind (`TERRAIN_GRAIN`), kind borders softened by
 * shifting the nearest-cell lookup with a smooth noise (up to half a cell, so stair-stepped 2 cm
 * cells read as organic patches), the sun and sky light of `lighting.ts`, then the pheromone
 * overlay and the density heat on top, then haze. Grain and soft borders fade out with view depth
 * and are off on the `low` preset (`uDetail` 0).
 *
 * Water: a flat sheet at the environment cell's level, tinted from the shallow to the deep colour
 * by depth, a thin wet-edge line where it meets the shore, and a faint sky sheen at grazing angles.
 */
import { FeatureKind } from '@formicarium/protocol';
import {
  WATER_ALPHA_MAX,
  WATER_ALPHA_MIN,
  WATER_DEEP_HQ,
} from '@formicarium/render/terrain-colors';

/** Grain per feature kind: [brightness amplitude (+-), noise cells per cm]. */
export const TERRAIN_GRAIN: readonly (readonly [number, number])[] = (() => {
  const g: [number, number][] = Array.from({ length: 19 }, () => [0.05, 1.2]);
  const set = (k: number, amp: number, perCm: number): void => {
    g[k] = [amp, perCm];
  };
  set(FeatureKind.BARE, 0.07, 1.6); // crumbly soil
  set(FeatureKind.SHORT_GRASS, 0.09, 2.4); // fine turf
  set(FeatureKind.TALL_GRASS, 0.11, 1.4); // tufts
  set(FeatureKind.LEAF_LITTER, 0.13, 0.7); // leaf-sized blotches
  set(FeatureKind.NEEDLE_LITTER, 0.11, 2.8); // fine needles
  set(FeatureKind.MOSS, 0.08, 1.0); // soft cushions
  set(FeatureKind.STONE, 0.04, 1.8);
  set(FeatureKind.GRAVEL, 0.14, 3.2); // coarse speckle
  set(FeatureKind.SAND, 0.05, 3.6); // fine, even
  set(FeatureKind.LOG, 0.08, 1.5);
  set(FeatureKind.ROOT, 0.08, 1.5);
  set(FeatureKind.PLANT, 0.1, 1.1);
  set(FeatureKind.PAVING, 0.03, 0.9); // smooth slab, faint mottling
  set(FeatureKind.CRACK, 0.05, 2.0);
  set(FeatureKind.WALL, 0.03, 1.2);
  set(FeatureKind.FLOOR, 0.02, 0.8);
  set(FeatureKind.WATER, 0.04, 0.8);
  set(FeatureKind.DRY_CRUST, 0.08, 0.9); // crust plates
  set(FeatureKind.TRUNK, 0.06, 1.5);
  return g;
})();

/** Shore line width (cm of depth) of the 3D water. */
export const SHORE_CM = 0.18;

const HASH = `
float hash21(vec2 p) {
  uvec2 q = uvec2(ivec2(floor(p)) + 65536);
  uint h = (q.x * 1597334677u) ^ (q.y * 3812015801u);
  h ^= h >> 16u;
  h *= 2246822519u;
  h ^= h >> 13u;
  return float(h & 65535u) / 65535.0;
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}`;

export const TERRAIN_FS = `
uniform sampler2D uFeature;
uniform sampler2D uOverlay;
uniform sampler2D uDensity;
uniform vec3 uPalette[19];
uniform vec2 uGrain[19];
uniform vec3 uEdge;
uniform vec3 uSunDir;
uniform vec3 uSun;
uniform vec3 uAmbient;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uDensityOn;
uniform float uDetail;
uniform float uDetailFar;
uniform float uCell;
uniform vec2 uTexel;
uniform vec2 uCells;
uniform vec4 uClip;
uniform float uClipOn;
varying vec2 vUv;
varying vec3 vN;
varying vec3 vW;
varying float vEdge;
varying float vDepth;
${HASH}
void main() {
  if (uClipOn > 0.5 && dot(uClip.xyz, vW) + uClip.w > 0.0) discard;
  float fade = uDetail * clamp(1.0 - vDepth / uDetailFar, 0.0, 1.0);
  vec2 uv = vUv;
  if (fade > 0.0) {
    vec2 wp = vW.xy / (uCell * 1.7);
    vec2 warp = vec2(vnoise(wp), vnoise(wp + 31.7)) - 0.5;
    uv += warp * 0.9 * uTexel;
  }
  int kind = min(int(floor(texture2D(uFeature, uv).r * 255.0 + 0.5)), 18);
  vec3 col = uPalette[kind];
  vec2 cell = floor(uv * uCells);
  col *= 0.95 + 0.1 * hash21(cell);
  if (fade > 0.0) {
    vec2 g = uGrain[kind];
    col *= 1.0 + g.x * (vnoise(vW.xy * g.y) * 2.0 - 1.0) * fade;
  }
  if (vEdge > 0.5) col = uEdge;
  float d = max(dot(normalize(vN), uSunDir), 0.0);
  vec3 lit = col * (uAmbient + uSun * d);
  vec4 o = texture2D(uOverlay, vUv);
  lit = lit * (1.0 - o.a) + o.rgb;
  vec4 dn = texture2D(uDensity, vUv) * uDensityOn;
  lit = lit * (1.0 - dn.a) + dn.rgb;
  float f = 1.0 - exp(-uFogDensity * vDepth);
  gl_FragColor = vec4(mix(lit, uFogColor, clamp(f, 0.0, 1.0)), 1.0);
}`;

const f = (v: number): string => (Number.isInteger(v) ? `${v}.0` : `${v}`);

export const WATER_FS = `
uniform sampler2D uHeight;
uniform vec3 uWaterTint;
uniform vec3 uWaterDeep;
uniform vec3 uWaterShore;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform vec4 uClip;
uniform float uClipOn;
varying vec2 vUv;
varying float vDepthCm;
varying vec3 vW;
varying float vFogDepth;
void main() {
  if (uClipOn > 0.5 && dot(uClip.xyz, vW) + uClip.w > 0.0) discard;
  float depth = vDepthCm - texture2D(uHeight, vUv).r;
  if (depth <= 0.0) discard;
  float t = clamp(depth / ${f(WATER_DEEP_HQ / 40)}, 0.0, 1.0);
  vec3 col = mix(uWaterTint, uWaterDeep, t);
  float a = mix(${f(WATER_ALPHA_MIN)}, ${f(WATER_ALPHA_MAX)}, t);
  float shore = 1.0 - smoothstep(0.0, ${f(SHORE_CM)}, depth);
  col = mix(col, uWaterShore, shore * 0.7);
  a = max(a, shore * 0.85);
  vec3 sp = vec3(vW.x, -vW.y, vW.z);
  float facing = abs(normalize(cameraPosition - sp).z);
  col = mix(col, uFogColor, pow(1.0 - facing, 3.0) * 0.35);
  float fg = 1.0 - exp(-uFogDensity * vFogDepth);
  gl_FragColor = vec4(mix(col, uFogColor, clamp(fg, 0.0, 1.0)), a);
}`;
