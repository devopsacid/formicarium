import {
  BufferAttribute,
  Color,
  ConeGeometry,
  DataTexture,
  DataUtils,
  HalfFloatType,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  LinearFilter,
  Mesh,
  NearestFilter,
  PerspectiveCamera,
  PlaneGeometry,
  RedFormat,
  Scene,
  ShaderMaterial,
  UnsignedByteType,
  Vector2,
  WebGLRenderer,
} from 'three';
import { interpolateAnts, type AntColumns } from '@formicarium/render/interpolate';
import { ANT_STRIDE, makeSyntheticSnapshot, packAnts } from './ant-pack.ts';
import {
  eyeOf,
  orbitBy,
  panBy,
  planesFor,
  pxPerCmAt,
  zoomBy,
  type OrbitLimits,
  type OrbitState,
} from './camera3d.ts';
import { makeHeights, makeOverlay } from './heightmap.ts';

export interface SpikeOptions {
  /** Ants in the synthetic snapshot. */
  ants: number;
  /** World edge, cm. */
  worldCm: number;
  /** Terrain cell, cm (ADR-012: 2). */
  cellCm: number;
  /** Terrain mesh segments per side. */
  segments: number;
  /** Ant geometry: 'quad' is the mid-LOD billboard (2 triangles), 'mesh' the near-LOD cone. */
  antShape: 'quad' | 'mesh';
  pixelRatio: number;
}

export const DEFAULT_SPIKE: SpikeOptions = {
  ants: 20_000,
  worldCm: 600,
  cellCm: 2,
  segments: 128,
  antShape: 'quad',
  pixelRatio: 1,
};

export interface SpikeStats {
  frames: number;
  /** Per-frame main-thread CPU ms (interpolate + pack + render call), most recent window. */
  cpuMs: number[];
  /** Per-frame interval between animation frames, ms (includes the GL backlog on software GL). */
  frameMs: number[];
  /** Per-frame CPU ms of interpolate + pack only. */
  packMs: number[];
  antsDrawn: number;
  contextLost: boolean;
  restores: number;
  /** GL info: triangles and draw calls of the last frame. */
  triangles: number;
  calls: number;
}

export interface SpikeHandle {
  readonly canvas: HTMLCanvasElement;
  stats(): SpikeStats;
  loseContext(): boolean;
  restoreContext(): boolean;
  dispose(): void;
}

const TERRAIN_VS = `
uniform sampler2D uHeight;
uniform float uWorld;
varying vec2 vUv;
varying float vH;
varying vec3 vN;
void main() {
  vUv = uv;
  float t = 1.0 / float(textureSize(uHeight, 0).x);
  float h = texture2D(uHeight, uv).r;
  float hx = texture2D(uHeight, uv + vec2(t, 0.0)).r - texture2D(uHeight, uv - vec2(t, 0.0)).r;
  float hy = texture2D(uHeight, uv + vec2(0.0, t)).r - texture2D(uHeight, uv - vec2(0.0, t)).r;
  vN = normalize(vec3(-hx, -hy, 2.0 * t * uWorld));
  vH = h;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position.xy, h, 1.0);
}`;
const TERRAIN_FS = `
uniform sampler2D uOverlay;
uniform vec3 uLow;
uniform vec3 uHigh;
uniform vec3 uPher;
varying vec2 vUv;
varying float vH;
varying vec3 vN;
void main() {
  vec3 base = mix(uLow, uHigh, clamp(vH / 30.0, 0.0, 1.0));
  float sun = clamp(dot(normalize(vN), normalize(vec3(0.4, 0.3, 1.0))), 0.0, 1.0);
  float o = texture2D(uOverlay, vUv).r;
  vec3 c = mix(base * (0.45 + 0.7 * sun), uPher, o * 0.7);
  gl_FragColor = vec4(c, 1.0);
}`;
const ANT_VS = `
uniform sampler2D uHeight;
uniform float uWorld;
attribute vec4 iAnt;
varying vec3 vCol;
void main() {
  vec2 p = iAnt.xy;
  float h = texture2D(uHeight, p / uWorld).r;
  float c = cos(iAnt.z);
  float s = sin(iAnt.z);
  vec3 q = position * 0.8;
  vec3 w = vec3(p + vec2(q.x * c - q.y * s, q.x * s + q.y * c), h + q.z + 0.4);
  float colony = mod(iAnt.w, 16.0);
  vCol = colony > 0.5 ? vec3(0.85, 0.2, 0.15) : (iAnt.w >= 16.0 ? vec3(0.9, 0.8, 0.3) : vec3(0.08, 0.07, 0.07));
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;
const ANT_FS = `
varying vec3 vCol;
void main() { gl_FragColor = vec4(vCol, 1.0); }`;

/** Whether a WebGL2 context can be created (probe only on demand, ADR-012 section 4.1). */
export function hasWebGL2(doc: Document = document): boolean {
  try {
    const c = doc.createElement('canvas');
    const gl = c.getContext('webgl2');
    const ok = gl !== null;
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return ok;
  } catch {
    return false;
  }
}

export function startSpike(host: HTMLElement, opts: SpikeOptions = DEFAULT_SPIKE): SpikeHandle {
  const renderer = new WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(opts.pixelRatio);
  const canvas = renderer.domElement;
  host.appendChild(canvas);
  renderer.setClearColor(new Color(0x101418));

  const n = Math.round(opts.worldCm / opts.cellCm);
  const heights = makeHeights(n, 28, 7);
  const half = new Uint16Array(n * n);
  for (let i = 0; i < half.length; i++) half[i] = DataUtils.toHalfFloat(heights[i] as number);
  const heightTex = new DataTexture(half, n, n, RedFormat, HalfFloatType);
  heightTex.minFilter = heightTex.magFilter = LinearFilter;
  heightTex.needsUpdate = true;
  const overlayTex = new DataTexture(makeOverlay(n, 3), n, n, RedFormat, UnsignedByteType);
  overlayTex.minFilter = overlayTex.magFilter = NearestFilter;
  overlayTex.needsUpdate = true;

  const scene = new Scene();
  const plane = new PlaneGeometry(opts.worldCm, opts.worldCm, opts.segments, opts.segments);
  plane.translate(opts.worldCm / 2, opts.worldCm / 2, 0);
  const terrain = new Mesh(
    plane,
    new ShaderMaterial({
      vertexShader: TERRAIN_VS,
      fragmentShader: TERRAIN_FS,
      uniforms: {
        uHeight: { value: heightTex },
        uOverlay: { value: overlayTex },
        uWorld: { value: opts.worldCm },
        uLow: { value: new Color(0x3d5a2e) },
        uHigh: { value: new Color(0x8a7a52) },
        uPher: { value: new Color(0x2fd0d8) },
      },
    }),
  );
  terrain.frustumCulled = false;
  scene.add(terrain);

  // Ants: one instanced draw, low-poly cone body (about 16 triangles), z from the height texture.
  const proto =
    opts.antShape === 'mesh' ? new ConeGeometry(0.7, 2.4, 6, 1) : new PlaneGeometry(2.4, 1.2);
  if (opts.antShape === 'mesh') proto.rotateZ(-Math.PI / 2); // along +x
  const geo = new InstancedBufferGeometry();
  geo.index = proto.index;
  geo.setAttribute('position', proto.getAttribute('position') as BufferAttribute);
  const inst = new Float32Array(opts.ants * ANT_STRIDE);
  const buf = new InstancedInterleavedBuffer(inst, ANT_STRIDE, 1);
  buf.setUsage(35048); // DynamicDrawUsage
  geo.setAttribute('iAnt', new InterleavedBufferAttribute(buf, 4, 0));
  geo.instanceCount = 0;
  const ants = new Mesh(
    geo,
    new ShaderMaterial({
      vertexShader: ANT_VS,
      fragmentShader: ANT_FS,
      uniforms: { uHeight: { value: heightTex }, uWorld: { value: opts.worldCm } },
    }),
  );
  ants.frustumCulled = false;
  scene.add(ants);

  const camera = new PerspectiveCamera(50, 1, 1, 5000);
  camera.up.set(0, 0, 1);
  const lim: OrbitLimits = {
    distMax: opts.worldCm * 1.6,
    worldW: opts.worldCm,
    worldH: opts.worldCm,
  };
  let orbit: OrbitState = {
    tx: opts.worldCm / 2,
    ty: opts.worldCm / 2,
    yaw: 0.4,
    pitch: (55 * Math.PI) / 180,
    dist: opts.worldCm * 0.9,
  };
  const diag = opts.worldCm * Math.SQRT2;

  const snap = makeSyntheticSnapshot(opts.ants, opts.worldCm, 11);
  const cols: AntColumns = {
    x: new Float32Array(opts.ants),
    y: new Float32Array(opts.ants),
    rot: new Float32Array(opts.ants),
    carrying: new Uint8Array(opts.ants),
    visual: new Uint8Array(opts.ants),
    flags: new Uint8Array(opts.ants),
    colony: new Uint8Array(opts.ants),
  };

  const st: SpikeStats = {
    frames: 0,
    cpuMs: [],
    frameMs: [],
    packMs: [],
    antsDrawn: 0,
    contextLost: false,
    restores: 0,
    triangles: 0,
    calls: 0,
  };
  const onLost = (e: Event): void => {
    e.preventDefault();
    st.contextLost = true;
  };
  const onRestored = (): void => {
    st.contextLost = false;
    st.restores++;
  };
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);

  const resize = (): void => {
    const w = Math.max(1, host.clientWidth);
    const h = Math.max(1, host.clientHeight);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  const ro = new ResizeObserver(resize);
  ro.observe(host);
  resize();

  // Input: left drag pans, right drag (or shift) orbits, wheel zooms; touch: one finger pans,
  // two fingers pinch to zoom and twist to rotate.
  const pointers = new Map<number, Vector2>();
  let lastPinch = 0;
  let lastAngle = 0;
  const pxPerCm = (): number =>
    pxPerCmAt(orbit, (camera.fov * Math.PI) / 180, canvas.clientHeight || 1);
  const onDown = (e: PointerEvent): void => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, new Vector2(e.clientX, e.clientY));
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()] as [Vector2, Vector2];
      lastPinch = a.distanceTo(b);
      lastAngle = Math.atan2(b.y - a.y, b.x - a.x);
    }
  };
  const onMove = (e: PointerEvent): void => {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    p.set(e.clientX, e.clientY);
    if (pointers.size === 1) {
      if (e.buttons & 2 || e.shiftKey) orbit = orbitBy(orbit, -dx, dy, lim);
      else orbit = panBy(orbit, dx, dy, pxPerCm(), lim);
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()] as [Vector2, Vector2];
      const d = a.distanceTo(b);
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      if (lastPinch > 0) orbit = zoomBy(orbit, d / lastPinch, lim);
      orbit = { ...orbit, yaw: orbit.yaw - (ang - lastAngle) };
      lastPinch = d;
      lastAngle = ang;
    }
  };
  const onUp = (e: PointerEvent): void => {
    pointers.delete(e.pointerId);
  };
  const onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    orbit = zoomBy(orbit, Math.exp(-e.deltaY * 0.0015), lim);
  };
  const onCtx = (e: Event): void => e.preventDefault();
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('contextmenu', onCtx);

  const tickMs = 100;
  let lastTick = performance.now();
  let raf = 0;
  let disposed = false;
  let lastFrame = 0;
  const frame = (now: number): void => {
    if (disposed) return;
    raf = requestAnimationFrame(frame);
    if (st.contextLost) return;
    while (now - lastTick >= tickMs) {
      snap.step();
      lastTick += tickMs;
    }
    const t0 = performance.now();
    const alpha = Math.min(1, Math.max(0, (now - lastTick) / tickMs));
    const count = interpolateAnts(snap.latest, snap.prev, alpha, cols, null, 0);
    packAnts(count, cols, inst);
    const tPack = performance.now();
    buf.needsUpdate = true;
    buf.clearUpdateRanges();
    buf.addUpdateRange(0, count * ANT_STRIDE);
    geo.instanceCount = count;
    const e = eyeOf(orbit);
    const pl = planesFor(orbit, diag);
    camera.near = pl.near;
    camera.far = pl.far;
    camera.updateProjectionMatrix();
    camera.position.set(e.x, e.y, e.z);
    camera.lookAt(orbit.tx, orbit.ty, 0);
    renderer.render(scene, camera);
    const dt = performance.now() - t0;
    st.frames++;
    st.antsDrawn = count;
    st.triangles = renderer.info.render.triangles;
    st.calls = renderer.info.render.calls;
    st.cpuMs.push(dt);
    st.packMs.push(tPack - t0);
    if (lastFrame > 0) st.frameMs.push(now - lastFrame);
    lastFrame = now;
    if (st.cpuMs.length > 600) {
      st.cpuMs.shift();
      st.packMs.shift();
      st.frameMs.shift();
    }
  };
  raf = requestAnimationFrame(frame);

  // Fetched once: a lost context answers null.
  const loseExt = renderer.getContext().getExtension('WEBGL_lose_context');
  const ext = (): WEBGL_lose_context | null => loseExt;
  return {
    canvas,
    stats: () => ({
      ...st,
      cpuMs: st.cpuMs.slice(),
      frameMs: st.frameMs.slice(),
      packMs: st.packMs.slice(),
    }),
    loseContext: () => {
      const x = ext();
      if (!x) return false;
      x.loseContext();
      return true;
    },
    restoreContext: () => {
      const x = ext();
      if (!x) return false;
      x.restoreContext();
      return true;
    },
    dispose: () => {
      disposed = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('contextmenu', onCtx);
      geo.dispose();
      plane.dispose();
      heightTex.dispose();
      overlayTex.dispose();
      renderer.dispose();
      canvas.remove();
    },
  };
}
