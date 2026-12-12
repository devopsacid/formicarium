/**
 * GLSL of the 3D view (ADR-012 sections 4.3 to 4.6). three.js compiles these in the driver, not
 * through script `eval`, so `script-src 'self'` is enough (spike R3D-S, gate 1).
 *
 * Scene space mirrors y (`sceneY = -y`) so that the top-down view equals the 2D view; every
 * shader writes `vec3(x, -y, z)`. `uHeight` holds cm above the lowest terrain cell.
 */

/** Shared by the terrain, ant and water shaders: height, gradient and normal at a world point. */
const HEIGHT_CHUNK = `
uniform sampler2D uHeight;
uniform vec2 uWorld;
uniform vec2 uTexel;
uniform float uCell;
uniform float uGain;
float heightAt(vec2 xy) { return texture2D(uHeight, xy / uWorld).r; }
vec3 sceneNormal(vec2 xy) {
  vec2 uv = xy / uWorld;
  float hr = texture2D(uHeight, uv + vec2(uTexel.x, 0.0)).r;
  float hl = texture2D(uHeight, uv - vec2(uTexel.x, 0.0)).r;
  float hd = texture2D(uHeight, uv + vec2(0.0, uTexel.y)).r;
  float hu = texture2D(uHeight, uv - vec2(0.0, uTexel.y)).r;
  vec2 g = vec2(hr - hl, hd - hu) / (2.0 * uCell);
  // d h / d sceneY = - d h / d y
  return normalize(vec3(-g.x * uGain, g.y * uGain, 1.0));
}`;

export const TERRAIN_VS = `${HEIGHT_CHUNK}
uniform float uChunk;
attribute vec2 iOff;
varying vec2 vUv;
varying vec3 vN;
varying vec3 vW;
varying float vEdge;
varying float vDepth;
void main() {
  vec2 xy = min(iOff + position.xy * uChunk, uWorld);
  float h = heightAt(xy) - position.z * 3.0;
  vUv = xy / uWorld;
  vN = sceneNormal(xy);
  vW = vec3(xy, h);
  float edge = step(xy.x, 0.01) + step(uWorld.x - 0.01, xy.x) + step(xy.y, 0.01) + step(uWorld.y - 0.01, xy.y);
  vEdge = position.z * step(0.5, edge);
  vec4 clip = projectionMatrix * viewMatrix * vec4(xy.x, -xy.y, h, 1.0);
  vDepth = clip.w;
  gl_Position = clip;
}`;

export const TERRAIN_FS = `
uniform sampler2D uFeature;
uniform sampler2D uOverlay;
uniform sampler2D uDensity;
uniform vec3 uPalette[19];
uniform vec3 uEdge;
uniform vec3 uSunDir;
uniform vec3 uSun;
uniform vec3 uAmbient;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uDensityOn;
uniform vec2 uCells;
uniform vec4 uClip;
uniform float uClipOn;
varying vec2 vUv;
varying vec3 vN;
varying vec3 vW;
varying float vEdge;
varying float vDepth;
void main() {
  if (uClipOn > 0.5 && dot(uClip.xyz, vW) + uClip.w > 0.0) discard;
  int kind = int(floor(texture2D(uFeature, vUv).r * 255.0 + 0.5));
  vec3 col = uPalette[min(kind, 18)];
  vec2 cell = floor(vUv * uCells);
  float n = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
  col *= 0.92 + 0.16 * n;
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

export const WATER_VS = `${HEIGHT_CHUNK}
attribute vec3 iWater;
uniform float uEnvCm;
varying vec2 vUv;
varying float vDepthCm;
varying vec3 vW;
varying float vFogDepth;
void main() {
  vec2 xy = iWater.xy + position.xy * uEnvCm;
  vUv = xy / uWorld;
  vDepthCm = iWater.z;
  vW = vec3(xy, iWater.z);
  vec4 clip = projectionMatrix * viewMatrix * vec4(xy.x, -xy.y, iWater.z, 1.0);
  vFogDepth = clip.w;
  gl_Position = clip;
}`;

export const WATER_FS = `
uniform sampler2D uHeight;
uniform vec3 uWaterTint;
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
  float a = mix(0.4, 0.8, clamp(depth / 2.0, 0.0, 1.0));
  float f = 1.0 - exp(-uFogDensity * vFogDepth);
  gl_FragColor = vec4(mix(uWaterTint, uFogColor, clamp(f, 0.0, 1.0)), a);
}`;

/**
 * Surface ants: one instanced draw. `iAnt` = x, y (cm), heading (rad), style word
 * (`colony + 16 carried + 32 class`). Billboards and the mesh share it; `position` is in ant
 * lengths (+x forward, +z up), `aPart` marks the carried crumb of the mesh.
 */
export const ANT_VS = `${HEIGHT_CHUNK}
uniform float uAntScale;
uniform float uClassLen[6];
uniform vec3 uClassCol[6];
uniform vec3 uColony[4];
uniform float uWar;
uniform vec3 uCrumb;
uniform vec3 uSunDir;
uniform vec4 uClip;
uniform float uClipOn;
attribute vec4 iAnt;
attribute float aPart;
varying vec3 vCol;
varying float vLit;
void main() {
  float colony = mod(iAnt.w, 16.0);
  float carried = mod(floor(iAnt.w / 16.0), 2.0);
  int cls = int(floor(iAnt.w / 32.0));
  float size = uClassLen[cls] * 0.5 * uAntScale;
  vec2 xy = iAnt.xy;
  float h = heightAt(xy);
  vec3 n = sceneNormal(xy);
  float hd = -iAnt.z;
  vec3 f0 = vec3(cos(hd), sin(hd), 0.0);
  vec3 t = normalize(f0 - n * dot(f0, n));
  vec3 b = cross(n, t);
  vec3 lp = position * size;
  if (aPart > 0.5 && carried < 0.5) lp = vec3(0.0);
  vec3 w = vec3(xy.x, -xy.y, h + 0.08) + t * lp.x + b * lp.y + n * lp.z;
  vec3 col = uClassCol[cls];
  if (uWar > 0.5 && cls == 0) col = uColony[int(min(colony, 3.0))];
  if (aPart > 0.5) col = uCrumb;
  vCol = col;
  vLit = 0.55 + 0.45 * max(dot(normalize(t * normal.x + b * normal.y + n * normal.z), uSunDir), 0.0);
  if (uClipOn > 0.5 && dot(uClip.xyz, vec3(xy, h)) + uClip.w > 0.0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;

export const ANT_FS = `
varying vec3 vCol;
varying float vLit;
void main() { gl_FragColor = vec4(vCol * vLit, 1.0); }`;

/**
 * Ants of a nest layer, on the slice plane: `iA` = world x, y, z (cm), heading in the section
 * (rad; section y runs down); `iB.x` = style word. `uAxis` is the scene-space axis direction.
 */
export const SLICE_ANT_VS = `
uniform vec3 uAxis;
uniform vec3 uNormal;
uniform float uAntScale;
uniform float uClassLen[6];
uniform vec3 uClassCol[6];
uniform vec3 uColony[4];
uniform float uWar;
attribute vec4 iA;
attribute vec4 iB;
varying vec3 vCol;
void main() {
  float colony = mod(iB.x, 16.0);
  int cls = int(floor(iB.x / 32.0));
  float size = uClassLen[cls] * 0.5 * uAntScale;
  float c = cos(iA.w);
  float s = sin(iA.w);
  vec3 fwd = uAxis * c - vec3(0.0, 0.0, 1.0) * s;
  vec3 side = cross(uNormal, fwd);
  vec3 lp = position * size;
  vec3 w = vec3(iA.x, -iA.y, iA.z) + fwd * lp.x + side * lp.y + uNormal * 0.4;
  vec3 col = uClassCol[cls];
  if (uWar > 0.5 && cls == 0) col = uColony[int(min(colony, 3.0))];
  vCol = col;
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;

export const SLICE_VS = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

export const SLICE_FS = `
uniform sampler2D uSoil;
varying vec2 vUv;
void main() {
  vec4 c = texture2D(uSoil, vUv);
  if (c.a < 0.5) discard;
  gl_FragColor = vec4(c.rgb, 1.0);
}`;
