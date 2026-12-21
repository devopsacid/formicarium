/**
 * `Renderer3D`: the three.js view of the colony (ADR-012 section 4), a `ViewRenderer` the page can
 * swap for the 2D renderer. It reads the same snapshot frames and `terrain`, `water`, `soil` and
 * `fields` data, draws the terrain (height and feature textures, tiles with four levels of
 * detail), props, water, ants (instanced mesh or billboards or density heat by camera band), the
 * nest slice and brush previews, and never writes sim state. The 3D scene mirrors y (see
 * `camera3d.ts`), so the camera at pitch 89 degrees is the 2D camera.
 */
import { Color, Matrix4, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three';
import {
  Agg,
  HDR_FLAG_PAUSED,
  Hdr,
  PU_PER_CM,
  type FieldChunkEntry,
  type SnapshotFrame,
  type SoilReader,
  type TerrainReader,
  type WaterMessage,
  type WorldObjects,
  type FoodPile,
} from '@formicarium/protocol';
import {
  createCamera,
  fitCamera,
  lodBand,
  minZoom,
  type CameraState,
  type LodBand,
  type RectCm,
} from '@formicarium/render/camera';
import { applyCanvasTheme, currentCanvasTheme } from '@formicarium/render/canvas-theme';
import { pheromoneColor } from '@formicarium/render/field-colors';
import { colonyStyle } from '@formicarium/render/colony-palette';
import { DensityGrid } from '@formicarium/render/density';
import { NO_INSETS, freeSize, normalizeInsets, type Insets } from '@formicarium/render/insets';
import { computeAlpha, interpolateAnts, type AntColumns } from '@formicarium/render/interpolate';
import { SoilStore } from '@formicarium/render/soil-store';
import {
  blueprintStats,
  cellAtCm,
  roomAt,
  type BlueprintStats,
  type CellRect,
  type RoomColourMode,
} from '@formicarium/render/soil-geometry';
import { boxOfCorners, type RoomScreenRect } from '@formicarium/render/room-chips';
import type { BlueprintPreview } from '@formicarium/render/soil-view';
import { TerrainStore, type SurfaceInfo } from '@formicarium/render/terrain-store';
import { COLORS, type CanvasTheme } from '@formicarium/render/tokens';
import type { ViewLabels, ViewRenderer } from '@formicarium/render/view-renderer';
import { packAnts, packSliceAnts } from './ant-pack.ts';
import { MarkLayer } from './mark-layer.ts';
import { packSliceMarks, packSurfaceMarks } from './mark-pack.ts';
import {
  WORK_BADGE_PX,
  WORK_MARK_MIN_ANT_PX,
  WORK_MARK_TASKS,
  countWorkTasks,
  marksReduced,
} from '@formicarium/render/work-marks';
import type { PredatorInfo } from '@formicarium/render/predator-size';
import type { PredatorLayer } from './predator-layer.ts';
import { AntLayer } from './ant-layer.ts';
import {
  FOV_Y,
  clampOrbit,
  eyeOf,
  fitDistFor,
  fromCamera2D,
  START_PITCH,
  orbitBy,
  panBy,
  planesFor,
  pxPerCmAt,
  rayFromScreen,
  rayPlaneZ,
  rotateBy,
  tiltBy,
  toCamera2D,
  zoomAbout,
  type OrbitLimits,
  type OrbitState,
  type Ray,
} from './camera3d.ts';
import { DecorLayer } from './decor-layer.ts';
import { groundFootprint } from './footprint.ts';
import { PRESETS, antBand, defaultPreset, type AntBand, type QualityPreset } from './lod.ts';
import { NestLayer } from './nest-layer.ts';
import { OverlayStore } from './overlay.ts';
import {
  HQ_CM,
  marchHeightField,
  pickSliceCell,
  sliceCoords,
  slicePoint,
  type HeightField,
  type SliceFrame,
} from './picking.ts';
import {
  DEFAULT_AXIS_BAM,
  centreOnSlice,
  cutPlane,
  eyeSide,
  faceSlice,
  sliceFrameOf,
} from './slice.ts';
import { CELL_CM, TerrainPlanes } from './terrain-planes.ts';
import { blockColors } from './art/block-colors.ts';
import { moundViewScale } from './art/lighting.ts';
import { TerrainLayer, makeSharedUniforms } from './terrain-layer.ts';

export type FallbackReason = 'context-lost' | 'slow';

export interface Renderer3DOptions {
  worldWidthCm: number;
  worldHeightCm: number;
  /** Default: `medium`, or `low` on a coarse pointer. */
  quality?: QualityPreset;
  theme?: CanvasTheme;
  labels?: ViewLabels;
  reducedMotion?: boolean;
  /** The page should go back to 2D (ADR-012 section 4.1): context lost for 3 s, or p95 over 33 ms for 5 s on low. */
  onFallback?: (reason: FallbackReason) => void;
}

/** One nest of a war, as the 2D renderer takes it (drawn by a later lane in 3D). */
export interface WarNestView3D {
  colony: number;
  pressureQ8: number;
  nestState: number;
}

/** Numbers the e2e tests and the HUD read. */
export interface Renderer3DInfo {
  theme: CanvasTheme;
  quality: QualityPreset;
  /** Camera: target, yaw and pitch (rad), distance and px per cm at the target. */
  camera: { x: number; y: number; yaw: number; pitch: number; dist: number; zoom: number };
  band: AntBand;
  lod: LodBand;
  /** Ants drawn (surface or slice). */
  drawn: number;
  /** Tiles per grid level, and the water sheets, props and overlay chunks held. */
  tiles: number[];
  waterSheets: number;
  props: number;
  overlayChunks: number;
  viewLayer: number;
  /** three.js render info of the last frame. */
  drawCalls: number;
  triangles: number;
  textures: number;
  geometries: number;
  contextLost: boolean;
  restores: number;
  terrain: { tw: number; th: number; biomeIndex: number; objects: number } | null;
  footprint: RectCm;
  /** Work marks (nest-detail-view 3.2): state, badges drawn, the crowd rule and the counts per task. */
  work: { on: boolean; isolate: number | null; drawn: number; reduced: boolean; counts: number[] };
  /** Predators (ADR-015): hunters, bird shadow and kill marker drawn in the last frame; zeros with the flag off. */
  predators: PredatorInfo;
}

const HIT_MIN_PX = 24;
const EASE_MS = 450;
const OVERLAY_CHUNKS_PER_FRAME = 8;
const CONTEXT_GRACE_MS = 3000;
const SLOW_MS = 33;
const SLOW_WINDOW_MS = 5000;

function smooth(t: number): number {
  const c = t < 0 ? 0 : t > 1 ? 1 : t;
  return c * c * (3 - 2 * c);
}

export class Renderer3D implements ViewRenderer {
  readonly canvas: HTMLCanvasElement;
  lastRenderMs = 0;

  private readonly parent: HTMLElement;
  private readonly gl: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly cam = new PerspectiveCamera(50, 1, 1, 5000);
  private readonly options: Renderer3DOptions;
  private readonly shared = makeSharedUniforms();
  private readonly terrain: TerrainLayer;
  private readonly ants: AntLayer;
  private readonly marks: MarkLayer;
  private work = { on: false, isolate: null as number | null, badgePx: WORK_BADGE_PX };
  private workReduced = false;
  private readonly workCountsArr = new Int32Array(WORK_MARK_TASKS);
  private workCountSeq = -1;
  private workCountLayer = -1;
  private readonly nests = new NestLayer();
  private readonly decor: DecorLayer;
  private readonly store = new TerrainStore();
  private readonly soil = new SoilStore();
  private readonly overlay: OverlayStore;
  private planes: TerrainPlanes | null = null;
  /** Planes copied from a complete `terrain` send that wait for the next frame to be installed. */
  private pendingPlanes: TerrainPlanes | null = null;
  private installed = false;
  private flatWorld = false;
  private waterWire: Uint16Array | null = null;
  private waterDirty = false;
  private waterSheets = 0;
  private world: WorldObjects | null = null;
  private pileMax: number[] = [];
  private decorKey = '';
  private surfaceW: number;
  private surfaceH: number;
  private theme: CanvasTheme;
  private preset: QualityPreset;
  private labels: ViewLabels = { nest: '' };
  private climate: RoomColourMode = 'departments';
  /** Soil revision, layer and colour mode of the room layer last painted. */
  private roomPaintKey = '';
  private insets: Insets = NO_INSETS;
  private canvasW = 1;
  private canvasH = 1;
  private freeW = 1;
  private freeH = 1;
  private sizeKey = '';
  private orbit: OrbitState;
  private lim: OrbitLimits;
  private groundZ = 0;
  private ease: { from: OrbitState; to: OrbitState; t0: number } | null = null;
  private easeNow = 0;
  private viewLayer = 0;
  private savedSurface: OrbitState | null = null;
  private facedLayer = -1;
  private readonly nestAxis = new Map<number, number>();
  private selected: SliceFrame | null = null;
  private onViewChange: ((cam: CameraState) => void) | null = null;
  private lastView = { x: NaN, y: NaN, zoom: NaN, yaw: NaN, pitch: NaN };
  private cols: AntColumns = {
    x: new Float32Array(0),
    y: new Float32Array(0),
    rot: new Float32Array(0),
    carrying: new Uint8Array(0),
    visual: new Uint8Array(0),
    flags: new Uint8Array(0),
    colony: new Uint8Array(0),
  };
  private density: DensityGrid;
  private lastSeq = -1;
  private alpha = 1;
  /** Predators (ADR-015): built from a lazy chunk on the first frame that has them on. */
  private predators: PredatorLayer | null = null;
  private predatorsLoading = false;
  private readonly zAt = (x: number, y: number): number => this.groundZAt(x, y);
  /** Snapshot the density heat texture was built from (-1: none). */
  private densitySeq = -1;
  private arrivalMs = 0;
  private drawn = 0;
  private band: AntBand = 'billboard';
  private footprint: RectCm = { x0: 0, y0: 0, x1: 0, y1: 0 };
  private readonly projView = new Matrix4();
  private readonly tmp = new Vector3();
  private cursor: { radiusCm: number; sx: number; sy: number } | null = null;
  private siteMarker: { x: number; y: number } | null = null;
  private cellMarkerState: { x: number; y: number } | null = null;
  private bpPreviewState: BlueprintPreview | null = null;
  private warColonies = 0;
  private warNestViews: readonly WarNestView3D[] = [];
  private overlayColony = 0;
  private resizeObserver: ResizeObserver | null = null;
  private contextLost = false;
  private restores = 0;
  private lostTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly costs = new Float32Array(300);
  private costAt = 0;
  private costN = 0;
  private slowSince = -1;
  private fellBack = false;
  private disposed = false;
  private readonly onLost: (e: Event) => void;
  private readonly onRestored: () => void;

  constructor(parent: HTMLElement, options: Renderer3DOptions) {
    this.options = options;
    this.parent = parent;
    this.theme = options.theme ?? currentCanvasTheme();
    applyCanvasTheme(this.theme);
    this.preset = options.quality ?? defaultPreset(coarsePointer());
    this.labels = options.labels ?? { nest: '' };
    this.surfaceW = options.worldWidthCm;
    this.surfaceH = options.worldHeightCm;
    this.gl = new WebGLRenderer({
      antialias: false,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.gl.setClearColor(new Color(COLORS.background));
    this.canvas = this.gl.domElement;
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    this.canvas.style.display = 'block';
    this.canvas.dataset['renderer'] = '3d';
    parent.appendChild(this.canvas);
    try {
      this.cam.up.set(0, 0, 1);
      this.terrain = new TerrainLayer(this.shared);
      // the theme option reached only the canvas palette before: the terrain stayed dark (art lane)
      this.terrain.applyTheme(this.theme);
      this.nests.applyTheme(this.theme);
      this.terrain.setPreset(this.preset);
      this.ants = new AntLayer(this.shared);
      this.marks = new MarkLayer(this.shared);
      this.decor = new DecorLayer(options.reducedMotion === true);
      this.overlay = new OverlayStore((t) => this.overlayColor(t));
      this.scene.add(
        this.terrain.group,
        this.nests.group,
        this.ants.group,
        this.marks.group,
        this.decor.group,
      );
      this.density = new DensityGrid(this.surfaceW, this.surfaceH);
      this.syncSize(true);
      const start = fitCamera(createCamera(this.surfaceW, this.surfaceH, this.freeW, this.freeH));
      this.orbit = fromCamera2D(start, 0, START_PITCH);
      this.lim = this.limits();
      this.orbit = clampOrbit(this.orbit, this.lim);
      this.orbit = { ...this.orbit, dist: this.lim.distMax };
      this.terrain.setPropDensity(PRESETS[this.preset].propDensity);
      this.onLost = (e: Event): void => {
        e.preventDefault();
        this.contextLost = true;
        clearTimeout(this.lostTimer);
        this.lostTimer = setTimeout(() => this.fallback('context-lost'), CONTEXT_GRACE_MS);
      };
      this.onRestored = (): void => {
        this.contextLost = false;
        this.restores++;
        clearTimeout(this.lostTimer);
        this.lastSeq = -1;
      };
      this.canvas.addEventListener('webglcontextlost', this.onLost);
      this.canvas.addEventListener('webglcontextrestored', this.onRestored);
      if (typeof ResizeObserver !== 'undefined') {
        this.resizeObserver = new ResizeObserver(() => {
          this.sizeKey = '';
        });
        this.resizeObserver.observe(parent);
      }
      this.ensureFlatWorld();
    } catch (e) {
      // everything built so far goes back before the host sees the error; the layers are assigned
      // in order inside the try, so any of them can still be missing
      clearTimeout(this.lostTimer);
      this.resizeObserver?.disconnect();
      const built = this as unknown as Record<
        'terrain' | 'ants' | 'decor',
        { dispose(): void } | undefined
      >;
      const hs = this as unknown as Record<'onLost' | 'onRestored', EventListener | undefined>;
      if (hs.onLost) this.canvas.removeEventListener('webglcontextlost', hs.onLost);
      if (hs.onRestored) this.canvas.removeEventListener('webglcontextrestored', hs.onRestored);
      built.terrain?.dispose();
      built.ants?.dispose();
      this.nests.dispose();
      built.decor?.dispose();
      this.gl.dispose();
      this.canvas.remove();
      throw e;
    }
  }

  /** Create a renderer in `parent`; throws when no WebGL2 context can be made. */
  static create(parent: HTMLElement, options: Renderer3DOptions): Renderer3D {
    if (!hasWebGL2(parent.ownerDocument)) throw new Error('webgl2 unavailable');
    return new Renderer3D(parent, options);
  }

  // ------------------------------------------------------------------ size and camera

  private limits(): OrbitLimits {
    return {
      // the farthest the camera goes is the tilted start fit (never nearer than the top-down one)
      distMax: fitDistFor(START_PITCH, this.freeW, this.freeH, this.surfaceW, this.surfaceH),
      worldW: this.surfaceW,
      worldH: this.surfaceH,
    };
  }

  private syncSize(force = false): void {
    const w = Math.max(1, this.parent.clientWidth);
    const h = Math.max(1, this.parent.clientHeight);
    const dpr = Math.min(globalThis.devicePixelRatio || 1, PRESETS[this.preset].pixelRatioCap);
    const key = `${w}x${h}@${dpr}|${this.insets.left},${this.insets.top},${this.insets.right},${this.insets.bottom}`;
    if (!force && key === this.sizeKey) return;
    this.sizeKey = key;
    this.canvasW = w;
    this.canvasH = h;
    this.gl.setPixelRatio(dpr);
    this.gl.setSize(w, h, false);
    const free = freeSize(w, h, this.insets);
    this.freeW = Math.max(1, free.w);
    this.freeH = Math.max(1, free.h);
    this.cam.aspect = this.freeW / this.freeH;
    // the canvas shows the free rectangle's frustum plus the margins around it
    this.cam.setViewOffset(this.freeW, this.freeH, -this.insets.left, -this.insets.top, w, h);
    this.cam.fov = (FOV_Y * 180) / Math.PI;
    this.cam.updateProjectionMatrix();
    if (this.lim !== undefined) {
      const wasFitted = this.isFitted;
      this.lim = this.limits();
      this.orbit = clampOrbit(this.orbit, this.lim);
      if (wasFitted) this.orbit = { ...this.orbit, dist: this.lim.distMax };
    }
  }

  get camera(): CameraState {
    return toCamera2D(this.orbit, this.freeW, this.freeH, this.surfaceW, this.surfaceH);
  }

  get orbitState(): Readonly<OrbitState> {
    return this.orbit;
  }

  get viewCentre(): { x: number; y: number } {
    return { x: this.insets.left + this.freeW / 2, y: this.insets.top + this.freeH / 2 };
  }

  get currentViewLayer(): number {
    return this.viewLayer;
  }

  get isFitted(): boolean {
    return this.orbit.dist >= this.lim.distMax * 0.999;
  }

  get visibleRect(): RectCm {
    return groundFootprint(this.orbit, this.freeW, this.freeH, this.surfaceW, this.surfaceH);
  }

  get canvasRect(): RectCm {
    return this.visibleRect;
  }

  setViewListener(listener: ((cam: CameraState) => void) | null): void {
    this.onViewChange = listener;
  }

  /** Set the camera (clamped to the limits); cancels an ease in progress. */
  setOrbit(o: OrbitState): void {
    this.ease = null;
    this.orbit = clampOrbit(o, this.lim);
  }

  private pxPerCm(): number {
    return pxPerCmAt(this.orbit, FOV_Y, this.freeH);
  }

  panByPx(dx: number, dy: number): void {
    this.setOrbit(panBy(this.orbit, dx, dy, this.pxPerCm(), this.lim));
  }

  zoomAbout(factor: number, sx: number, sy: number): void {
    this.setOrbit(
      zoomAbout(
        this.orbit,
        factor,
        sx - this.insets.left,
        sy - this.insets.top,
        this.freeW,
        this.freeH,
        this.lim,
      ),
    );
  }

  /** Turn the view about the target (Q and E, a twist of two fingers). */
  rotateBy(radians: number): void {
    this.setOrbit(rotateBy(this.orbit, radians));
  }

  /** Tilt (R and F, two fingers dragged together): `dyPx` negative raises the pitch. */
  tiltBy(dyPx: number): void {
    this.setOrbit(tiltBy(this.orbit, dyPx, this.lim));
  }

  /** Right-drag orbit: px of pointer movement. */
  orbitByPx(dx: number, dy: number): void {
    this.setOrbit(orbitBy(this.orbit, -dx, dy, this.lim));
  }

  /** Back to the whole world, tilted to the start pitch and centred (Home). */
  resetView(): void {
    const o = fromCamera2D(
      fitCamera(createCamera(this.surfaceW, this.surfaceH, this.freeW, this.freeH)),
      0,
      START_PITCH,
    );
    this.setOrbit({ ...o, dist: this.lim.distMax });
  }

  fitContent(): void {
    this.resetView();
  }

  /**
   * Centre the view on a point of the viewed layer. On the surface that is the ground point; in a
   * nest it is a section point (`xCm` along the slice, `yCm` down from the ground line), brought to
   * the middle of the view with the slice still facing the camera (the ground-plane pivot moves
   * past the slice). The camera eases there.
   */
  lookAt(xCm: number, yCm: number): void {
    const f = this.selected;
    if (this.viewLayer === 0 || f === null) {
      this.setOrbit({ ...this.orbit, tx: xCm, ty: yCm });
      return;
    }
    this.startEase(
      centreOnSlice(this.ease?.to ?? this.orbit, f, xCm, yCm, (x, y) => this.groundZAt(x, y)),
    );
  }

  setZoom(zoom: number): void {
    this.setOrbit({ ...this.orbit, dist: this.freeH / (2 * Math.tan(FOV_Y / 2) * zoom) });
  }

  /** Take over a 2D camera (the toggle): centre and zoom carry, pitch is the tilted start pitch unless given. */
  adoptCamera(cam: CameraState, yaw = 0, pitch?: number): void {
    // a 2D camera that shows the whole world becomes the tilted whole-world view
    if (pitch === undefined && yaw === 0 && cam.zoom <= minZoom(cam) * 1.0001) {
      this.resetView();
      return;
    }
    this.setOrbit(fromCamera2D({ ...cam, viewH: this.freeH }, yaw, pitch ?? START_PITCH));
  }

  setViewInsets(insets: { left?: number; right?: number; top?: number; bottom?: number }): void {
    this.insets = normalizeInsets(insets);
    this.sizeKey = '';
  }

  /** Ground point (cm) under a canvas point: the height field where there is one, else the target's plane. */
  screenToWorld(sx: number, sy: number): { x: number; y: number } {
    const r = this.rayAt(sx, sy);
    if (this.viewLayer !== 0 && this.selected !== null) {
      const c = sliceCoords(r, this.selected);
      if (c !== null) return c;
    }
    const hit = this.groundHit(r);
    return hit === null ? { x: this.orbit.tx, y: this.orbit.ty } : { x: hit.x, y: hit.y };
  }

  /** World ray (z relative to the lowest terrain cell) through a canvas point. */
  rayAt(sx: number, sy: number): Ray {
    const r = rayFromScreen(
      this.orbit,
      FOV_Y,
      this.freeW,
      this.freeH,
      sx - this.insets.left,
      sy - this.insets.top,
    );
    r.oz += this.groundZ;
    return r;
  }

  private heightField(): HeightField | null {
    const p = this.planes;
    if (p === null || !this.installed) return null;
    return { tw: p.tw, th: p.th, cellCm: CELL_CM, heightHq: p.heightHq, baseCm: p.minHq * HQ_CM };
  }

  private groundHit(r: Ray): { x: number; y: number; z: number } | null {
    const hf = this.heightField();
    if (hf !== null) return marchHeightField(r, hf, this.surfaceW, this.surfaceH);
    const p = rayPlaneZ(r, this.groundZ);
    return p === null ? null : { x: p.x, y: p.y, z: this.groundZ };
  }

  /** Terrain z (scene units: cm above the lowest cell) at a world point. */
  groundZAt(x: number, y: number): number {
    const p = this.planes;
    if (p === null || !this.installed) return 0;
    const tx = Math.min(p.tw - 1, Math.max(0, Math.floor(x / CELL_CM)));
    const ty = Math.min(p.th - 1, Math.max(0, Math.floor(y / CELL_CM)));
    return p.zAt(tx, ty);
  }

  /** Canvas px of a world point (cm, z = terrain), or null behind the camera. */
  worldToScreen(x: number, y: number, z = this.groundZAt(x, y)): { x: number; y: number } | null {
    const v = this.tmp.set(x, -y, z).project(this.cam);
    if (v.z > 1 || v.z < -1) return null;
    return { x: (v.x * 0.5 + 0.5) * this.canvasW, y: (-v.y * 0.5 + 0.5) * this.canvasH };
  }

  // ------------------------------------------------------------------ layers

  setViewLayer(layer: number): void {
    if (layer === this.viewLayer) return;
    this.densitySeq = -1;
    if (this.viewLayer === 0) this.savedSurface = this.orbit;
    this.viewLayer = layer;
    this.selected = null;
    this.facedLayer = -1;
    if (layer === 0) {
      this.nests.show(null, null);
      this.terrain.setClip(null);
      if (this.savedSurface !== null) this.startEase(this.savedSurface);
    }
    this.refreshNests();
  }

  /** Default east; the wire carries no axis yet (ADR-006 section 2), so a page that knows it can say. */
  setNestAxis(layer: number, axisBam: number): void {
    this.nestAxis.set(layer, axisBam);
    this.refreshNests();
  }

  private nestFrameOf(layer: number): SliceFrame | null {
    const w = this.world;
    const nest = w?.nests?.find((n) => n.layer === layer);
    if (w === null || nest === undefined) return null;
    const e = w.entrances[nest.entrance];
    if (e === undefined) return null;
    const m = this.soil.mirror(layer);
    const sw = m?.sectionW ?? Math.round(nest.widthPu / PU_PER_CM);
    const sd = m?.sectionD ?? Math.round(nest.heightPu / PU_PER_CM);
    if (sw <= 0 || sd <= 0) return null;
    const ax = e.x / PU_PER_CM;
    const ay = e.y / PU_PER_CM;
    return sliceFrameOf(
      ax,
      ay,
      this.nestAxis.get(layer) ?? DEFAULT_AXIS_BAM,
      sw,
      sd,
      this.groundZAt(ax, ay),
    );
  }

  private refreshNests(): void {
    const w = this.world;
    const frames: SliceFrame[] = [];
    for (const n of w?.nests ?? []) {
      if (n.layer === this.viewLayer) continue;
      const m = this.soil.mirror(n.layer);
      if (m === undefined) continue;
      const f = this.nestFrameOf(n.layer);
      if (f !== null) frames.push(f);
    }
    this.nests.setOutlines(frames);
    if (this.viewLayer === 0) return;
    const f = this.nestFrameOf(this.viewLayer);
    this.selected = f;
    const m = this.soil.mirror(this.viewLayer);
    if (f === null || m === undefined) {
      this.nests.show(null, null);
      return;
    }
    this.nests.ensure(this.viewLayer, m.wa, m.ha);
    this.nests.show(this.viewLayer, f);
    if (this.facedLayer !== this.viewLayer) {
      this.facedLayer = this.viewLayer;
      const e = eyeOf(this.orbit);
      this.startEase(faceSlice(f, eyeSide(f, e.x, e.y), this.freeW, this.freeH));
    }
  }

  private startEase(to: OrbitState): void {
    const c = clampOrbit(to, { ...this.lim, distMax: Math.max(this.lim.distMax, to.dist) });
    if (this.options.reducedMotion === true) {
      this.ease = null;
      this.orbit = c;
      return;
    }
    this.ease = { from: this.orbit, to: c, t0: this.easeNow };
  }

  layerAtPoint(sx: number, sy: number): number | null {
    const w = this.world;
    if (w === null) return null;
    const near = (x: number, y: number, z: number): boolean => {
      const s = this.worldToScreen(x, y, z);
      return s !== null && Math.hypot(s.x - sx, s.y - sy) <= HIT_MIN_PX;
    };
    if (this.viewLayer === 0) {
      for (const n of w.nests ?? []) {
        const e = w.entrances[n.entrance];
        if (
          e !== undefined &&
          e.layer === 0 &&
          near(e.x / PU_PER_CM, e.y / PU_PER_CM, this.groundZAt(e.x / PU_PER_CM, e.y / PU_PER_CM))
        )
          return n.layer;
      }
      return null;
    }
    const f = this.selected;
    return f !== null && near(f.ax, f.ay, f.groundZ) ? 0 : null;
  }

  // ------------------------------------------------------------------ data

  setWorld(world: WorldObjects): void {
    const w = world.widthPu / PU_PER_CM;
    const h = world.heightPu / PU_PER_CM;
    this.world = world;
    if (w !== this.surfaceW || h !== this.surfaceH) {
      this.surfaceW = w;
      this.surfaceH = h;
      this.density = new DensityGrid(w, h);
      this.densitySeq = -1;
      this.lim = this.limits();
      this.orbit = clampOrbit(this.orbit, this.lim);
      if (this.flatWorld) this.ensureFlatWorld(true);
    }
    while (this.pileMax.length < world.piles.length) this.pileMax.push(0);
    world.piles.forEach((p, i) => {
      this.pileMax[i] = Math.max(this.pileMax[i] as number, p.amount, p.capUg ?? 0);
    });
    this.decorKey = '';
    this.refreshNests();
  }

  /** A world with no biome still needs ground: a flat BARE plane of the world's size. */
  private ensureFlatWorld(force = false): void {
    if (this.store.ready && !this.flatWorld) return;
    if (this.installed && !this.flatWorld && !force) return;
    const tw = Math.min(2048, Math.max(2, Math.ceil(this.surfaceW / CELL_CM)));
    const th = Math.min(2048, Math.max(2, Math.ceil(this.surfaceH / CELL_CM)));
    const planes = new TerrainPlanes(tw, th, Math.ceil(tw / 8), Math.ceil(th / 8));
    planes.heightHq.fill(0);
    planes.feature.fill(0);
    planes.finish();
    this.planes = planes;
    this.flatWorld = true;
    this.pendingPlanes = planes;
  }

  setSoil(soil: SoilReader): void {
    const updates = this.soil.apply(soil);
    const m = this.soil.mirror(soil.layer);
    if (m !== undefined) this.nests.ensure(soil.layer, m.wa, m.ha);
    for (const u of updates) this.nests.write(u);
    this.refreshNests();
  }

  setTerrain(reader: TerrainReader): void {
    this.store.apply(reader);
    // the planes read the store's arrays: nothing is copied (ADR-012 addendum "R3D-POLISH")
    const v = this.store.planes;
    if (v === null) return;
    if (this.planes === null || this.flatWorld || !this.planes.isOver(v)) {
      this.planes = TerrainPlanes.over(v);
      this.flatWorld = false;
      this.installed = false;
    }
    this.pendingPlanes = this.planes;
  }

  surfaceAt(xCm: number, yCm: number): SurfaceInfo | null {
    return this.store.surfaceAt(xCm, yCm);
  }

  setWater(water: WaterMessage): void {
    this.store.applyWater(water);
    if (this.waterWire === null || this.waterWire.length !== water.depthHq.length)
      this.waterWire = new Uint16Array(water.depthHq.length);
    this.waterWire.set(water.depthHq);
    this.waterDirty = true;
  }

  applyFields(entries: readonly FieldChunkEntry[]): void {
    this.overlay.apply(entries);
  }

  setOverlayTypes(types: readonly number[]): void {
    this.overlay.setVisibleTypes(types);
  }

  setOverlayColony(colony: number): void {
    if (colony === this.overlayColony) return;
    this.overlayColony = colony;
    this.overlay.setColony(colony);
  }

  private overlayColor(type: number): number {
    // in a war the Home field is the territory of the viewed colony
    if (this.warColonies > 0 && type === 1) return colonyStyle(this.overlayColony).tint;
    return pheromoneColor(type);
  }

  setWar(colonies: number): void {
    this.warColonies = Math.max(0, Math.min(4, Math.trunc(colonies) || 0));
    this.ants.setWar(this.warColonies);
  }

  setWarNests(nests: readonly WarNestView3D[]): void {
    this.warNestViews = nests;
  }

  /** Store gauges are a 2D nest-view element; the 3D slice ignores them. */
  setNestStores(): void {}

  setTheme(theme: CanvasTheme): void {
    this.theme = theme;
    this.densitySeq = -1;
    applyCanvasTheme(theme);
    this.gl.setClearColor(new Color(COLORS.background));
    this.terrain.applyTheme(theme);
    this.ants.applyTheme(theme);
    this.nests.applyTheme(theme);
    this.decor.applyTheme();
    this.predators?.applyTheme(theme);
    this.overlay.retint((t) => this.overlayColor(t));
    this.decorKey = '';
  }

  /**
   * Work marks (nest-detail-view 3.2): `on` draws a badge above each worker of the nest slice (and of
   * the surface when it is close enough); `isolate` (a task id) shows that task only and, on the
   * slice, dims the other workers. `badgePx` is 11 (12 on touch).
   */
  setWorkMarks(opts: { on: boolean; isolate: number | null; badgePx?: number }): void {
    this.work.on = opts.on;
    this.work.isolate = opts.isolate;
    this.work.badgePx = opts.badgePx ?? WORK_BADGE_PX;
    this.ants.setIsolate(opts.on ? opts.isolate : null);
  }

  /** Live workers of the viewed layer per task (9 entries, updated with each snapshot). Do not modify. */
  get workCounts(): Int32Array {
    return this.workCountsArr;
  }

  /** True while the crowd rule hides the badges (more than 400 ants on screen, nothing isolated). */
  get workMarksReduced(): boolean {
    return this.workReduced;
  }

  setClimateMode(mode: RoomColourMode): void {
    this.climate = mode;
    for (const u of this.soil.setTint(mode === 'departments')) this.nests.write(u);
  }

  /** Repaint the room layer of the slice when the soil, the layer or the room colour changed. */
  private syncRoomLayer(): void {
    const layer = this.viewLayer;
    if (layer === 0 || this.nests.shown !== layer) return;
    const key = `${this.soil.revision}|${layer}|${this.climate}|${this.nests.shown}`;
    if (key === this.roomPaintKey) return;
    const m = this.soil.mirror(layer);
    if (m === undefined) return;
    this.roomPaintKey = key;
    this.nests.paintRooms(layer, m, this.climate);
  }

  /**
   * The rooms of the viewed nest as boxes on the canvas: each room's four corners on the slice
   * plane projected, with their bounding box. Empty when the slice faces away from the camera by
   * more than 60 degrees (text on a grazing plane misleads).
   */
  roomRects(): RoomScreenRect[] {
    const f = this.selected;
    if (this.viewLayer === 0 || f === null || this.nests.shown !== this.viewLayer) return [];
    const c = slicePoint(f, f.sectionW / 2, f.sectionD / 2);
    const nx = -f.dirY;
    const ny = f.dirX;
    // plane normal in scene axes (x, -y, z) against the direction to the eye
    const ex = this.cam.position.x - c.x;
    const ey = this.cam.position.y + c.y;
    const ez = this.cam.position.z - c.z;
    const cos = Math.abs(ex * nx + ey * -ny) / (Math.hypot(ex, ey, ez) || 1);
    if (cos < 0.5) return [];
    const out: RoomScreenRect[] = [];
    for (const room of this.soil.rooms(this.viewLayer)) {
      const pts: { x: number; y: number }[] = [];
      for (const [sx, sy] of [
        [room.x0, room.y0],
        [room.x1, room.y0],
        [room.x1, room.y1],
        [room.x0, room.y1],
      ] as const) {
        const p = slicePoint(f, sx, sy);
        const s = this.worldToScreen(p.x, p.y, p.z);
        if (s !== null) pts.push(s);
      }
      if (pts.length < 4) continue;
      const box = boxOfCorners(pts);
      if (box === null) continue;
      out.push({ id: room.id, tag: room.tag, flags: room.flags, cells: room.cells, ...box });
    }
    return out;
  }

  setLabels(labels: ViewLabels): void {
    this.labels = labels;
  }

  setQuality(preset: QualityPreset): void {
    if (preset === this.preset) return;
    this.preset = preset;
    this.terrain.setPropDensity(PRESETS[preset].propDensity);
    this.terrain.setPreset(preset);
    this.sizeKey = '';
    this.slowSince = -1;
  }

  get quality(): QualityPreset {
    return this.preset;
  }

  addStrokePreview(pointsPu: Int32Array, radiusCm: number, type: number): void {
    this.decor.previews.add(pointsPu, radiusCm, this.overlayColor(type), type, performance.now());
  }

  ackStrokePreview(tick: number): void {
    this.decor.previews.ack(tick);
  }

  rejectStrokePreview(): void {
    this.decor.previews.reject();
  }

  fieldsApplied(tick: number): void {
    this.decor.previews.fieldsArrived(tick, performance.now());
  }

  setCursorRing(radiusCm: number | null, sx = 0, sy = 0): void {
    this.cursor = radiusCm === null ? null : { radiusCm, sx, sy };
  }

  setBlueprintPreview(p: BlueprintPreview | null): void {
    this.bpPreviewState = p;
  }

  setCellMarker(cell: { x: number; y: number } | null): void {
    this.cellMarkerState = cell;
  }

  setSiteMarker(pt: { x: number; y: number } | null): void {
    this.siteMarker = pt;
  }

  // ------------------------------------------------------------------ nest cells (the 2D renderer's API)

  get soilSection(): { w: number; d: number } | null {
    const m = this.viewLayer === 0 ? undefined : this.soil.mirror(this.viewLayer);
    return m === undefined ? null : { w: m.sectionW, d: m.sectionD };
  }

  /** The section cell under a canvas point of the selected nest's slice, or null. */
  screenToCell(sx: number, sy: number, clamp = false): { x: number; y: number } | null {
    const f = this.selected;
    if (this.viewLayer === 0 || f === null) return null;
    const r = this.rayAt(sx, sy);
    if (!clamp) return pickSliceCell(r, f);
    const c = sliceCoords(r, f);
    if (c === null) return null;
    return cellAtCm(
      f.sectionW,
      f.sectionD,
      Math.min(f.sectionW - 0.5, Math.max(0.5, c.x)),
      Math.min(f.sectionD - 0.5, Math.max(-31.5, c.y)),
    );
  }

  cellOfNestPoint(xCm: number, yCm: number, clamp = false): { x: number; y: number } | null {
    const m = this.viewLayer === 0 ? undefined : this.soil.mirror(this.viewLayer);
    if (m === undefined) return null;
    if (!clamp) return cellAtCm(m.sectionW, m.sectionD, xCm, yCm);
    return cellAtCm(
      m.sectionW,
      m.sectionD,
      Math.min(m.sectionW - 0.5, Math.max(0.5, xCm)),
      Math.min(m.sectionD - 0.5, Math.max(-31.5, yCm)),
    );
  }

  cellToScreen(x: number, y: number): { x: number; y: number } {
    const f = this.selected;
    if (f === null) return { x: 0, y: 0 };
    const px = f.ax + (x + 0.5) * f.dirX;
    const py = f.ay + (x + 0.5) * f.dirY;
    return this.worldToScreen(px, py, f.groundZ - (y + 0.5)) ?? { x: 0, y: 0 };
  }

  soilCellAt(x: number, y: number): { soil: number; mark: number } | null {
    const m = this.soil.mirror(this.viewLayer);
    if (m === undefined) return null;
    const ry = y + 32;
    if (x < 0 || x >= m.wa || ry < 0 || ry >= m.ha) return null;
    return { soil: m.soil[ry * m.wa + x] as number, mark: m.mark[ry * m.wa + x] as number };
  }

  blueprintStats(rect: CellRect): BlueprintStats | null {
    const m = this.soil.mirror(this.viewLayer);
    return m === undefined ? null : blueprintStats(m, rect);
  }

  roomAtCell(x: number, y: number): ReturnType<typeof roomAt> {
    return roomAt(this.soil.rooms(this.viewLayer), x, y);
  }

  // ------------------------------------------------------------------ frame

  render(frame: SnapshotFrame | null, nowMs: number): void {
    if (this.disposed) return;
    const t0 = performance.now();
    if (this.contextLost) {
      this.lastRenderMs = 0;
      return;
    }
    this.syncSize();
    this.easeNow = nowMs;
    this.stepEase(nowMs);
    this.installPending();
    this.flushData();
    this.syncRoomLayer();
    const gz = this.groundZAt(this.orbit.tx, this.orbit.ty);
    this.groundZ = gz;
    this.placeCamera();
    this.footprint = this.visibleRect;
    this.updateClip();
    this.updateTerrain();
    this.updateAnts(frame, nowMs);
    this.updatePredators(frame);
    this.updateDecor(nowMs);
    this.fireViewListener();
    this.gl.render(this.scene, this.cam);
    this.lastRenderMs = performance.now() - t0;
    this.watchCost(this.lastRenderMs, nowMs);
  }

  private stepEase(nowMs: number): void {
    const e = this.ease;
    if (e === null) return;
    const t = smooth((nowMs - e.t0) / EASE_MS);
    const a = e.from;
    const b = e.to;
    let dyaw = b.yaw - a.yaw;
    dyaw -= Math.PI * 2 * Math.round(dyaw / (Math.PI * 2));
    this.orbit = {
      tx: a.tx + (b.tx - a.tx) * t,
      ty: a.ty + (b.ty - a.ty) * t,
      yaw: a.yaw + dyaw * t,
      pitch: a.pitch + (b.pitch - a.pitch) * t,
      dist: a.dist + (b.dist - a.dist) * t,
    };
    if (t >= 1) {
      this.orbit = b;
      this.ease = null;
    }
  }

  private installPending(): void {
    const p = this.pendingPlanes;
    if (p === null) return;
    this.pendingPlanes = null;
    if (!this.flatWorld) p.finish();
    this.terrain.setBiome(this.store.info?.biomeIndex ?? 0);
    this.terrain.setCoverOn(!this.flatWorld);
    this.terrain.setPlanes(p);
    this.installed = true;
    if (!this.flatWorld) this.terrain.setObjects(this.store.objects);
    this.terrain.setPropDensity(PRESETS[this.preset].propDensity);
    if (this.waterWire !== null) this.waterDirty = true;
    this.decorKey = '';
    this.refreshNests();
  }

  private flushData(): void {
    if (this.waterDirty && this.installed && this.waterWire !== null && this.planes !== null) {
      this.waterDirty = false;
      if (this.waterWire.length === this.planes.ew * this.planes.eh && !this.flatWorld)
        this.waterSheets = this.terrain.setWater(this.waterWire);
    }
    this.overlay.flush(OVERLAY_CHUNKS_PER_FRAME, (cx, cy, rgba) =>
      this.terrain.writeOverlayChunk(cx, cy, rgba),
    );
  }

  private placeCamera(): void {
    const o = this.orbit;
    const e = eyeOf(o);
    const pl = planesFor(o, Math.hypot(this.surfaceW, this.surfaceH));
    this.cam.near = pl.near;
    this.cam.far = pl.far;
    this.cam.position.set(e.x, -e.y, e.z + this.groundZ);
    this.cam.lookAt(o.tx, -o.ty, this.groundZ);
    this.cam.updateProjectionMatrix();
    this.cam.updateMatrixWorld(true);
    this.projView.multiplyMatrices(this.cam.projectionMatrix, this.cam.matrixWorldInverse);
  }

  private updateClip(): void {
    const f = this.selected;
    if (this.viewLayer === 0 || f === null) {
      this.terrain.setClip(null);
      return;
    }
    const e = eyeOf(this.orbit);
    this.terrain.setClip(cutPlane(f, eyeSide(f, e.x, e.y)));
  }

  private updateTerrain(): void {
    const e = eyeOf(this.orbit);
    this.terrain.updateTiles(this.projView, { x: e.x, y: e.y, z: e.z }, this.preset);
    this.terrain.setCoverZoom(this.pxPerCm());
  }

  private ensureCols(cap: number): void {
    if (this.cols.x.length >= cap) return;
    this.cols = {
      x: new Float32Array(cap),
      y: new Float32Array(cap),
      rot: new Float32Array(cap),
      carrying: new Uint8Array(cap),
      visual: new Uint8Array(cap),
      flags: new Uint8Array(cap),
      colony: new Uint8Array(cap),
    };
    this.ants.ensureCapacity(cap);
    this.marks.ensureCapacity(cap);
  }

  /**
   * Predators (ADR-015 section 9). With the run's flag off, or in a layout-5 slot, nothing is
   * created and nothing is drawn; the first frame with the flag on loads the layer's chunk.
   */
  private updatePredators(frame: SnapshotFrame | null): void {
    const layer = this.predators;
    if (layer !== null) {
      if (frame === null) layer.update(null, null, 1, this.zAt, 1, true, false);
      else
        layer.update(
          frame.latest,
          frame.prev,
          this.alpha,
          this.zAt,
          this.pxPerCm(),
          this.options.reducedMotion === true,
          this.viewLayer === 0,
        );
      return;
    }
    if (
      frame === null ||
      this.predatorsLoading ||
      frame.latest.animals === undefined ||
      ((frame.latest.aggregates[Agg.PRED_ENABLED] as number) & 1) === 0
    )
      return;
    this.predatorsLoading = true;
    void import('./predator-layer.ts')
      .then(({ PredatorLayer: Layer }) => {
        if (this.disposed) return;
        this.predators = new Layer(this.theme);
        this.scene.add(this.predators.group);
      })
      .catch(() => {});
  }

  private updateAnts(frame: SnapshotFrame | null, nowMs: number): void {
    this.marks.hide();
    this.workReduced = false;
    if (frame === null) {
      this.ants.showSurface(0, 'billboard', 1);
      this.drawn = 0;
      return;
    }
    if (frame.seq !== this.workCountSeq || this.viewLayer !== this.workCountLayer) {
      this.workCountSeq = frame.seq;
      this.workCountLayer = this.viewLayer;
      countWorkTasks(frame.latest, this.viewLayer, this.workCountsArr);
    }
    if (frame.seq !== this.lastSeq) {
      this.lastSeq = frame.seq;
      this.arrivalMs = nowMs;
    }
    const h = frame.latest.header;
    const alpha = computeAlpha(
      nowMs,
      this.arrivalMs,
      h[Hdr.SPEED] as number,
      ((h[Hdr.FLAGS] as number) & HDR_FLAG_PAUSED) !== 0,
    );
    this.alpha = alpha;
    this.ensureCols(frame.latest.capacity);
    const pxPerCm = this.pxPerCm();
    // an ant never draws shorter than about 3 px
    const scale = Math.max(1, 3 / (pxPerCm * 0.5));
    if (this.viewLayer !== 0) {
      const f = this.selected;
      const n = interpolateAnts(frame.latest, frame.prev, alpha, this.cols, null, this.viewLayer);
      if (f === null) {
        this.ants.showSlice(0, scale, { x: 1, y: 0 }, { x: 0, y: 1 });
        this.drawn = 0;
        return;
      }
      const k = packSliceAnts(
        Math.min(n, this.ants.sliceCapacity),
        this.cols,
        f,
        this.ants.sliceInst,
      );
      this.ants.showSlice(
        k,
        Math.max(1, 6 / (pxPerCm * 0.5)),
        { x: f.dirX, y: f.dirY },
        { x: -f.dirY, y: f.dirX },
      );
      this.drawn = k;
      this.band = 'billboard';
      this.updateMarks(k, f);
      return;
    }
    const fp = this.footprint;
    const band0 = lodBand(pxPerCm);
    // the density heat only changes with a new snapshot: between ticks it is reused as it is
    if (band0 === 'far' && this.band === 'density' && this.densitySeq === frame.seq) return;
    // the far band counts the whole world (the density heat); closer bands only the footprint
    const rect =
      band0 === 'far' ? null : { x0: fp.x0 - 1, y0: fp.y0 - 1, x1: fp.x1 + 1, y1: fp.y1 + 1 };
    const n = interpolateAnts(frame.latest, frame.prev, alpha, this.cols, rect, 0);
    const band = antBand(pxPerCm, this.preset, n);
    this.band = band;
    this.densitySeq = band === 'density' ? frame.seq : -1;
    if (band === 'density') {
      const g = this.density;
      g.clear();
      this.xyScratch(n);
      g.accumulate(this.xy, n);
      g.toRgba(COLORS.density, Math.max(1.5, g.cellCm * g.cellCm * 0.1));
      this.terrain.setDensity(g.cols, g.rows, g.rgba);
      this.terrain.densityOn(true, true);
      this.ants.showSurface(0, 'density', scale);
      this.drawn = n;
      return;
    }
    this.terrain.densityOn(false, false);
    const k = packAnts(n, this.cols, this.ants.inst, this.terrain.antShade);
    this.ants.showSurface(k, band, scale);
    this.drawn = k;
    this.updateMarks(k, null);
  }

  /** Pack and show the work marks of the `k` ants just packed: on the slice `f`, or on the terrain. */
  private updateMarks(k: number, f: SliceFrame | null): void {
    const w = this.work;
    if (!w.on) return;
    const px = this.pxPerCm();
    if (f === null && 0.5 * px < WORK_MARK_MIN_ANT_PX) return; // the surface ant is a dot
    const reduced = marksReduced(k);
    this.workReduced = reduced && w.isolate === null;
    this.marks.setScreen(this.canvasW, this.canvasH, w.badgePx);
    if (f !== null) {
      const c = packSliceMarks(k, this.cols, f, w.isolate, reduced, this.marks.inst);
      this.marks.showSlice(c, { x: -f.dirY, y: f.dirX });
    } else {
      const c = packSurfaceMarks(k, this.cols, w.isolate, reduced, this.marks.inst);
      this.marks.showSurface(c);
    }
  }

  private xy = new Float32Array(0);
  private xyScratch(n: number): void {
    if (this.xy.length < n * 2) this.xy = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      this.xy[2 * i] = this.cols.x[i] as number;
      this.xy[2 * i + 1] = this.cols.y[i] as number;
    }
  }

  private updateDecor(nowMs: number): void {
    const w = this.world;
    const pxPerCm = this.pxPerCm();
    const biome = this.store.info?.biomeIndex ?? 0;
    const key = `${Math.round(Math.log2(Math.max(pxPerCm, 1e-3)) * 4)}|${w === null ? 0 : w.piles.length}|${w === null ? 0 : w.entrances.length}|${biome}`;
    if (w !== null && key !== this.decorKey) {
      this.decorKey = key;
      this.decor.setMoundLook(blockColors(this.theme, biome).soilSub, moundViewScale(biome));
      this.decor.setWorld(
        w,
        (x, y) => this.groundZAt(x, y),
        pxPerCm,
        (p: FoodPile, i: number) => {
          const max = this.pileMax[i] ?? 0;
          return max > 0 ? Math.min(1, p.amount / max) : 1;
        },
      );
      this.terrain.setPileShade(this.decor.pileShade, this.decor.pileShadeCount);
    }
    this.decor.drawPreviews(nowMs, (x, y) => this.groundZAt(x, y));
    this.decor.setSliceMarks(
      this.viewLayer !== 0 ? this.selected : null,
      this.bpPreviewState,
      this.cellMarkerState,
      pxPerCm,
    );
    const c = this.cursor;
    if (c === null) this.decor.setCursor(null, 0);
    else {
      const g = this.groundHit(this.rayAt(c.sx, c.sy));
      this.decor.setCursor(g === null ? null : g, c.radiusCm);
    }
    const s = this.siteMarker;
    this.decor.setSite(s === null ? null : { x: s.x, y: s.y, z: this.groundZAt(s.x, s.y) });
  }

  private fireViewListener(): void {
    const o = this.orbit;
    const v = this.lastView;
    const zoom = this.pxPerCm();
    if (v.x !== o.tx || v.y !== o.ty || v.zoom !== zoom || v.yaw !== o.yaw || v.pitch !== o.pitch) {
      this.lastView = { x: o.tx, y: o.ty, zoom, yaw: o.yaw, pitch: o.pitch };
      this.onViewChange?.(this.camera);
    }
  }

  // ------------------------------------------------------------------ fallback watch

  private watchCost(ms: number, nowMs: number): void {
    this.costs[this.costAt] = ms;
    this.costAt = (this.costAt + 1) % this.costs.length;
    if (this.costN < this.costs.length) this.costN++;
    if (this.preset !== 'low' || this.fellBack) return;
    if (this.costN < 60) return;
    // p95 of the window, computed on a scratch copy sorted in place (no allocation)
    const s = this.costScratch;
    s.set(this.costs.subarray(0, this.costN));
    const view = s.subarray(0, this.costN);
    view.sort();
    const p95 = view[Math.floor(this.costN * 0.95)] as number;
    if (p95 > SLOW_MS) {
      if (this.slowSince < 0) this.slowSince = nowMs;
      else if (nowMs - this.slowSince >= SLOW_WINDOW_MS) this.fallback('slow');
    } else this.slowSince = -1;
  }
  private readonly costScratch = new Float32Array(300);

  private fallback(reason: FallbackReason): void {
    if (this.fellBack) return;
    this.fellBack = true;
    this.options.onFallback?.(reason);
  }

  // ------------------------------------------------------------------ test and HUD hooks

  get info(): Renderer3DInfo {
    const r = this.gl.info;
    const o = this.orbit;
    return {
      theme: this.theme,
      quality: this.preset,
      camera: { x: o.tx, y: o.ty, yaw: o.yaw, pitch: o.pitch, dist: o.dist, zoom: this.pxPerCm() },
      band: this.band,
      lod: lodBand(this.pxPerCm()),
      drawn: this.drawn,
      tiles: this.terrain.tileCounts,
      waterSheets: this.waterSheets,
      props: this.terrain.propCount,
      overlayChunks: this.overlay.chunkCount,
      viewLayer: this.viewLayer,
      drawCalls: r.render.calls,
      triangles: r.render.triangles,
      textures: r.memory.textures,
      geometries: r.memory.geometries,
      contextLost: this.contextLost,
      restores: this.restores,
      terrain:
        this.store.info === null || this.flatWorld
          ? null
          : {
              tw: this.store.info.tw,
              th: this.store.info.th,
              biomeIndex: this.store.info.biomeIndex,
              objects: this.store.info.objects,
            },
      footprint: this.footprint,
      predators:
        this.predators === null
          ? { hunters: 0, shadow: false, kill: false }
          : { ...this.predators.drawn },
      work: {
        on: this.work.on,
        isolate: this.work.isolate,
        drawn: this.marks.drawn,
        reduced: this.workReduced,
        counts: Array.from(this.workCountsArr),
      },
    };
  }

  /** `WEBGL_lose_context` handle for the tests (fetched once: a lost context answers null). */
  private loseExt: WEBGL_lose_context | null | undefined;
  loseContext(): boolean {
    this.loseExt ??= this.gl.getContext().getExtension('WEBGL_lose_context');
    this.loseExt?.loseContext();
    return this.loseExt !== null && this.loseExt !== undefined;
  }
  restoreContext(): boolean {
    this.loseExt?.restoreContext();
    return this.loseExt !== null && this.loseExt !== undefined;
  }

  get ready(): boolean {
    return this.installed;
  }

  get labelsSet(): ViewLabels {
    return this.labels;
  }

  get climateMode(): RoomColourMode {
    return this.climate;
  }

  get warNests(): readonly WarNestView3D[] {
    return this.warNestViews;
  }

  /** The blueprint rectangle and inspected cell the page asked to show (drawn by a later lane). */
  get blueprintPreview(): BlueprintPreview | null {
    return this.bpPreviewState;
  }

  get cellMarker(): { x: number; y: number } | null {
    return this.cellMarkerState;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    clearTimeout(this.lostTimer);
    this.resizeObserver?.disconnect();
    this.canvas.removeEventListener('webglcontextlost', this.onLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onRestored);
    this.terrain.dispose();
    this.ants.dispose();
    this.marks.dispose();
    this.nests.dispose();
    this.decor.dispose();
    this.predators?.dispose();
    this.predators = null;
    this.gl.dispose();
    this.canvas.remove();
  }
}

function coarsePointer(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
}

/** Whether a WebGL2 context can be created (probed only when the user picks 3D, ADR-012 section 4.1). */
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
