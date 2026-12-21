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
uniform float uSkirt;
uniform vec3 uSunDir;
attribute vec2 iOff;
varying vec2 vUv;
varying vec3 vN;
varying vec3 vW;
varying float vEdge;
varying float vDepth;
varying float vTop;
varying float vWall;
void main() {
  vec2 xy = min(iOff + position.xy * uChunk, uWorld);
  float top = heightAt(xy);
  // skirts between tiles drop 3 cm (they close LOD cracks); at the rim of the world the skirt is
  // the cut side of the soil block, down to its flat bottom at -uSkirt
  vec2 lo = step(xy, vec2(0.01));
  vec2 hi = step(uWorld - 0.01, xy);
  float rim = step(0.5, lo.x + lo.y + hi.x + hi.y);
  float h = top - position.z * mix(3.0, top + uSkirt, rim);
  vUv = xy / uWorld;
  vN = sceneNormal(xy);
  vW = vec3(xy, h);
  vEdge = position.z * rim;
  vTop = top;
  // outward normal of the block side (scene y is the mirrored map y)
  vec3 wn = vec3(hi.x - lo.x, lo.y - hi.y, 0.0001);
  vWall = max(dot(normalize(wn), uSunDir), 0.0);
  vec4 clip = projectionMatrix * viewMatrix * vec4(xy.x, -xy.y, h, 1.0);
  vDepth = clip.w;
  gl_Position = clip;
}`;

/** The table under the soil block: only the block's soft shadow is drawn (alpha), nothing else. */
export const TABLE_VS = `
varying vec3 vW;
void main() {
  vW = vec3(position.x, -position.y, position.z);
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}`;

export { TABLE_FS, TERRAIN_FS, WATER_FS } from './art/terrain-shader.ts';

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

/**
 * Surface ants: one instanced draw. `iAnt` = x, y (cm), heading (rad), style word
 * (`colony + 16 carried + 32 class`, plus the ground shade under the ant as a fraction). Billboards and the mesh share it; `position` is in ant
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
uniform vec3 uMarkShade;
uniform vec4 uClip;
uniform float uClipOn;
attribute vec4 iAnt;
attribute float aPart;
varying vec3 vCol;
varying float vLit;
void main() {
  float style = floor(iAnt.w);
  float colony = mod(style, 16.0);
  float carried = mod(floor(style / 16.0), 2.0);
  int cls = int(floor(style / 32.0));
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
  // an ant in a prop's shadow takes the marks' shade tint (art/shade-map.ts, markShadeTint); the
  // shade under it rides in the fraction of the style word (ant-pack.ts), so no texture is read
  vCol = col * mix(vec3(1.0), uMarkShade, fract(iAnt.w) * ${256 / 255});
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
 * `iB.y` is the task (-1 for brood and queens): with a task isolated (`uIsolate`) the other
 * workers drop to 28 % alpha.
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
uniform float uIsolate;
varying vec3 vCol;
varying float vAlpha;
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
  vAlpha = (uIsolate < 0.0 || iB.y < -0.5 || abs(iB.y - uIsolate) < 0.5) ? 1.0 : 0.28;
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;

export const SLICE_ANT_FS = `
varying vec3 vCol;
varying float vAlpha;
void main() { gl_FragColor = vec4(vCol, vAlpha); }`;

export const SLICE_VS = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

export const SLICE_FS = `
uniform sampler2D uSoil;
uniform sampler2D uRooms;
uniform float uSoilGain;
varying vec2 vUv;
void main() {
  vec4 c = texture2D(uSoil, vUv);
  if (c.a < 0.5) discard;
  vec4 o = texture2D(uRooms, vUv);
  // the section's soil is the one palette of soil-colors.ts, moved towards the theme's block side
  // (art/block-colors.ts SLICE_SOIL_GAIN); the room outlines and climate fills keep their colours
  gl_FragColor = vec4(mix(min(c.rgb * uSoilGain, 1.0), o.rgb, o.a), 1.0);
}`;

/**
 * Work marks (nest-detail-view 3.2): a screen-facing badge of constant size above each worker.
 * `iM` = x, y, z, task. The slice variant takes the scene position from `iM` (y mirrored like the
 * slice ants); the surface variant reads the terrain height. The quad is lifted and sized in CSS
 * px (`uViewport`), so the badge keeps its size at every zoom.
 */
const MARK_VS_BODY = `
uniform vec2 uViewport;
uniform float uBadgePx;
uniform float uLiftPx;
attribute vec4 iM;
varying vec2 vP;
varying float vTask;
void markPlace(vec3 w) {
  vec4 clip = projectionMatrix * viewMatrix * vec4(w, 1.0);
  vec2 px = position.xy * uBadgePx + vec2(0.0, uLiftPx);
  clip.xy += px * 2.0 / uViewport * clip.w;
  vP = position.xy * 2.6;
  vTask = iM.w;
  gl_Position = clip;
}`;

export const MARK_SLICE_VS = `${MARK_VS_BODY}
uniform vec3 uNormal;
void main() { markPlace(vec3(iM.x, -iM.y, iM.z) + uNormal * 0.5); }`;

export const MARK_SURFACE_VS = `${HEIGHT_CHUNK}${MARK_VS_BODY}
void main() { markPlace(vec3(iM.x, -iM.y, heightAt(iM.xy) + 0.2)); }`;

/** Signed distances in the mockup's badge units (viewBox -1.3..1.3, y down); negative is inside. */
export const MARK_FS = `
uniform vec3 uCol[9];
uniform vec3 uPlate;
uniform vec3 uRim;
uniform float uBadgePx;
varying vec2 vP;
varying float vTask;
float sdSeg(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h);
}
float sdTri(vec2 p, vec2 a, vec2 b, vec2 c) {
  vec2 e0 = b - a; vec2 e1 = c - b; vec2 e2 = a - c;
  vec2 v0 = p - a; vec2 v1 = p - b; vec2 v2 = p - c;
  vec2 pq0 = v0 - e0 * clamp(dot(v0, e0) / dot(e0, e0), 0.0, 1.0);
  vec2 pq1 = v1 - e1 * clamp(dot(v1, e1) / dot(e1, e1), 0.0, 1.0);
  vec2 pq2 = v2 - e2 * clamp(dot(v2, e2) / dot(e2, e2), 0.0, 1.0);
  float s = sign(e0.x * e2.y - e0.y * e2.x);
  vec2 d = min(min(vec2(dot(pq0, pq0), s * (v0.x * e0.y - v0.y * e0.x)),
                   vec2(dot(pq1, pq1), s * (v1.x * e1.y - v1.y * e1.x))),
                   vec2(dot(pq2, pq2), s * (v2.x * e2.y - v2.y * e2.x)));
  return -sqrt(d.x) * sign(d.y);
}
float sdBox(vec2 p, vec2 b) {
  vec2 d = abs(p) - b;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}
float shape(int t, vec2 p) {
  float s = 1.2;
  float w = 0.3 * s;
  if (t == 0) return abs(length(p) - 0.5 * s) - w * 0.5;
  if (t == 1) return sdTri(p, vec2(0.0, -0.7 * s), vec2(0.66 * s, 0.5 * s), vec2(-0.66 * s, 0.5 * s));
  if (t == 2) return length(p) - 0.6 * s;
  if (t == 3) return min(sdSeg(p, vec2(-0.5 * s, -0.5 * s), vec2(0.5 * s, 0.5 * s)),
                         sdSeg(p, vec2(0.5 * s, -0.5 * s), vec2(-0.5 * s, 0.5 * s))) - w * 0.55;
  if (t == 4) return (abs(p.x) + abs(p.y) - 0.75 * s) * 0.7071;
  if (t == 5) return sdBox(p, vec2(0.55 * s));
  if (t == 6) return sdBox(p, vec2(0.72 * s, 0.3 * s));
  if (t == 7) return min(sdSeg(p, vec2(0.0, -0.65 * s), vec2(0.0, 0.65 * s)),
                         sdSeg(p, vec2(-0.65 * s, 0.0), vec2(0.65 * s, 0.0))) - w * 0.55;
  vec2 q = vec2(abs(p.x), p.y);
  return sdTri(q, vec2(0.0, 0.0), vec2(0.75 * s, -0.5 * s), vec2(0.75 * s, 0.5 * s));
}
void main() {
  vec2 p = vec2(vP.x, -vP.y);
  float aa = 2.6 / uBadgePx;
  float d = length(p);
  float outer = d - 1.23;
  if (outer > aa) discard;
  vec3 col = mix(uPlate, uRim, smoothstep(1.07 - aa, 1.07 + aa, d));
  int t = int(vTask + 0.5);
  float sd = shape(t, p);
  float m = 1.0 - smoothstep(-aa, aa, sd);
  col = mix(col, uCol[t], m * (1.0 - smoothstep(1.0 - aa, 1.0, d)));
  gl_FragColor = vec4(col, 1.0 - smoothstep(-aa, aa, outer));
}`;
