import 'pixi.js/unsafe-eval'; // no eval or new Function: keeps the renderer CSP-safe
import { contentBounds, frameRect, isPortraitView } from './portrait-fit.ts';
import {
  Application,
  BufferImageSource,
  Container,
  Graphics,
  Particle,
  ParticleContainer,
  Rectangle,
  Sprite,
  Text,
  Texture,
} from 'pixi.js';
import {
  Agg,
  BADGE_LINE_K,
  BADGE_PLATE_R,
  BADGE_RIM_W,
  BADGE_SHAPES,
  BADGE_STROKE_W,
  BadgePart,
  NestWarState,
  PheromoneType,
  FIELD_CHUNK_BYTES,
  FIELD_CHUNK_CELLS,
  FIELD_CHUNK_CM,
  FIELD_OP_DATA,
  HDR_FLAG_PAUSED,
  Hdr,
  Nutrient,
  PU_PER_CM,
  TASK_NONE,
  ZoneKind,
  decodeFieldKey,
  taskOfVisual,
  type FieldChunkEntry,
  type Nest,
  type SnapshotFrame,
  type SoilReader,
  type TerrainReader,
  type WaterMessage,
  type WorldObjects,
} from '@formicarium/protocol';
import {
  ANT_LENGTH_CM,
  clampCamera,
  createCamera,
  fitCamera,
  lodBand,
  minZoom,
  panByPx,
  resizeCamera,
  screenToWorld,
  visibleRectCm,
  worldToScreen,
  zoomAbout,
  type CameraState,
  type LodBand,
  type RectCm,
} from './camera.ts';
import {
  COLONY_STYLES,
  WAR_COLONY_MAX,
  colonyStyle,
  injuredTint,
  warAntState,
  type ColonyStyle,
} from './colony-palette.ts';
import { DensityGrid } from './density.ts';
import {
  NO_INSETS,
  centreShift,
  freeSize,
  normalizeInsets,
  overlapsInsets,
  sameInsets,
  type Insets,
} from './insets.ts';
import { LayerCameras, withWorldSize } from './layer-camera.ts';
import {
  nestFrame,
  storeGauges,
  zoneRects,
  ZONE_NAMES,
  type NestFrame,
  type StoreLevel,
} from './nest-geometry.ts';
import { OVERLAY_MAX_ALPHA, fieldBytesToRgba, pheromoneColor, retintRgba } from './field-colors.ts';
import { applyCanvasTheme, currentCanvasTheme } from './canvas-theme.ts';
import type { PredatorView } from './predator-view.ts';
import type { PredatorInfo } from './predator-size.ts';
import { computeAlpha, interpolateAnts, type AntColumns } from './interpolate.ts';
import { StrokePreviews } from './stroke-preview.ts';
import { COLORS, type CanvasTheme } from './tokens.ts';
import { SoilStore } from './soil-store.ts';
import { TerrainStore, type SurfaceInfo, type TerrainInfo } from './terrain-store.ts';
import { TerrainView } from './terrain-view.ts';
import type { ViewRenderer } from './view-renderer.ts';
import type { RoomScreenRect } from './room-chips.ts';
import { SoilView, type BlueprintPreview, type SoilInfo } from './soil-view.ts';
import {
  blueprintStats,
  cellAtCm,
  climateWord,
  roomAt,
  soilNestFrame,
  type BlueprintStats,
  type CellRect,
  type ClimateMode,
  type RoomColourMode,
  climateOf,
} from './soil-geometry.ts';
import {
  CLASS_LENGTH_FACTOR,
  Crumb,
  MARKER_COUNT,
  Marker,
  SPRITE_CLASS_COUNT,
  SpriteClass,
  crumbOf,
  markerOf,
  spriteClassOf,
} from './visual-style.ts';
import {
  WORK_BADGE_PX,
  WORK_DIM_ALPHA,
  WORK_MARK_COLORS,
  WORK_MARK_MIN_ANT_PX,
  WORK_MARK_PLATE,
  WORK_MARK_RIM,
  WORK_MARK_TASKS,
  countWorkTasks,
  markShown,
  marksReduced,
} from './work-marks.ts';

export interface RendererOptions {
  /** World size in cm; replaced when the worker's `world` message arrives. */
  worldWidthCm: number;
  worldHeightCm: number;
  background?: number;
  /** Text drawn in the view; the page passes its (translated) strings. */
  labels?: {
    nest: string;
    /** Nest view texts: zone names by `ZONE_NAMES` value, the surface strip, the two gauges. */
    zones?: Readonly<Record<string, string>>;
    surface?: string;
    sugar?: string;
    prey?: string;
    /** Soil nest (protocol 5): a room without a tag, the climate value text, the blueprint preview text. */
    room?: string;
    climateText?: (mode: ClimateMode, word: number) => string;
    previewText?: (kind: BlueprintPreview['kind'], stats: BlueprintStats) => string;
    /** War: the name drawn at each colony's nest ("Colony A"), by colony index. */
    colonyNames?: readonly string[];
  };
  /** `prefers-reduced-motion`: previews vanish instead of fading. */
  reducedMotion?: boolean;
}

/** Numbers the e2e tests and the HUD read. */
export interface RenderInfo {
  /** Canvas palette in use (UX-S1). */
  theme: CanvasTheme;
  lod: LodBand;
  zoom: number;
  centerX: number;
  centerY: number;
  drawn: number;
  overlayChunks: number;
  visibleOverlayChunks: number;
  piles: number;
  entrances: number;
  pileRadiiCm: number[];
  /** Per pile: nutrient id (0 sugar, 1 prey) and stock as a share of its capacity (0..1). */
  pileNutrients: number[];
  pileFill: number[];
  /** Nests (world objects v2) and the layer whose entities are drawn (0 = surface). */
  nests: number;
  viewLayer: number;
  /** Entities drawn per sprite class (worker, queen, egg, larva, pupa, corpse). */
  drawnByClass: number[];
  /** Crumbs drawn at close zoom: sugar, prey. Markers drawn: starving, hungry, stalled. */
  drawnCrumbs: number[];
  drawnMarkers: number[];
  /** Work marks (nest-detail-view 3.2): state, badges drawn, the crowd rule and the counts per task. */
  work: { on: boolean; isolate: number | null; drawn: number; reduced: boolean; counts: number[] };
  /** Predators (ADR-015): hunters, bird shadow and kill marker drawn in the last frame; zeros with the flag off. */
  predators: PredatorInfo;
  /** Brush stroke previews still shown. */
  previews: number;
  /** Nest view: texts currently shown (zone names, surface, gauges) and the store gauge fills. */
  nestLabels: string[];
  nestStore: number[];
  /** Canvas px: the chamber (x0, y0, x1, y1) and portal (x, y) in the nest view; the first nest entrance (x, y) on the surface. Empty when not applicable. */
  chamberPx: number[];
  portalPx: number[];
  entrancePx: number[];
  /** Soil of the viewed nest (protocol 5), null when the view has none. */
  soil: SoilInfo | null;
  /** Terrain (protocol 6), null until a `terrain` message arrived. */
  terrain: (TerrainInfo & { sprites: number }) | null;
  climate: RoomColourMode;
  /** War (layout 5): colonies tinted (0 = no war), ants drawn per colony, fighting and injured ants drawn. */
  war: {
    colonies: number;
    drawnByColony: number[];
    fighting: number;
    injured: number;
    nests: number;
    /** Colony whose fields the overlays show, and the colonies of the overlay chunks held. */
    overlayColony: number;
    chunkColonies: number[];
  };
}

/** Screen margin around the nest and the food when Fit frames them on a portrait phone. */
const FRAME_PAD_PX = 32;
const TEX_ANT_W = 64;
const TEX_ANT_H = 40;
const TEX_CRUMB = 16;
const TEX_DOT_W = 4;
const TEX_DOT_H = 2;
const TEX_MARKER = 32;
/** Work badge texture frame (logical px). */
const TEX_WORK = 32;
/** Marker ring diameters in cm (starving worker, hungry or stalled larva). */
const MARKER_CM = [0, 0.9, 0.6, 0.6] as const;
/** Food crumb carried at the ant's mandibles, cm. */
const CRUMB_CM = 0.2;
const CRUMB_OFFSET_CM = 0.3;
const MIN_PILE_PX = 3;
/** The nest entrance is drawn at least this big (screen px radius) and labelled. */
const MIN_NEST_PX = 10;
/** Share of a zone's tint over the dark chamber. */
const ZONE_FILL_ALPHA = 0.3;
const NEST_RADIUS_CM = 3;
/** Fighting ring diameter, cm. */
const FIGHT_RING_CM = 0.9;
/** Click and tap target of an entrance or portal, screen px radius at least. */
const HIT_MIN_PX = 24;
const PORTAL_RADIUS_CM = 2;
const TUNNEL_WIDTH_CM = 3;
/** Shortest an ant is drawn in the nest view, screen px. */
const NEST_MIN_ANT_PX = 16;
/** Up to this many ants draw as dots at the far zoom (more: the density heat map). */
const FAR_DOTS_MAX = 3000;
/** An ant never draws shorter than this on the surface (it would be a speck at the fit zoom). */
const MIN_ANT_PX = 3;

/** One nest of a war as the renderer draws it: pressure 0..255 and the nest state word. */
export interface WarNestView {
  colony: number;
  /** `RAID_PRESSURE_Q8`. */
  pressureQ8: number;
  /** `NestWarState`. */
  nestState: number;
}

interface WarDensityLayer {
  grid: DensityGrid;
  source: BufferImageSource;
  sprite: Sprite;
}

interface OverlayChunk {
  sprite: Sprite;
  source: BufferImageSource;
  rgba: Uint8Array;
  type: number;
}

/** A particle pool bound to one ParticleContainer. */
class Pool {
  readonly particles: Particle[] = [];
  constructor(
    readonly container: ParticleContainer,
    private texture: Texture,
  ) {}
  /** A theme switch: every particle (used or pooled) takes the new texture. */
  setTexture(texture: Texture): void {
    this.texture = texture;
    this.container.texture = texture;
    for (const p of this.particles) p.texture = texture;
    this.container.update();
  }
  ensure(n: number): void {
    while (this.particles.length < n) {
      this.particles.push(new Particle({ texture: this.texture, anchorX: 0.5, anchorY: 0.5 }));
    }
  }
  /** Make the container draw the first `n` particles. */
  use(n: number): void {
    const children = this.container.particleChildren;
    if (children.length !== n) {
      children.length = 0;
      for (let i = 0; i < n; i++) children.push(this.particles[i] as Particle);
      this.container.update();
    }
  }
}

function makeContainer(texture: Texture, rotation: boolean, vertex: boolean): ParticleContainer {
  return new ParticleContainer({
    dynamicProperties: { position: true, vertex, rotation, uvs: false, color: false },
    texture,
  });
}

/**
 * Pixi stage with a pan and zoom camera, three ant detail bands (oriented sprites, oriented
 * dots, density heat), ground, nest entrances, food piles and pheromone overlay chunks.
 * It reads snapshot frames and never writes sim state.
 */
export class Renderer implements ViewRenderer {
  readonly canvas: HTMLCanvasElement;
  /** CPU ms spent in the last `render` call (submission, not GPU time). */
  lastRenderMs = 0;
  drawn = 0;

  private cam: CameraState;
  private readonly app: Application;
  private readonly worldLayer = new Container();
  private readonly ground = new Graphics();
  private readonly overlayLayer = new Container();
  private readonly objects = new Graphics();
  private readonly ring = new Graphics();
  private readonly previewGfx = new Graphics();
  private readonly previews: StrokePreviews;
  private previewDrawn = false;
  private readonly labelLayer = new Container();
  private nestLabel: Text | null = null;
  private labelText = '';
  private readonly densitySprite: Sprite;
  private densityGrid: DensityGrid;
  private densitySource: BufferImageSource;
  /** Close band: one pool per sprite class, then crumbs (sugar, prey) and state markers. */
  private readonly classPools: Pool[];
  private readonly crumbPools: Pool[];
  private readonly markerPools: Pool[];
  /** Mid band: one dot pool per sprite class. */
  private readonly dotPools: Pool[];
  /** War: worker pools per colony and injured state (index colony * 2 + injured), dot pools per colony, fighting ring. */
  private readonly warPools: Pool[];
  private readonly warDotPools: Pool[];
  private readonly fightPool: Pool;
  /** Work marks: one pool per task (badge plate baked into the texture) and the dimmed worker pool of an isolate. */
  private readonly workPools: Pool[];
  private readonly dimPool: Pool;
  private work = { on: false, isolate: null as number | null, badgePx: WORK_BADGE_PX };
  private workDrawn = 0;
  private workReduced = false;
  private readonly workCountsArr = new Int32Array(WORK_MARK_TASKS);
  private workCountSeq = -1;
  private workCountLayer = -1;
  private readonly workDrawnByTask = new Array<number>(WORK_MARK_TASKS).fill(0);
  private readonly warGfx = new Graphics();
  private readonly warTexts: Text[] = [];
  private warColonies = 0;
  private warNests: readonly WarNestView[] = [];
  private warDensity: WarDensityLayer[] = [];
  private warDrawn = new Array<number>(WAR_COLONY_MAX).fill(0);
  private warFighting = 0;
  private warInjured = 0;
  private viewLayer = 0;
  /** Surface size in cm; `cam.world*` is the size of the viewed layer's world. */
  private surfaceW: number;
  private surfaceH: number;
  private readonly layerCams = new LayerCameras();
  /** Nest view frame (null on the surface): the camera world is the nest frame shifted by it. */
  private frame: NestFrame | null = null;
  private readonly nestGfx = new Graphics();
  private readonly soilStore = new SoilStore();
  private readonly soilView: SoilView;
  private readonly terrainStore = new TerrainStore();
  private readonly terrainView: TerrainView;
  private readonly markGfx = new Graphics();
  private climate: RoomColourMode = 'departments';
  private bpPreview: BlueprintPreview | null = null;
  private cellMarker: { x: number; y: number } | null = null;
  private siteMarker: { x: number; y: number } | null = null;
  private roomsKey = '';
  private markDrawn = false;
  private readonly nestTexts = new Map<string, Text>();
  private nestLabelsShown: string[] = [];
  private labels: NonNullable<RendererOptions['labels']> = { nest: '' };
  private stores: [StoreLevel, StoreLevel] = [
    { fill: 0, target: 0 },
    { fill: 0, target: 0 },
  ];
  private classDrawn = new Array<number>(SPRITE_CLASS_COUNT).fill(0);
  private crumbDrawn = [0, 0];
  private markerDrawn = [0, 0, 0];
  private readonly chunks = new Map<number, OverlayChunk>();
  private visibleTypes = new Set<number>();
  private overlayColony = 0;
  private warDrawnGfx = false;
  private worldObjects: WorldObjects | null = null;
  private pileMax: number[] = [];
  private objectsZoom = 0;
  private lod: LodBand = 'far';
  private cols: AntColumns = {
    x: new Float32Array(0),
    y: new Float32Array(0),
    rot: new Float32Array(0),
    carrying: new Uint8Array(0),
    visual: new Uint8Array(0),
    flags: new Uint8Array(0),
    colony: new Uint8Array(0),
  };
  private lastSeq = -1;
  private arrivalMs = 0;
  private alpha = 1;
  /** Predator view (ADR-015): built from a lazy chunk on the first frame that has predators on. */
  private predators: PredatorView | null = null;
  private predatorsLoading = false;
  private destroyed = false;
  private still = false;
  private ringRadiusCm = 0;
  private ringAt: { x: number; y: number } | null = null;
  private lastView = { x: -1, y: -1, zoom: -1 };
  private onViewChange: ((cam: CameraState) => void) | null = null;
  private textures: Textures;
  private retired: Texture[] = [];

  private constructor(
    app: Application,
    cam: CameraState,
    textures: Textures,
    options: RendererOptions,
  ) {
    this.app = app;
    this.cam = cam;
    this.textures = textures;
    this.previews = new StrokePreviews(() => options.reducedMotion === true);
    this.still = options.reducedMotion === true;
    this.setLabels(options.labels ?? { nest: '' });
    this.surfaceW = cam.worldW;
    this.surfaceH = cam.worldH;
    this.canvas = app.canvas;
    this.classPools = textures.classes.map((t) => new Pool(makeContainer(t, true, false), t));
    this.crumbPools = textures.crumbs.map((t) => new Pool(makeContainer(t, false, false), t));
    this.markerPools = textures.markers.map((t) => new Pool(makeContainer(t, false, false), t));
    this.dotPools = textures.dots.map((t) => new Pool(makeContainer(t, true, true), t));
    this.warPools = textures.warWorkers.map((t) => new Pool(makeContainer(t, true, false), t));
    this.warDotPools = textures.warDots.map((t) => new Pool(makeContainer(t, true, true), t));
    this.fightPool = new Pool(makeContainer(textures.fight, false, false), textures.fight);
    this.workPools = makeWorkTextures(app).map((t) => new Pool(makeContainer(t, false, false), t));
    this.dimPool = new Pool(
      makeContainer(textures.classes[SpriteClass.WORKER] as Texture, true, false),
      textures.classes[SpriteClass.WORKER] as Texture,
    );
    this.dimPool.container.alpha = WORK_DIM_ALPHA;
    this.densityGrid = new DensityGrid(cam.worldW, cam.worldH);
    this.densitySource = makeDensitySource(this.densityGrid);
    this.densitySprite = new Sprite(new Texture({ source: this.densitySource }));
    this.densitySprite.visible = false;
    const wl = this.worldLayer;
    this.soilView = new SoilView(this.soilStore);
    this.terrainView = new TerrainView(this.terrainStore);
    wl.addChild(
      this.ground,
      this.nestGfx,
      this.soilView.container,
      this.terrainView.container,
      this.overlayLayer,
      this.previewGfx,
      this.objects,
      this.warGfx,
      this.densitySprite,
      ...this.dotPools.map((p) => p.container),
      ...this.warDotPools.map((p) => p.container),
      ...this.markerPools.map((p) => p.container),
      this.fightPool.container,
      // brood under workers, the queen above them; crumbs on top
      ...CLOSE_DRAW_ORDER.map((c) => (this.classPools[c] as Pool).container),
      this.dimPool.container,
      ...this.warPools.map((p) => p.container),
      ...this.crumbPools.map((p) => p.container),
      ...this.workPools.map((p) => p.container),
      this.markGfx,
    );
    app.stage.addChild(wl, this.labelLayer, this.ring);
    for (const p of [
      ...this.dotPools,
      ...this.warDotPools,
      ...this.markerPools,
      ...this.warPools,
      this.fightPool,
      this.dimPool,
      ...this.workPools,
      ...this.classPools,
      ...this.crumbPools,
    ])
      p.container.visible = false;
    this.nestGfx.visible = false;
    this.layoutDensitySprite();
    this.drawGround();
  }

  static async create(parent: HTMLElement, options: RendererOptions): Promise<Renderer> {
    const app = new Application();
    await app.init({
      preference: 'webgl',
      background: options.background ?? COLORS.background,
      resizeTo: parent,
      antialias: false,
      autoDensity: true,
      resolution: Math.min(globalThis.devicePixelRatio || 1, 2),
      autoStart: false,
    });
    app.ticker.stop();
    parent.appendChild(app.canvas);
    const textures = makeTextures(app);
    const cam = createCamera(
      options.worldWidthCm,
      options.worldHeightCm,
      app.screen.width,
      app.screen.height,
    );
    return new Renderer(app, cam, textures, options);
  }

  // ------------------------------------------------------------------ camera

  get camera(): CameraState {
    return this.cam;
  }

  /** Called whenever the camera changed since the last frame (focus intents, HUD). */
  setViewListener(listener: ((cam: CameraState) => void) | null): void {
    this.onViewChange = listener;
  }

  panByPx(dx: number, dy: number): void {
    this.cam = panByPx(this.cam, dx, dy);
  }

  zoomAbout(factor: number, sx: number, sy: number): void {
    this.cam = zoomAbout(this.cam, factor, sx - this.originX, sy - this.originY);
  }

  /** Back to the whole world, centred (key 0 / Home). */
  resetView(): void {
    this.cam = fitCamera(this.cam);
  }

  /**
   * Fit for a portrait phone: the plot is about square, so fitting all of it leaves wide empty
   * bands. Frame the nest and the food instead; anywhere else (landscape, nest view, nothing to
   * frame) it is `resetView`.
   */
  fitContent(topCoveredPx = 0): void {
    const world = this.worldObjects;
    if (this.viewLayer === 0 && world !== null && isPortraitView(this.cam.viewW, this.cam.viewH)) {
      const bounds = contentBounds(world);
      if (bounds !== null) {
        this.cam = frameRect(this.cam, bounds, FRAME_PAD_PX, topCoveredPx);
        return;
      }
    }
    this.resetView();
  }

  /**
   * Layer shown: 0 is the surface (default), 2 and up are nest cross-sections (ADR-008 b.1).
   * Entities of other layers are never drawn. Each layer keeps its own camera: leaving a layer
   * stores its view and coming back restores it; a nest is fitted on first entry. A nest layer
   * with no nest in the world objects keeps the surface world (nothing but its entities shows).
   */
  setViewLayer(layer: number): void {
    if (layer === this.viewLayer) return;
    this.layerCams.save(this.viewLayer, this.cam);
    this.viewLayer = layer;
    this.enterLayer();
  }

  private nestOf(layer: number): Nest | undefined {
    return this.worldObjects?.nests?.find((n) => n.layer === layer);
  }

  /** The frame of a nest: its soil section once soil has arrived, else the M1 chamber. */
  private frameOf(nest: Nest): NestFrame {
    const m = this.soilStore.mirror(nest.layer);
    return m === undefined ? nestFrame(nest) : soilNestFrame(nest, m.sectionW, m.sectionD);
  }

  /** Install the frame, camera and visibility of `viewLayer`. */
  private enterLayer(): void {
    const nest = this.viewLayer === 0 ? undefined : this.nestOf(this.viewLayer);
    this.frame = nest === undefined ? null : this.frameOf(nest);
    const f = this.frame;
    const w = f?.worldW ?? this.surfaceW;
    const h = f?.worldH ?? this.surfaceH;
    const view = this.viewSizeOf();
    this.cam = this.layerCams.enter(this.viewLayer, view.w, view.h, w, h);
    const surface = this.viewLayer === 0;
    this.ground.visible = f === null;
    this.overlayLayer.visible = surface;
    this.terrainView.setVisible(surface);
    this.previewGfx.visible = surface;
    this.nestGfx.visible = f !== null;
    this.soilView.setLayer(f?.soil === true ? this.viewLayer : null);
    this.objectsZoom = 0;
    this.roomsKey = '';
    this.lastView = { x: -1, y: -1, zoom: -1 };
  }

  /** Nest store gauges (sugar, prey) from the colony panel. */
  setNestStores(sugar: StoreLevel, prey: StoreLevel): void {
    const [a, b] = this.stores;
    const same = (x: StoreLevel, y: StoreLevel): boolean =>
      x.fill === y.fill && x.target === y.target;
    if (same(a, sugar) && same(b, prey)) return;
    this.stores = [sugar, prey];
    this.objectsZoom = 0;
  }

  /**
   * What a click at screen (sx, sy) switches to: on the surface the nest behind an entrance
   * under the pointer, in the nest view the surface when the portal is hit; otherwise null.
   * The hit area is at least 24 px in radius, so a finger can hit it.
   */
  layerAtPoint(sx: number, sy: number): number | null {
    const w = this.worldObjects;
    if (w === null) return null;
    const near = (xCm: number, yCm: number, rCm: number): boolean => {
      const s = this.toScreen(xCm + this.offX, yCm + this.offY);
      return Math.hypot(s.x - sx, s.y - sy) <= Math.max(rCm * this.cam.zoom, HIT_MIN_PX);
    };
    if (this.viewLayer === 0) {
      for (const n of w.nests ?? []) {
        const e = w.entrances[n.entrance];
        if (
          e !== undefined &&
          e.layer === 0 &&
          near(e.x / PU_PER_CM, e.y / PU_PER_CM, NEST_RADIUS_CM)
        )
          return n.layer;
      }
      return null;
    }
    const f = this.frame;
    return f !== null && near(f.portalX, f.portalY, PORTAL_RADIUS_CM) ? 0 : null;
  }

  /**
   * Parts of the canvas (screen px) that the page covers with its top bar, panels and dock. The
   * camera works in the free rectangle that is left: Fit and the zoom floor use its size, so the
   * whole world is visible and nothing important sits under the HUD. A fitted view stays fitted
   * when the insets change; a zoomed view keeps its content where it is on the screen.
   */
  setViewInsets(insets: { left?: number; right?: number; top?: number; bottom?: number }): void {
    const next = normalizeInsets(insets);
    if (sameInsets(next, this.insets)) return;
    const prev = this.insets;
    this.insets = next;
    const view = this.viewSizeOf();
    const fitted = this.cam.zoom <= minZoom(this.cam) * 1.0001;
    const shift = centreShift(prev, next);
    const moved = {
      ...this.cam,
      x: this.cam.x + shift.dx / this.cam.zoom,
      y: this.cam.y + shift.dy / this.cam.zoom,
    };
    this.cam = resizeCamera(moved, view.w, view.h);
    if (fitted) this.cam = fitCamera(this.cam);
  }

  private insets: Insets = NO_INSETS;

  /** Camera view size: the free rectangle of the canvas. */
  private viewSizeOf(): { w: number; h: number } {
    const s = this.app.screen;
    return freeSize(s.width, s.height, this.insets);
  }

  /** Canvas px of the camera view's left edge: the view sits right of a left panel. */
  private get originX(): number {
    return this.insets.left;
  }

  /** Canvas px of the camera view's top edge: the view sits under the top bar. */
  private get originY(): number {
    return this.insets.top;
  }

  /** The centre of the free rectangle, canvas px (where keyboard zoom is anchored). */
  get viewCentre(): { x: number; y: number } {
    return { x: this.originX + this.cam.viewW / 2, y: this.originY + this.cam.viewH / 2 };
  }

  /** Canvas px of a point in camera view coordinates (cm). */
  private toScreen(x: number, y: number): { x: number; y: number } {
    const p = worldToScreen(this.cam, x, y);
    return { x: p.x + this.originX, y: p.y + this.originY };
  }

  private chamberPx(): number[] {
    const f = this.frame;
    if (f === null) return [];
    const a = this.toScreen(f.chamber.x0 + f.offX, f.chamber.y0 + f.offY);
    const b = this.toScreen(f.chamber.x1 + f.offX, f.chamber.y1 + f.offY);
    return [a.x, a.y, b.x, b.y].map((v) => Math.round(v * 10) / 10);
  }

  private portalPx(): number[] {
    const f = this.frame;
    if (f === null) return [];
    const p = this.toScreen(f.portalX + f.offX, f.portalY + f.offY);
    return [Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10];
  }

  private entrancePx(): number[] {
    const w = this.worldObjects;
    const e = this.viewLayer === 0 ? w?.entrances.find((x) => x.layer === 0) : undefined;
    if (e === undefined) return [];
    const p = this.toScreen(e.x / PU_PER_CM, e.y / PU_PER_CM);
    return [Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10];
  }

  private get offX(): number {
    return this.frame?.offX ?? 0;
  }
  private get offY(): number {
    return this.frame?.offY ?? 0;
  }

  get currentViewLayer(): number {
    return this.viewLayer;
  }

  /** Current zoom as the "whole world fits" zoom, for the page (scale bar, reset button). */
  get isFitted(): boolean {
    return this.cam.zoom <= minZoom(this.cam) * 1.0001;
  }

  screenToWorld(sx: number, sy: number): { x: number; y: number } {
    const p = screenToWorld(this.cam, sx - this.originX, sy - this.originY);
    return { x: p.x - this.offX, y: p.y - this.offY };
  }

  /**
   * Put a point of the viewed layer (cm, its own frame) at the centre of the free area (the middle
   * of the camera view, which is where keyboard picks and zoom are anchored), clamped to the
   * world. Used by the inspect card's Locate button and by tests.
   */
  lookAt(xCm: number, yCm: number): void {
    this.cam = clampCamera({ ...this.cam, x: xCm + this.offX, y: yCm + this.offY });
  }

  /** Debug and test hook: jump to an exact zoom (px per cm) about the view centre. */
  setZoom(zoom: number): void {
    this.cam = zoomAbout(this.cam, zoom / this.cam.zoom, this.cam.viewW / 2, this.cam.viewH / 2);
  }

  /**
   * The part of the viewed layer that shows anywhere on the canvas, panels and top bar included
   * (cm, the layer's own frame). Drawing and field streaming cull against this, not against the
   * free area: the world shows through the gaps of the HUD.
   */
  get canvasRect(): RectCm {
    const s = this.app.screen;
    const a = screenToWorld(this.cam, -this.originX, -this.originY);
    const b = screenToWorld(this.cam, s.width - this.originX, s.height - this.originY);
    return {
      x0: Math.max(0, a.x) - this.offX,
      y0: Math.max(0, a.y) - this.offY,
      x1: Math.min(this.cam.worldW, b.x) - this.offX,
      y1: Math.min(this.cam.worldH, b.y) - this.offY,
    };
  }

  /** The part of the viewed layer in view, cm in that layer's own frame. */
  get visibleRect(): RectCm {
    const r = visibleRectCm(this.cam);
    return {
      x0: r.x0 - this.offX,
      y0: r.y0 - this.offY,
      x1: r.x1 - this.offX,
      y1: r.y1 - this.offY,
    };
  }

  // ------------------------------------------------------------------ world data

  /** World size, entrances and piles from the worker (`world` message). */
  setWorld(world: WorldObjects): void {
    const w = world.widthPu / PU_PER_CM;
    const h = world.heightPu / PU_PER_CM;
    this.worldObjects = world;
    if (w !== this.surfaceW || h !== this.surfaceH) {
      this.surfaceW = w;
      this.surfaceH = h;
      if (this.viewLayer === 0) this.cam = withWorldSize(this.cam, w, h);
      else if (this.layerCams.has(0)) {
        // the surface camera is stored while the nest is shown
        const view = this.viewSizeOf();
        const saved = this.layerCams.enter(0, view.w, view.h, w, h);
        this.layerCams.save(0, saved);
      }
      this.densityGrid = new DensityGrid(w, h);
      this.densitySource = makeDensitySource(this.densityGrid);
      this.densitySprite.texture = new Texture({ source: this.densitySource });
      this.layoutDensitySprite();
      this.drawGround();
    }
    if (this.viewLayer !== 0) {
      // the nest may have appeared or changed size since the layer was entered
      this.refreshFrame();
    }
    while (this.pileMax.length < world.piles.length) this.pileMax.push(0);
    world.piles.forEach((p, i) => {
      this.pileMax[i] = Math.max(this.pileMax[i] as number, p.amount, p.capUg ?? 0);
    });
    this.objectsZoom = 0; // force a redraw
  }

  /** The viewed nest may have appeared, changed size or got its soil: install the new frame. */
  private refreshFrame(): void {
    if (this.viewLayer === 0) return;
    const nest = this.nestOf(this.viewLayer);
    const f = nest === undefined ? null : this.frameOf(nest);
    if (
      f?.worldW !== this.frame?.worldW ||
      f?.worldH !== this.frame?.worldH ||
      f?.soil !== this.frame?.soil
    ) {
      this.layerCams.save(this.viewLayer, this.cam);
      this.enterLayer();
    } else this.frame = f;
  }

  // ------------------------------------------------------------------ soil (protocol 5)

  /** Merge a `soil` message: chunk textures are rebuilt for the chunks it carries. */
  setSoil(soil: SoilReader): void {
    this.soilView.apply(soil);
    this.refreshFrame();
    this.soilView.setLayer(this.frame?.soil === true ? this.viewLayer : null);
    this.objectsZoom = 0;
  }

  // ------------------------------------------------------------------ terrain (protocol 6)

  /** Surface kind and water depth under a surface point (cm), for the inspect card. */
  surfaceAt(xCm: number, yCm: number): SurfaceInfo | null {
    return this.terrainStore.surfaceAt(xCm, yCm);
  }

  /** Merge a `terrain` part; the chunks are drawn under the overlay once the whole send is in. */
  setTerrain(terrain: TerrainReader): void {
    this.terrainView.apply(terrain);
  }

  /** Merge a `water` message: the wet cells are tinted over the terrain. */
  setWater(water: WaterMessage): void {
    this.terrainView.applyWater(water);
  }

  /**
   * Work marks (nest-detail-view 3.2): `on` draws a badge above each worker; `isolate` (a task id)
   * shows that task only and dims the other workers. `badgePx` is 11 (12 on touch).
   */
  setWorkMarks(opts: { on: boolean; isolate: number | null; badgePx?: number }): void {
    this.work.on = opts.on;
    this.work.isolate = opts.isolate;
    this.work.badgePx = opts.badgePx ?? WORK_BADGE_PX;
  }

  /** Live workers of the viewed layer per task (9 entries, updated with each snapshot). Do not modify. */
  get workCounts(): Int32Array {
    return this.workCountsArr;
  }

  /** True while the crowd rule hides the badges (more than 400 ants on screen, nothing isolated). */
  get workMarksReduced(): boolean {
    return this.workReduced;
  }

  private updateWorkCounts(frame: SnapshotFrame): void {
    if (frame.seq === this.workCountSeq && this.viewLayer === this.workCountLayer) return;
    this.workCountSeq = frame.seq;
    this.workCountLayer = this.viewLayer;
    countWorkTasks(frame.latest, this.viewLayer, this.workCountsArr);
  }

  /** Climate overlay of the rooms (none, temperature, humidity, CO2). */
  setClimateMode(mode: RoomColourMode): void {
    if (mode === this.climate) return;
    this.climate = mode;
    // the department tint is part of the soil texture: only `departments` has it
    this.soilView.upload(this.soilStore.setTint(mode === 'departments'));
    this.roomsKey = '';
  }

  /** The blueprint rectangle being drawn or waiting for its commit; null clears it. */
  setBlueprintPreview(p: BlueprintPreview | null): void {
    this.bpPreview = p;
  }

  /** Outline of the inspected soil cell (nest frame cell); null clears it. */
  setCellMarker(cell: { x: number; y: number } | null): void {
    this.cellMarker = cell;
  }

  /** Founding site chosen on the surface (cm); null clears it. */
  setSiteMarker(pt: { x: number; y: number } | null): void {
    this.siteMarker = pt;
  }

  /**
   * The soil cell under a canvas point of the soil nest view, or null. With `clamp` a point
   * outside the section gives the nearest cell of it (a drag may leave the section).
   */
  screenToCell(sx: number, sy: number, clamp = false): { x: number; y: number } | null {
    const w = this.screenToWorld(sx, sy);
    return this.cellOfNestPoint(w.x, w.y, clamp);
  }

  /** The soil cell holding a point of the nest frame (cm), or null. */
  cellOfNestPoint(xCm: number, yCm: number, clamp = false): { x: number; y: number } | null {
    const m = this.frame?.soil === true ? this.soilStore.mirror(this.viewLayer) : undefined;
    if (m === undefined) return null;
    if (!clamp) return cellAtCm(m.sectionW, m.sectionD, xCm, yCm);
    return cellAtCm(
      m.sectionW,
      m.sectionD,
      Math.min(m.sectionW - 0.5, Math.max(0.5, xCm)),
      Math.min(m.sectionD - 0.5, Math.max(-31.5, yCm)),
    );
  }

  /** Section size of the viewed soil nest (cells), or null. */
  get soilSection(): { w: number; d: number } | null {
    const m = this.frame?.soil === true ? this.soilStore.mirror(this.viewLayer) : undefined;
    return m === undefined ? null : { w: m.sectionW, d: m.sectionD };
  }

  /** The rooms of the viewed nest as boxes on screen (canvas px), for the DOM room chips. */
  roomRects(): RoomScreenRect[] {
    if (this.viewLayer === 0 || this.frame?.soil !== true) return [];
    return this.soilStore.rooms(this.viewLayer).map((room) => {
      const a = this.toScreen(room.x0 + this.offX, room.y0 + this.offY);
      const b = this.toScreen(room.x1 + this.offX, room.y1 + this.offY);
      return {
        id: room.id,
        tag: room.tag,
        flags: room.flags,
        cells: room.cells,
        x: a.x,
        y: a.y,
        w: b.x - a.x,
        h: b.y - a.y,
      };
    });
  }

  /** Canvas px of the centre of a soil cell of the viewed nest. */
  cellToScreen(x: number, y: number): { x: number; y: number } {
    return this.toScreen(x + 0.5 + this.offX, y + 0.5 + this.offY);
  }

  /** Planes of a cell of the viewed nest (null without soil): what the tests and the preview read. */
  soilCellAt(x: number, y: number): { soil: number; mark: number } | null {
    const m = this.soilStore.mirror(this.viewLayer);
    if (m === undefined) return null;
    const ry = y + 32;
    if (x < 0 || x >= m.wa || ry < 0 || ry >= m.ha) return null;
    return { soil: m.soil[ry * m.wa + x] as number, mark: m.mark[ry * m.wa + x] as number };
  }

  /** What a rectangle of the viewed nest holds (cells to dig, blocked, marked ...). */
  blueprintStats(rect: CellRect): BlueprintStats | null {
    const m = this.soilStore.mirror(this.viewLayer);
    return m === undefined ? null : blueprintStats(m, rect);
  }

  /** The room (by bounding box) holding a cell of the viewed nest. */
  roomAtCell(
    x: number,
    y: number,
  ): { id: number; x0: number; y0: number; x1: number; y1: number; tag: number } | null {
    return roomAt(this.soilStore.rooms(this.viewLayer), x, y);
  }

  /** Apply decoded field chunk entries; only layer 0 is drawn. */
  applyFields(entries: readonly FieldChunkEntry[]): void {
    for (const e of entries) {
      const k = decodeFieldKey(e.key);
      if (k.layer !== 0) continue;
      if (e.op === FIELD_OP_DATA && e.data) {
        if (!this.visibleTypes.has(k.type)) continue;
        this.upsertChunk(e.key, k.type, k.cx, k.cy, e.data);
      } else {
        this.dropChunk(e.key);
      }
    }
  }

  /**
   * War (layout 5): tint ants by colony for `colonies` colonies (0 = a normal scenario, nothing
   * changes). Re-applying the same count is free.
   */
  setWar(colonies: number): void {
    const n = Math.min(Math.max(Math.trunc(colonies) || 0, 0), WAR_COLONY_MAX);
    if (n === this.warColonies) return;
    this.warColonies = n;
    this.warDensity.forEach((l) => l.sprite.destroy({ texture: true, textureSource: true }));
    this.warDensity = [];
    for (let c = 0; c < n; c++) {
      const grid = new DensityGrid(this.cam.worldW, this.cam.worldH);
      const source = makeDensitySource(grid);
      const sprite = new Sprite(new Texture({ source }));
      sprite.position.set(0, 0);
      sprite.width = this.cam.worldW;
      sprite.height = this.cam.worldH;
      sprite.visible = false;
      this.worldLayer.addChildAt(sprite, this.worldLayer.getChildIndex(this.densitySprite) + 1);
      this.warDensity.push({ grid, source, sprite });
    }
    this.warGfx.clear();
    this.warDrawnGfx = false;
  }

  /** War nests: raid pressure and nest state per colony, drawn at the colony's entrances. */
  setWarNests(nests: readonly WarNestView[]): void {
    this.warNests = nests;
  }

  /** The colony whose Home (territory) and Alarm fields the overlays show: chunks of another are freed. */
  setOverlayColony(colony: number): void {
    if (colony === this.overlayColony) return;
    this.overlayColony = colony;
    for (const key of [...this.chunks.keys()]) this.dropChunk(key);
  }

  /** Overlay colour of a field type: in a war the Home field is the territory of the viewed colony. */
  private overlayColor(type: number): number {
    if (this.warColonies > 0 && type === PheromoneType.Home)
      return colonyStyle(this.overlayColony).tint;
    return pheromoneColor(type);
  }

  /** Types whose chunks are drawn. Chunks of other types are freed. */
  setOverlayTypes(types: readonly number[]): void {
    this.visibleTypes = new Set(types);
    for (const [key, c] of [...this.chunks]) {
      if (!this.visibleTypes.has(c.type)) this.dropChunk(key);
    }
  }

  /** Show a brush stroke at once (it is not in the field until its tick has run). */
  addStrokePreview(pointsPu: Int32Array, radiusCm: number, type: number): void {
    this.previews.add(pointsPu, radiusCm, this.overlayColor(type), type, performance.now());
  }

  /** The worker acknowledged the oldest unacknowledged brush stroke, stamped for `tick`. */
  ackStrokePreview(tick: number): void {
    this.previews.ack(tick);
  }

  /** The worker refused the oldest unacknowledged brush stroke. */
  rejectStrokePreview(): void {
    this.previews.reject();
  }

  /** A field update posted at sim tick `tick` was applied: strokes before it fade out. */
  fieldsApplied(tick: number): void {
    this.previews.fieldsArrived(tick, performance.now());
  }

  /** Brush cursor ring: radius in cm at screen position; null hides it. */
  setCursorRing(radiusCm: number | null, sx = 0, sy = 0): void {
    this.ringRadiusCm = radiusCm ?? 0;
    this.ringAt = radiusCm === null ? null : { x: sx, y: sy };
  }

  get info(): RenderInfo {
    return {
      theme: currentCanvasTheme(),
      lod: this.lod,
      zoom: this.cam.zoom,
      centerX: this.cam.x - this.offX,
      centerY: this.cam.y - this.offY,
      drawn: this.drawn,
      overlayChunks: this.chunks.size,
      visibleOverlayChunks: [...this.chunks.values()].filter((c) => c.sprite.visible).length,
      piles: this.worldObjects?.piles.length ?? 0,
      entrances: this.worldObjects?.entrances.length ?? 0,
      pileRadiiCm: this.pileRadii(),
      pileNutrients: (this.worldObjects?.piles ?? []).map((p) => p.nutrient ?? Nutrient.SUGAR),
      pileFill: this.pileFill(),
      nests: this.worldObjects?.nests?.length ?? 0,
      viewLayer: this.viewLayer,
      drawnByClass: [...this.classDrawn],
      drawnCrumbs: [...this.crumbDrawn],
      drawnMarkers: [...this.markerDrawn],
      work: {
        on: this.work.on,
        isolate: this.work.isolate,
        drawn: this.workDrawn,
        reduced: this.workReduced,
        counts: Array.from(this.workCountsArr),
      },
      predators:
        this.predators === null
          ? { hunters: 0, shadow: false, kill: false }
          : { ...this.predators.drawn },
      previews: this.previews.list.length,
      nestLabels: [...this.nestLabelsShown],
      nestStore: this.stores.map((l) => Math.round(l.fill * 1000) / 1000),
      chamberPx: this.chamberPx(),
      portalPx: this.portalPx(),
      entrancePx: this.entrancePx(),
      soil: this.frame?.soil === true ? this.soilView.info(this.viewLayer) : null,
      terrain:
        this.terrainStore.info === null
          ? null
          : { ...this.terrainStore.info, sprites: this.terrainView.spriteCount },
      climate: this.climate,
      war: {
        colonies: this.warColonies,
        drawnByColony: [...this.warDrawn],
        fighting: this.warFighting,
        injured: this.warInjured,
        nests: this.warColonies === 0 ? 0 : this.warNestCount(),
        overlayColony: this.overlayColony,
        chunkColonies: [
          ...new Set([...this.chunks.keys()].map((k) => decodeFieldKey(k).colony)),
        ].sort((a, b) => a - b),
      },
    };
  }

  // ------------------------------------------------------------------ frame

  /** Draw one display frame. Call once per animation frame with `performance.now()`. */
  render(frame: SnapshotFrame | null, nowMs: number): void {
    const t0 = performance.now();
    const view = this.viewSizeOf();
    if (view.w !== this.cam.viewW || view.h !== this.cam.viewH) {
      // a fitted nest stays fitted when a panel opens or the window changes
      const fitted = this.cam.zoom <= minZoom(this.cam) * 1.0001;
      this.cam = resizeCamera(this.cam, view.w, view.h);
      if (fitted) this.cam = fitCamera(this.cam);
    }
    const cam = this.cam;
    const band = lodBand(cam.zoom);
    // the nest view always draws sprites: the density heat map is a surface-size grid
    this.lod = this.frame !== null ? 'close' : band;
    this.worldLayer.scale.set(cam.zoom);
    this.worldLayer.position.set(
      this.originX + cam.viewW / 2 - (cam.x - this.offX) * cam.zoom,
      this.originY + cam.viewH / 2 - (cam.y - this.offY) * cam.zoom,
    );
    if (frame !== null) this.drawAnts(frame, nowMs);
    this.drawPredators(frame);
    if (Math.abs(this.objectsZoom - cam.zoom) > this.objectsZoom * 0.05) this.drawObjects();
    this.drawPreviews(nowMs);
    this.terrainView.update(this.viewLayer === 0);
    this.drawSoilOverlays();
    this.drawLabels();
    this.drawRing();
    const v = this.lastView;
    if (v.x !== cam.x || v.y !== cam.y || v.zoom !== cam.zoom) {
      this.lastView = { x: cam.x, y: cam.y, zoom: cam.zoom };
      this.onViewChange?.(cam);
    }
    this.app.renderer.render(this.app.stage);
    if (this.retired.length > 0) {
      for (const t of this.retired) t.destroy(true);
      this.retired = [];
    }
    this.lastRenderMs = performance.now() - t0;
  }

  /** `ViewRenderer.dispose`. */
  dispose(): void {
    this.destroy();
  }

  destroy(): void {
    this.destroyed = true;
    this.predators?.destroy();
    this.predators = null;
    this.soilView.destroy();
    this.terrainView.destroy();
    for (const key of [...this.chunks.keys()]) this.dropChunk(key);
    this.app.destroy(true, { children: true, texture: true });
  }

  // ------------------------------------------------------------------ ants

  private drawAnts(frame: SnapshotFrame, nowMs: number): void {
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
    const cap = frame.latest.capacity;
    if (this.cols.x.length < cap) {
      this.cols = {
        x: new Float32Array(cap),
        y: new Float32Array(cap),
        rot: new Float32Array(cap),
        carrying: new Uint8Array(cap),
        visual: new Uint8Array(cap),
        flags: new Uint8Array(cap),
        colony: new Uint8Array(cap),
      };
    }
    this.updateWorkCounts(frame);
    const zoomBand = this.lod;
    const rect = zoomBand === 'far' ? null : padRect(this.canvasRect, 1);
    const n = interpolateAnts(frame.latest, frame.prev, alpha, this.cols, rect, this.viewLayer);
    // A few ants stay visible at the far zoom as 3 px dots; the density heat is for crowds.
    const band: LodBand = zoomBand === 'far' && n <= FAR_DOTS_MAX ? 'mid' : zoomBand;
    for (const p of [...this.dotPools, ...this.warDotPools]) p.container.visible = band === 'mid';
    for (const p of [
      ...this.classPools,
      ...this.crumbPools,
      ...this.markerPools,
      ...this.warPools,
      this.fightPool,
      this.dimPool,
      ...this.workPools,
    ])
      p.container.visible = band === 'close';
    const war = this.warColonies > 0;
    this.densitySprite.visible = band === 'far' && !war;
    for (const l of this.warDensity) l.sprite.visible = band === 'far' && war;
    this.classDrawn.fill(0);
    this.workDrawn = 0;
    this.workReduced = false;
    this.crumbDrawn.fill(0);
    this.markerDrawn.fill(0);
    this.warDrawn.fill(0);
    this.warFighting = 0;
    this.warInjured = 0;
    if (band === 'far') {
      if (war) this.drawWarDensity(n);
      else this.drawDensity(n);
      this.countClasses(n);
    } else if (band === 'mid') this.drawMid(n);
    else this.drawClose(n);
    this.drawn = n;
    this.drawWarNests();
  }

  /**
   * Predators (ADR-015 section 9). With the run's flag off, or in a layout-5 slot, nothing is
   * created and nothing is drawn; the first frame with the flag on loads the view's chunk.
   */
  private drawPredators(frame: SnapshotFrame | null): void {
    const v = this.predators;
    if (v !== null) {
      if (frame === null) v.update(null, null, 1, 0, 0, this.still);
      else
        v.update(frame.latest, frame.prev, this.alpha, this.cam.zoom, this.viewLayer, this.still);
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
    void import('./predator-view.ts')
      .then(({ PredatorView: View }) => {
        if (this.destroyed) return;
        const view = new View(this.app, currentCanvasTheme());
        const wl = this.worldLayer;
        wl.addChildAt(view.under, wl.getChildIndex(this.densitySprite));
        wl.addChildAt(view.over, wl.getChildIndex(this.markGfx));
        this.predators = view;
      })
      .catch(() => {});
  }

  private drawDensity(n: number): void {
    const g = this.densityGrid;
    const xy = this.xyScratch(n);
    g.clear();
    g.accumulate(xy, n);
    // A single ant must stay visible; saturate at about one ant per 10 cm2.
    g.toRgba(COLORS.density, Math.max(1.5, g.cellCm * g.cellCm * 0.1));
    this.densitySource.update();
  }

  /** Far band of a war: one density sprite per colony, in the colony's tint. */
  private drawWarDensity(n: number): void {
    const { x, y, colony, flags, visual } = this.cols;
    const last = this.warColonies - 1;
    for (let c = 0; c <= last; c++) {
      const layer = this.warDensity[c];
      if (layer === undefined) continue;
      let m = 0;
      if (this.xy.length < 2 * n) this.xy = new Float32Array(2 * Math.max(n, this.cols.x.length));
      for (let i = 0; i < n; i++) {
        if (Math.min(colony[i] as number, last) !== c) continue;
        this.xy[2 * m] = x[i] as number;
        this.xy[2 * m + 1] = y[i] as number;
        m++;
      }
      const g = layer.grid;
      g.clear();
      g.accumulate(this.xy, m);
      g.toRgba(colonyStyle(c).tint, Math.max(1.5, g.cellCm * g.cellCm * 0.1));
      layer.source.update();
    }
    for (let i = 0; i < n; i++) {
      const c = Math.min(colony[i] as number, last);
      this.warDrawn[c] = (this.warDrawn[c] as number) + 1;
      const w = warAntState(flags[i] as number);
      if (spriteClassOf(visual[i] as number) === SpriteClass.WORKER) {
        if (w.fighting) this.warFighting++;
        if (w.injured) this.warInjured++;
      }
    }
  }

  private xyScratch(n: number): Float32Array {
    if (this.xy.length < 2 * n) this.xy = new Float32Array(2 * Math.max(n, this.cols.x.length));
    for (let i = 0; i < n; i++) {
      this.xy[2 * i] = this.cols.x[i] as number;
      this.xy[2 * i + 1] = this.cols.y[i] as number;
    }
    return this.xy;
  }
  private xy = new Float32Array(0);

  private countClasses(n: number): void {
    const { visual } = this.cols;
    for (let i = 0; i < n; i++) this.classDrawn[spriteClassOf(visual[i] as number)]!++;
  }

  private drawMid(n: number): void {
    const zoom = this.cam.zoom;
    // 3 to 4 px long (workers), half as wide, constant on screen; brood and queen scale by body size.
    const baseLenPx = Math.min(4, Math.max(MIN_ANT_PX, ANT_LENGTH_CM * zoom));
    const { x, y, rot, visual, colony, flags } = this.cols;
    const counts = this.classDrawn;
    const war = this.warColonies > 0;
    const warCounts = this.warDotCounts;
    warCounts.fill(0);
    for (let i = 0; i < n; i++) {
      const cls = spriteClassOf(visual[i] as number);
      const warWorker = war && cls === SpriteClass.WORKER;
      const col = warWorker ? Math.min(colony[i] as number, this.warColonies - 1) : 0;
      const pool = (warWorker ? this.warDotPools[col] : this.dotPools[cls]) as Pool;
      const c = warWorker ? (warCounts[col] as number) : (counts[cls] as number);
      pool.ensure(c + 1);
      if (warWorker) {
        warCounts[col] = c + 1;
        this.warDrawn[col] = (this.warDrawn[col] as number) + 1;
        const w = warAntState(flags[i] as number);
        if (w.fighting) this.warFighting++;
        if (w.injured) this.warInjured++;
      }
      const lenPx = Math.max(1.2, baseLenPx * (CLASS_LENGTH_FACTOR[cls] as number));
      const p = pool.particles[c] as Particle;
      p.x = x[i] as number;
      p.y = y[i] as number;
      p.rotation = rot[i] as number;
      p.scaleX = lenPx / (zoom * TEX_DOT_W);
      p.scaleY = lenPx / 2 / (zoom * TEX_DOT_H);
      counts[cls] = (counts[cls] as number) + 1;
    }
    for (let k = 0; k < SPRITE_CLASS_COUNT; k++) {
      const used = k === SpriteClass.WORKER && war ? 0 : (counts[k] as number);
      (this.dotPools[k] as Pool).use(used);
    }
    for (let k = 0; k < WAR_COLONY_MAX; k++)
      (this.warDotPools[k] as Pool).use(warCounts[k] as number);
  }
  private readonly warDotCounts = new Array<number>(WAR_COLONY_MAX).fill(0);
  private readonly warPoolCounts = new Array<number>(WAR_COLONY_MAX * 2).fill(0);

  private drawClose(n: number): void {
    const { x, y, rot, visual, flags, colony } = this.cols;
    const counts = this.classDrawn;
    const crumbs = this.crumbDrawn;
    const markers = this.markerDrawn;
    const war = this.warColonies > 0;
    const warCounts = this.warPoolCounts;
    warCounts.fill(0);
    let fights = 0;
    const wk = this.work;
    const wkOn = wk.on;
    const isolate = wk.isolate;
    const reduced = wkOn && marksReduced(n);
    this.workReduced = reduced && isolate === null;
    const workCounts = this.workDrawnByTask;
    workCounts.fill(0);
    let dimmed = 0;
    // In the nest view an ant (0.5 cm) would be a speck: draw the entities at least
    // NEST_MIN_ANT_PX long, brood and markers with them.
    const boost =
      this.frame === null ? 1 : Math.max(1, NEST_MIN_ANT_PX / (ANT_LENGTH_CM * this.cam.zoom));
    const antPx = ANT_LENGTH_CM * boost * this.cam.zoom;
    const markScale = wk.badgePx / this.cam.zoom / TEX_WORK;
    const markLiftCm = (antPx * 0.3 + wk.badgePx * 0.5 + 1) / this.cam.zoom;
    for (let i = 0; i < n; i++) {
      const v = visual[i] as number;
      const f = flags[i] as number;
      const cls = spriteClassOf(v);
      const warState = war && cls === SpriteClass.WORKER ? warAntState(f) : null;
      const task = wkOn && cls === SpriteClass.WORKER ? taskOfVisual(v, f) : TASK_NONE;
      let pool = this.classPools[cls] as Pool;
      let c = counts[cls] as number;
      const dim = isolate !== null && task !== TASK_NONE && task !== isolate && warState === null;
      if (dim) {
        pool = this.dimPool;
        c = dimmed;
        dimmed++;
      } else if (warState !== null) {
        const col = Math.min(colony[i] as number, this.warColonies - 1);
        const idx = col * 2 + (warState.injured ? 1 : 0);
        pool = this.warPools[idx] as Pool;
        c = warCounts[idx] as number;
        warCounts[idx] = c + 1;
        this.warDrawn[col] = (this.warDrawn[col] as number) + 1;
        if (warState.injured) this.warInjured++;
      }
      pool.ensure(c + 1);
      const len = ANT_LENGTH_CM * (CLASS_LENGTH_FACTOR[cls] as number) * boost;
      const s = len / TEX_ANT_W;
      const r = rot[i] as number;
      const px = x[i] as number;
      const py = y[i] as number;
      const p = pool.particles[c] as Particle;
      p.x = px;
      p.y = py;
      p.rotation = r;
      p.scaleX = s;
      p.scaleY = s;
      if (!dim) counts[cls] = (counts[cls] as number) + 1;
      if (
        task !== TASK_NONE &&
        antPx >= WORK_MARK_MIN_ANT_PX &&
        markShown(task, isolate, reduced)
      ) {
        const wp = this.workPools[task] as Pool;
        const k = workCounts[task] as number;
        wp.ensure(k + 1);
        const q = wp.particles[k] as Particle;
        q.x = px;
        q.y = py - markLiftCm;
        q.scaleX = markScale;
        q.scaleY = markScale;
        workCounts[task] = k + 1;
      }
      if (warState?.fighting === true) {
        this.fightPool.ensure(fights + 1);
        const q = this.fightPool.particles[fights] as Particle;
        q.x = px;
        q.y = py;
        const sc = (FIGHT_RING_CM * boost) / TEX_MARKER;
        q.scaleX = sc;
        q.scaleY = sc;
        fights++;
      }
      const crumb = cls === SpriteClass.WORKER ? crumbOf(v, f) : Crumb.NONE;
      if (crumb !== Crumb.NONE) {
        const cp = this.crumbPools[crumb - 1] as Pool;
        const k = crumbs[crumb - 1] as number;
        cp.ensure(k + 1);
        const q = cp.particles[k] as Particle;
        q.x = px + Math.cos(r) * CRUMB_OFFSET_CM * boost;
        q.y = py + Math.sin(r) * CRUMB_OFFSET_CM * boost;
        const sc = (CRUMB_CM * boost) / TEX_CRUMB;
        q.scaleX = sc;
        q.scaleY = sc;
        crumbs[crumb - 1] = k + 1;
      }
      const marker = markerOf(v, f);
      if (marker !== Marker.NONE) {
        const mp = this.markerPools[marker - 1] as Pool;
        const k = markers[marker - 1] as number;
        mp.ensure(k + 1);
        const q = mp.particles[k] as Particle;
        q.x = px;
        q.y = py;
        const sc = ((MARKER_CM[marker] as number) * boost) / TEX_MARKER;
        q.scaleX = sc;
        q.scaleY = sc;
        markers[marker - 1] = k + 1;
      }
    }
    for (let k = 0; k < SPRITE_CLASS_COUNT; k++) {
      const used = k === SpriteClass.WORKER && war ? 0 : (counts[k] as number);
      (this.classPools[k] as Pool).use(used);
    }
    for (let k = 0; k < this.warPools.length; k++)
      (this.warPools[k] as Pool).use(warCounts[k] as number);
    this.fightPool.use(fights);
    this.dimPool.use(dimmed);
    counts[SpriteClass.WORKER] = (counts[SpriteClass.WORKER] as number) + dimmed;
    let marksDrawn = 0;
    for (let k = 0; k < WORK_MARK_TASKS; k++) {
      (this.workPools[k] as Pool).use(workCounts[k] as number);
      marksDrawn += workCounts[k] as number;
    }
    this.workDrawn = marksDrawn;
    this.warFighting = fights;
    for (let k = 0; k < 2; k++) (this.crumbPools[k] as Pool).use(crumbs[k] as number);
    for (let k = 0; k < MARKER_COUNT - 1; k++)
      (this.markerPools[k] as Pool).use(markers[k] as number);
  }

  // ------------------------------------------------------------------ world layers

  private drawGround(): void {
    const { worldW, worldH } = this.cam;
    const g = this.ground;
    g.clear();
    g.rect(0, 0, worldW, worldH).fill(COLORS.ground);
    // Chunk borders (128 cm) as 1 px hairlines: they make pan and zoom readable.
    for (let x = FIELD_CHUNK_CM; x < worldW; x += FIELD_CHUNK_CM) g.moveTo(x, 0).lineTo(x, worldH);
    for (let y = FIELD_CHUNK_CM; y < worldH; y += FIELD_CHUNK_CM) g.moveTo(0, y).lineTo(worldW, y);
    g.stroke({ width: 1, color: COLORS.grid, alpha: 0.5, pixelLine: true });
    g.rect(0, 0, worldW, worldH).stroke({
      width: 2,
      color: COLORS.border,
      alpha: 1,
      pixelLine: true,
    });
  }

  private layoutDensitySprite(): void {
    this.densitySprite.position.set(0, 0);
    this.densitySprite.width = this.cam.worldW;
    this.densitySprite.height = this.cam.worldH;
  }

  private pileRadii(): number[] {
    const w = this.worldObjects;
    if (w === null) return [];
    return w.piles.map((p, i) => {
      const r = (p.radiusPu / PU_PER_CM) * Math.sqrt(this.pileShare(p, i));
      return Math.round(r * 1000) / 1000;
    });
  }

  /** Stock as a share of capacity (the largest stock seen when the sim sends no capacity). */
  private pileShare(p: { amount: number; capUg?: number }, i: number): number {
    const cap = Math.max(this.pileMax[i] || 1, p.capUg ?? 0, 1);
    return Math.min(1, Math.max(0, p.amount) / cap);
  }

  private pileFill(): number[] {
    const w = this.worldObjects;
    if (w === null) return [];
    return w.piles.map((p, i) => Math.round(this.pileShare(p, i) * 1000) / 1000);
  }

  private drawObjects(): void {
    this.objectsZoom = this.cam.zoom;
    const g = this.objects;
    g.clear();
    const w = this.worldObjects;
    if (this.frame !== null) {
      this.drawNest(this.frame);
      this.roomsKey = '';
      return;
    }
    if (w === null) return;
    const minCm = MIN_PILE_PX / this.cam.zoom;
    const px = 1 / this.cam.zoom;
    const radii = this.pileRadii();
    w.piles.forEach((p, i) => {
      if (p.layer !== this.viewLayer || p.amount <= 0) return;
      const cx = p.x / PU_PER_CM;
      const cy = p.y / PU_PER_CM;
      const prey = p.nutrient === Nutrient.PREY;
      const fill = prey ? COLORS.prey : COLORS.food;
      const edge = prey ? COLORS.preyEdge : COLORS.foodEdge;
      const full = Math.max(p.radiusPu / PU_PER_CM, minCm);
      const r = Math.max(radii[i] as number, minCm);
      // capacity: a thin outline of the full-pile size; stock: the filled shape inside it
      pileShape(g, prey, cx, cy, full);
      g.stroke({ width: 1 * px, color: fill, alpha: 0.55 });
      pileShape(g, prey, cx, cy, r);
      g.fill({ color: fill, alpha: 0.9 });
      pileShape(g, prey, cx, cy, r);
      g.stroke({ width: 1.5 * px, color: edge });
    });
    if (this.viewLayer !== 0) return;
    for (const e of w.entrances) {
      if (e.layer !== 0) continue;
      const cx = e.x / PU_PER_CM;
      const cy = e.y / PU_PER_CM;
      const r = Math.max(NEST_RADIUS_CM, MIN_NEST_PX * px);
      g.circle(cx, cy, r * 1.35).fill({ color: COLORS.entranceRing, alpha: 0.25 });
      g.circle(cx, cy, r).fill(COLORS.entranceHole);
      g.circle(cx, cy, r).stroke({ width: 3 * px, color: COLORS.entranceRing });
    }
    // midden of each nest (surface point where corpses are dumped): a ring with a cross
    for (const n of w.nests ?? []) {
      const cx = n.middenX / PU_PER_CM;
      const cy = n.middenY / PU_PER_CM;
      const r = Math.max(1.2, 6 * px);
      g.circle(cx, cy, r).stroke({ width: 1.5 * px, color: COLORS.midden, alpha: 0.8 });
      g.moveTo(cx - r * 0.6, cy - r * 0.6).lineTo(cx + r * 0.6, cy + r * 0.6);
      g.moveTo(cx - r * 0.6, cy + r * 0.6).lineTo(cx + r * 0.6, cy - r * 0.6);
      g.stroke({ width: 1.5 * px, color: COLORS.midden, alpha: 0.8 });
    }
  }

  private drawPreviews(nowMs: number): void {
    const list = this.previews.list;
    if (list.length === 0 && !this.previewDrawn) return;
    this.previews.prune(nowMs);
    const g = this.previewGfx;
    g.clear();
    this.previewDrawn = this.previews.list.length > 0;
    for (const p of this.previews.list) {
      const alpha = this.previews.alpha(p, nowMs);
      // a hidden overlay hides its pending strokes too
      if (alpha <= 0 || !this.visibleTypes.has(p.type)) continue;
      const pts = p.pointsCm;
      if (pts.length <= 2) {
        g.circle(pts[0] as number, pts[1] as number, p.radiusCm).fill({ color: p.color, alpha });
        continue;
      }
      g.moveTo(pts[0] as number, pts[1] as number);
      for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i] as number, pts[i + 1] as number);
      g.stroke({
        width: p.radiusCm * 2,
        color: p.color,
        alpha,
        // butt: batches of one stroke share their end points, round caps would double the alpha
        cap: 'butt',
        join: 'round',
      });
    }
  }

  private warNestCount(): number {
    return (this.worldObjects?.entrances ?? []).filter(
      (e) => e.layer === 0 && e.colony < this.warColonies,
    ).length;
  }

  /**
   * War nest markers on the surface: a ring in the colony tint whose shape differs per colony,
   * a raid-pressure arc around it (a share of the full turn, in warm white with a dark keyline,
   * so it is not mistaken for a colony tint), a cross when the nest is raided out, and the colony
   * name beside it. Redrawn every frame: a few shapes.
   */
  private drawWarNests(): void {
    const g = this.warGfx;
    const show = this.warColonies > 0 && this.viewLayer === 0;
    if (!show) {
      if (this.warDrawnGfx) {
        g.clear();
        for (const t of this.warTexts) t.visible = false;
        this.warDrawnGfx = false;
      }
      return;
    }
    g.clear();
    this.warDrawnGfx = true;
    const zoom = this.cam.zoom;
    const px = 1 / zoom;
    const r = Math.max(NEST_RADIUS_CM, MIN_NEST_PX * px);
    const names = this.labels.colonyNames;
    const used = new Set<number>();
    for (const e of this.worldObjects?.entrances ?? []) {
      if (e.layer !== 0 || e.colony >= this.warColonies) continue;
      const cx = e.x / PU_PER_CM;
      const cy = e.y / PU_PER_CM;
      const style = colonyStyle(e.colony);
      nestShape(g, e.colony, cx, cy, r * 1.7);
      g.stroke({ width: 5 * px, color: 0x000000, alpha: 0.7 });
      nestShape(g, e.colony, cx, cy, r * 1.7);
      g.stroke({ width: 3 * px, color: style.tint });
      const nest = this.warNests.find((n) => n.colony === e.colony);
      if (nest !== undefined && nest.pressureQ8 > 0) {
        const sweep = Math.min(1, nest.pressureQ8 / 255) * Math.PI * 2;
        const ar = r * 2.5;
        g.moveTo(cx + Math.cos(-Math.PI / 2) * ar, cy + Math.sin(-Math.PI / 2) * ar);
        g.arc(cx, cy, ar, -Math.PI / 2, -Math.PI / 2 + sweep);
        g.stroke({ width: 6 * px, color: 0x000000, alpha: 0.7, cap: 'butt' });
        g.moveTo(cx + Math.cos(-Math.PI / 2) * ar, cy + Math.sin(-Math.PI / 2) * ar);
        g.arc(cx, cy, ar, -Math.PI / 2, -Math.PI / 2 + sweep);
        g.stroke({ width: 3 * px, color: 0xfff2a8, cap: 'butt' });
      }
      if (nest?.nestState === NestWarState.RAIDED_OUT) {
        const k = r * 1.2;
        g.moveTo(cx - k, cy - k).lineTo(cx + k, cy + k);
        g.moveTo(cx - k, cy + k).lineTo(cx + k, cy - k);
        g.stroke({ width: 3 * px, color: 0xffffff });
      }
      let text = this.warTexts[e.colony];
      if (text === undefined) {
        text = new Text({
          text: '',
          style: {
            fontFamily: 'system-ui, sans-serif',
            fontSize: 13,
            fontWeight: '700',
            fill: COLORS.labelFill,
            stroke: { color: COLORS.labelStroke, width: 4, join: 'round' },
          },
        });
        text.anchor.set(0.5, 1);
        this.labelLayer.addChild(text);
        this.warTexts[e.colony] = text;
      }
      const want = names?.[e.colony] ?? style.letter;
      if (text.text !== want) text.text = want;
      const s = this.toScreen(cx, cy);
      text.visible = true;
      text.position.set(
        Math.round(s.x),
        Math.round(s.y - Math.max(r * 2.5 * zoom, MIN_NEST_PX * 2.5) - 6),
      );
      used.add(e.colony);
    }
    this.warTexts.forEach((t, i) => {
      if (!used.has(i)) t.visible = false;
    });
  }

  /** Replace the drawn texts (a language switch); the next frame redraws them. */
  setLabels(labels: NonNullable<RendererOptions['labels']>): void {
    this.labels = labels;
    this.labelText = labels.nest;
    if (this.nestLabel !== null && this.nestLabel.text !== labels.nest) {
      this.nestLabel.text = labels.nest;
    }
  }

  /**
   * Switch the canvas palette live (UX-S1): the ground, piles, overlay chunks, ant and crumb
   * textures and the canvas texts are redrawn in the colours of `theme`. Sim state is untouched.
   */
  setTheme(theme: CanvasTheme): void {
    applyCanvasTheme(theme);
    this.predators?.setTheme(theme);
    this.app.renderer.background.color = COLORS.background;
    const old = this.textures;
    const next = makeTextures(this.app);
    this.textures = next;
    const swap = (pools: Pool[], ts: Texture[]): void =>
      pools.forEach((p, i) => p.setTexture(ts[i] as Texture));
    swap(this.classPools, next.classes);
    this.dimPool.setTexture(next.classes[SpriteClass.WORKER] as Texture);
    swap(this.crumbPools, next.crumbs);
    swap(this.markerPools, next.markers);
    swap(this.dotPools, next.dots);
    swap(this.warPools, next.warWorkers);
    swap(this.warDotPools, next.warDots);
    this.fightPool.setTexture(next.fight);
    // freed after the next frame: the GPU bind groups still hold them until then
    this.retired.push(
      ...old.classes,
      ...old.crumbs,
      ...old.markers,
      ...old.dots,
      ...old.warWorkers,
      ...old.warDots,
      old.fight,
    );
    this.drawGround();
    this.terrainView.setTheme(theme);
    this.objectsZoom = 0; // the next frame redraws piles and entrances
    this.markDrawn = true; // and the site marker
    for (const c of this.chunks.values()) {
      retintRgba(c.rgba, this.overlayColor(c.type));
      c.source.update();
    }
    for (const t of [this.nestLabel, ...this.warTexts]) {
      if (t == null) continue;
      t.style.fill = COLORS.labelFill;
      t.style.stroke = { color: COLORS.labelStroke, width: 4, join: 'round' };
    }
  }

  /** Screen-space text (constant size): the nest label next to the entrance. */
  private drawLabels(): void {
    if (this.frame !== null) {
      if (this.nestLabel) this.nestLabel.visible = false;
      this.drawNestLabels(this.frame);
      return;
    }
    if (this.nestLabelsShown.length > 0) {
      for (const t of this.nestTexts.values()) t.visible = false;
      this.nestLabelsShown = [];
    }
    const w = this.worldObjects;
    const e = w?.entrances.find((x) => x.layer === 0);
    if (this.labelText === '' || e === undefined || this.warColonies > 0) {
      if (this.nestLabel) this.nestLabel.visible = false;
      return;
    }
    if (this.nestLabel === null) {
      this.nestLabel = new Text({
        text: this.labelText,
        style: {
          fontFamily: 'system-ui, sans-serif',
          fontSize: 13,
          fontWeight: '700',
          fill: COLORS.labelFill,
          stroke: { color: COLORS.labelStroke, width: 4, join: 'round' },
        },
      });
      this.nestLabel.anchor.set(0.5, 1);
      this.labelLayer.addChild(this.nestLabel);
    }
    const s = this.toScreen(e.x / PU_PER_CM, e.y / PU_PER_CM);
    const r = Math.max(NEST_RADIUS_CM * this.cam.zoom, MIN_NEST_PX);
    this.nestLabel.visible = true;
    this.nestLabel.position.set(Math.round(s.x), Math.round(s.y - r - 4));
  }

  // ------------------------------------------------------------------ nest view

  /**
   * Soil nest view: room outlines and climate fill (only when something changed), then the
   * portal, blueprint preview and cell marker (every frame, they are a few shapes). On the
   * surface: the founding site marker.
   */
  private drawSoilOverlays(): void {
    const g = this.markGfx;
    const f = this.frame;
    // nothing to draw on a legacy nest or on the surface without a site marker: leave it empty
    if ((f === null ? this.siteMarker === null : f.soil !== true) && !this.markDrawn) return;
    g.clear();
    this.markDrawn = f?.soil === true || (f === null && this.siteMarker !== null);
    const px = 1 / this.cam.zoom;
    if (f === null) {
      const s = this.siteMarker;
      if (s !== null && this.viewLayer === 0) {
        const r = Math.max(2, 9 * px);
        g.circle(s.x, s.y, r).stroke({ width: 3 * px, color: 0x000000, alpha: 0.7 });
        g.circle(s.x, s.y, r).stroke({ width: 1.5 * px, color: COLORS.siteMarker });
        g.moveTo(s.x - r * 1.6, s.y).lineTo(s.x + r * 1.6, s.y);
        g.moveTo(s.x, s.y - r * 1.6).lineTo(s.x, s.y + r * 1.6);
        g.stroke({ width: 1.5 * px, color: COLORS.siteMarker });
      }
      return;
    }
    if (f.soil !== true) return;
    const key = `${this.soilStore.revision}|${this.climate}|${Math.round(Math.log2(this.cam.zoom) * 4)}`;
    if (key !== this.roomsKey) {
      this.roomsKey = key;
      this.soilView.drawRooms(this.viewLayer, this.climate, this.cam.zoom);
    }
    // entrance: a dark ring on the ground line
    const pr = Math.max(PORTAL_RADIUS_CM, MIN_NEST_PX * px * 0.6);
    g.circle(f.portalX, f.portalY, pr).stroke({ width: 3 * px, color: COLORS.entranceRing });
    const p = this.bpPreview;
    if (p !== null) {
      const color =
        p.kind === 'dig'
          ? 0xf0e442
          : p.kind === 'unmark'
            ? 0xcc79a7
            : p.kind === 'seal'
              ? 0xe69f00
              : 0x56b4e9;
      const { x0, y0, x1, y1 } = p.rect;
      g.rect(x0, y0, x1 - x0, y1 - y0).fill({ color, alpha: 0.28 });
      g.rect(x0, y0, x1 - x0, y1 - y0).stroke({ width: 3.5 * px, color: 0x000000, alpha: 0.8 });
      g.rect(x0, y0, x1 - x0, y1 - y0).stroke({ width: 2 * px, color });
    }
    const c = this.cellMarker;
    if (c !== null) {
      g.rect(c.x, c.y, 1, 1).stroke({ width: 3.5 * px, color: 0x000000 });
      g.rect(c.x, c.y, 1, 1).stroke({ width: 1.8 * px, color: 0xffffff });
    }
  }

  /** Soil, surface strip, tunnel stub, chamber, zones, store gauges and portal, nest frame cm. */
  private drawNest(f: NestFrame): void {
    const g = this.nestGfx;
    g.clear();
    const px = 1 / this.cam.zoom;
    const { chamber: c } = f;
    const x0 = -f.offX;
    const y0 = -f.offY;
    if (f.soil === true) {
      // the soil sprites draw the section; this is only what shows before a chunk arrives
      g.rect(x0, y0, f.worldW, f.worldH).fill(COLORS.nestSoil);
      return;
    }
    g.rect(x0, y0, f.worldW, f.worldH).fill(COLORS.nestSoil);
    // faint strata: soil gets darker with depth
    const bandH = Math.max(6, f.worldH / 8);
    for (let y = bandH; y < f.worldH; y += 2 * bandH) {
      g.rect(x0, y0 + y, f.worldW, bandH).fill({ color: COLORS.nestSoilDeep, alpha: 0.35 });
    }
    g.rect(x0, y0, f.worldW, f.surfaceY - y0).fill(COLORS.nestSurface);
    g.moveTo(x0, f.surfaceY).lineTo(x0 + f.worldW, f.surfaceY);
    g.stroke({ width: 2 * px, color: COLORS.nestSurfaceEdge });
    // tunnel stub from the surface line to the portal
    const tx = f.portalX - TUNNEL_WIDTH_CM / 2;
    g.rect(tx, f.surfaceY, TUNNEL_WIDTH_CM, Math.max(0, c.y0 - f.surfaceY) + 0.01).fill(
      COLORS.nestChamber,
    );
    g.moveTo(tx, f.surfaceY).lineTo(tx, c.y0);
    g.moveTo(tx + TUNNEL_WIDTH_CM, f.surfaceY).lineTo(tx + TUNNEL_WIDTH_CM, c.y0);
    g.stroke({ width: 2 * px, color: COLORS.nestWall });
    // chamber
    g.rect(c.x0, c.y0, c.x1 - c.x0, c.y1 - c.y0).fill(COLORS.nestChamber);
    const nest = this.nestOf(this.viewLayer);
    const zones = nest === undefined ? [] : zoneRects(nest);
    for (const z of zones) {
      g.rect(z.x, z.y, z.w, z.h).fill({ color: z.color, alpha: ZONE_FILL_ALPHA });
    }
    for (const z of zones) {
      g.rect(z.x, z.y, z.w, z.h).stroke({ width: 1.5 * px, color: z.color, alpha: 0.9 });
    }
    g.rect(c.x0, c.y0, c.x1 - c.x0, c.y1 - c.y0).stroke({ width: 3 * px, color: COLORS.nestWall });
    // store gauges: sugar (sky blue disc-like bar) and prey (vermillion), outline = full scale
    const store = zones.find((z) => z.kind === ZoneKind.STORE);
    if (store !== undefined) {
      const gauges = storeGauges(store, this.stores[0], this.stores[1]);
      const colors = [COLORS.food, COLORS.prey] as const;
      gauges.forEach((gr, i) => {
        const color = colors[i] as number;
        g.rect(gr.x, gr.y, gr.w, gr.h).fill({ color: COLORS.nestChamber, alpha: 0.8 });
        if (gr.fillH > 0) g.rect(gr.x, gr.fillY, gr.w, gr.fillH).fill(color);
        g.rect(gr.x, gr.y, gr.w, gr.h).stroke({
          width: 1.5 * px,
          color: i === 0 ? COLORS.foodEdge : COLORS.preyEdge,
        });
        g.moveTo(gr.x - 0.4, gr.targetY).lineTo(gr.x + gr.w + 0.4, gr.targetY);
        g.stroke({ width: 2 * px, color: 0xffffff });
      });
    }
    // portal: dark hole with a ring, as the entrance on the surface
    const r = Math.max(PORTAL_RADIUS_CM, MIN_NEST_PX * px * 0.6);
    g.circle(f.portalX, f.portalY, r).fill(COLORS.entranceHole);
    g.circle(f.portalX, f.portalY, r).stroke({ width: 3 * px, color: COLORS.entranceRing });
  }

  private nestText(key: string, text: string, size: number): Text {
    let t = this.nestTexts.get(key);
    if (t !== undefined && t.text !== text) t.text = text;
    if (t === undefined) {
      t = new Text({
        text,
        style: {
          fontFamily: 'system-ui, sans-serif',
          fontSize: size,
          fontWeight: '700',
          fill: 0xffffff,
          stroke: { color: 0x000000, width: 4, join: 'round' },
        },
      });
      t.anchor.set(0, 0);
      this.labelLayer.addChild(t);
      this.nestTexts.set(key, t);
    }
    return t;
  }

  /** Zone names, the surface strip and the gauge names: constant-size screen text. */
  private drawNestLabels(f: NestFrame): void {
    const nest = this.nestOf(this.viewLayer);
    const shown: string[] = [];
    const keep = new Set<string>();
    const place = (
      key: string,
      text: string | undefined,
      size: number,
      xCm: number,
      yCm: number,
      maxPx: number,
      dy = 0,
    ): void => {
      if (text === undefined || text === '') return;
      const t = this.nestText(key, text, size);
      const s = this.toScreen(xCm + f.offX, yCm + f.offY);
      const x = Math.round(s.x + 4);
      const y = Math.round(s.y + 3 + dy);
      const s2 = this.app.screen;
      // a label never sits under a button: it hides while the top bar, a panel or the dock covers it
      const fits =
        t.width <= maxPx &&
        !overlapsInsets(
          { x, y, w: t.width, h: t.height },
          { w: s2.width, h: s2.height },
          this.insets,
        );
      t.visible = fits;
      if (!fits) return;
      t.position.set(x, y);
      keep.add(key);
      shown.push(text);
    };
    const zoom = this.cam.zoom;
    place(
      'surface',
      this.labels.surface,
      12,
      f.portalX + TUNNEL_WIDTH_CM / 2,
      f.surfaceY - 16 / zoom,
      f.worldW * zoom,
      0,
    );
    const zones = nest === undefined ? [] : zoneRects(nest);
    zones.forEach((z, i) => {
      const name = ZONE_NAMES[z.kind];
      place(
        `zone${i}`,
        name === undefined ? undefined : this.labels.zones?.[name],
        12,
        z.x,
        z.y,
        z.w * zoom - 8,
      );
    });
    if (f.soil === true) this.placeSoilLabels(place);
    const store = zones.find((z) => z.kind === ZoneKind.STORE);
    if (store !== undefined) {
      const gauges = storeGauges(store, this.stores[0], this.stores[1]);
      place(
        'sugar',
        this.labels.sugar,
        10,
        gauges[0].x,
        gauges[0].y + gauges[0].h,
        gauges[0].w * zoom,
        0,
      );
      place(
        'prey',
        this.labels.prey,
        10,
        gauges[1].x,
        gauges[1].y + gauges[1].h,
        gauges[1].w * zoom,
        0,
      );
    }
    for (const [key, t] of this.nestTexts) if (!keep.has(key)) t.visible = false;
    this.nestLabelsShown = shown;
  }

  /** Room names with their climate value, and the blueprint preview text, over the soil view. */
  private placeSoilLabels(
    place: (
      key: string,
      text: string | undefined,
      size: number,
      xCm: number,
      yCm: number,
      maxPx: number,
      dy?: number,
    ) => void,
  ): void {
    const zoom = this.cam.zoom;
    // the room names are the DOM chips now (nest-detail-view 3.1); the climate value stays here
    const mode = climateOf(this.climate);
    for (const room of this.soilStore.rooms(this.viewLayer)) {
      if (mode !== null && this.labels.climateText !== undefined) {
        place(
          `roomc${room.id}`,
          this.labels.climateText(mode, climateWord(mode, room)),
          11,
          room.x0,
          room.y0,
          (room.x1 - room.x0) * zoom - 8,
        );
      }
    }
    const p = this.bpPreview;
    const stats = p === null ? null : this.blueprintStats(p.rect);
    if (p !== null && stats !== null && this.labels.previewText !== undefined) {
      place(
        'preview',
        this.labels.previewText(p.kind, stats),
        12,
        p.rect.x0,
        p.rect.y0,
        Math.max(160, (p.rect.x1 - p.rect.x0) * zoom),
        -18,
      );
    }
  }

  private drawRing(): void {
    const g = this.ring;
    g.clear();
    if (this.ringAt === null || this.ringRadiusCm <= 0) return;
    const r = Math.max(2, this.ringRadiusCm * this.cam.zoom);
    g.circle(this.ringAt.x, this.ringAt.y, r).stroke({
      width: 3,
      color: COLORS.ringOutline,
      alpha: 0.8,
    });
    g.circle(this.ringAt.x, this.ringAt.y, r).stroke({ width: 1.5, color: COLORS.ring });
  }

  // ------------------------------------------------------------------ overlay chunks

  private upsertChunk(key: number, type: number, cx: number, cy: number, data: Uint8Array): void {
    let c = this.chunks.get(key);
    if (c === undefined) {
      const rgba = new Uint8Array(FIELD_CHUNK_BYTES * 4);
      const source = new BufferImageSource({
        resource: rgba,
        width: FIELD_CHUNK_CELLS,
        height: FIELD_CHUNK_CELLS,
        format: 'rgba8unorm',
        alphaMode: 'premultiplied-alpha',
        scaleMode: 'linear', // smooth texels: 2 cm cells are 24 px blocks at the closest zoom
      });
      const sprite = new Sprite(new Texture({ source }));
      sprite.position.set(cx * FIELD_CHUNK_CM, cy * FIELD_CHUNK_CM);
      sprite.width = FIELD_CHUNK_CM;
      sprite.height = FIELD_CHUNK_CM;
      this.overlayLayer.addChild(sprite);
      c = { sprite, source, rgba, type };
      this.chunks.set(key, c);
    }
    fieldBytesToRgba(data, this.overlayColor(type), OVERLAY_MAX_ALPHA, c.rgba);
    c.source.update();
  }

  private dropChunk(key: number): void {
    const c = this.chunks.get(key);
    if (c === undefined) return;
    c.sprite.destroy({ texture: true, textureSource: true });
    this.chunks.delete(key);
  }
}

function padRect(r: RectCm, pad: number): RectCm {
  return { x0: r.x0 - pad, y0: r.y0 - pad, x1: r.x1 + pad, y1: r.y1 + pad };
}

function makeDensitySource(grid: DensityGrid): BufferImageSource {
  return new BufferImageSource({
    resource: grid.rgba,
    width: grid.cols,
    height: grid.rows,
    format: 'rgba8unorm',
    alphaMode: 'premultiplied-alpha',
    scaleMode: 'linear',
  });
}

interface Textures {
  /** One per `SpriteClass`: all drawn in a 64 x 40 frame pointing +x. */
  classes: Texture[];
  /** Sugar, prey. */
  crumbs: Texture[];
  /** Starving, hungry, stalled. */
  markers: Texture[];
  /** One white-tinted-by-colour dot per `SpriteClass`. */
  dots: Texture[];
  /** War workers: per colony a normal and an injured look (index colony * 2 + injured). */
  warWorkers: Texture[];
  /** War dots per colony. */
  warDots: Texture[];
  /** Fighting ring. */
  fight: Texture;
}

/** Draw order at close zoom: brood and corpses first, workers, the queen last. */
const CLOSE_DRAW_ORDER: readonly number[] = [
  SpriteClass.CORPSE,
  SpriteClass.EGG,
  SpriteClass.PUPA,
  SpriteClass.LARVA,
  SpriteClass.WORKER,
  SpriteClass.QUEEN,
];

function makeTextures(app: Application): Textures {
  const classes: Texture[] = [];
  classes[SpriteClass.WORKER] = antTexture(app, ANT_BODY, ANT_HALO);
  classes[SpriteClass.QUEEN] = antTexture(app, COLORS.queenBody, COLORS.queenHalo);
  // a corpse is a pale body in a dark outline: the reverse of a live worker
  classes[SpriteClass.CORPSE] = antTexture(app, COLORS.corpseBody, COLORS.corpseHalo);
  classes[SpriteClass.EGG] = broodTexture(app, 'egg');
  classes[SpriteClass.LARVA] = broodTexture(app, 'larva');
  classes[SpriteClass.PUPA] = broodTexture(app, 'pupa');
  return {
    classes,
    crumbs: [discTexture(app, COLORS.food), diamondTexture(app, COLORS.prey)],
    markers: [
      markerTexture(app, COLORS.markerStarving, false),
      markerTexture(app, COLORS.markerHungry, false),
      markerTexture(app, COLORS.markerStalled, true),
    ],
    dots: [
      dotTexture(app, COLORS.ant),
      dotTexture(app, COLORS.queenHalo),
      dotTexture(app, COLORS.egg),
      dotTexture(app, COLORS.larva),
      dotTexture(app, COLORS.pupa),
      dotTexture(app, COLORS.corpseBody),
    ],
    warWorkers: COLONY_STYLES.flatMap((st) => [
      warAntTexture(app, st, false),
      warAntTexture(app, st, true),
    ]),
    warDots: COLONY_STYLES.map((st) => dotTexture(app, st.tint)),
    fight: fightTexture(app),
  };
}

/**
 * A war ant: the usual dark body in a halo of the colony tint, plus a body mark that tells the
 * colonies apart without colour (a gaster band, a head ring or a thorax dot). An injured ant is
 * the same shape with a dimmed, thinner halo.
 */
function warAntTexture(app: Application, style: ColonyStyle, injured: boolean): Texture {
  const g = new Graphics();
  const halo = injured ? injuredTint(style) : style.tint;
  drawAnt(g, halo, injured ? 3 : 5);
  drawAnt(g, style.body, 0);
  const cy = TEX_ANT_H / 2;
  if (style.mark === 'banded') g.rect(8, cy - 8, 7, 16).fill(halo);
  else if (style.mark === 'ringed') g.circle(48, cy, 6).stroke({ width: 2.5, color: halo });
  else if (style.mark === 'dotted') g.circle(34, cy, 3.5).fill(halo);
  const frame = new Rectangle(0, 0, TEX_ANT_W, TEX_ANT_H);
  const t = app.renderer.generateTexture({ target: g, resolution: 2, frame });
  g.destroy();
  return t;
}

/**
 * The nine work badges: a dark plate with a light rim and the task's shape in its colour, the same
 * in both themes (design 3.2). The shapes are the protocol's `BADGE_SHAPES`, which the HUD legend
 * draws too.
 */
function makeWorkTextures(app: Application): Texture[] {
  const c = TEX_WORK / 2;
  const k = 14.2 / BADGE_PLATE_R; // px per badge unit
  return BADGE_SHAPES.map((shape, task) => {
    const g = new Graphics();
    const color = WORK_MARK_COLORS[task] as number;
    const w = BADGE_STROKE_W * k;
    g.circle(c, c, 14.2)
      .fill(WORK_MARK_PLATE)
      .stroke({ width: BADGE_RIM_W * k, color: WORK_MARK_RIM });
    for (const [kind, ...n] of shape) {
      const r = (n[0] as number) * k;
      if (kind === BadgePart.DISC) g.circle(c, c, r).fill(color);
      else if (kind === BadgePart.RING) g.circle(c, c, r).stroke({ width: w, color });
      else if (kind === BadgePart.POLY)
        g.poly(
          n.map((v) => c + v * k),
          true,
        ).fill(color);
      else {
        for (let i = 0; i < n.length; i += 4)
          g.moveTo(c + (n[i] as number) * k, c + (n[i + 1] as number) * k).lineTo(
            c + (n[i + 2] as number) * k,
            c + (n[i + 3] as number) * k,
          );
        g.stroke({ width: w * BADGE_LINE_K, color, cap: 'round' });
      }
    }
    const t = app.renderer.generateTexture({
      target: g,
      resolution: 4,
      frame: new Rectangle(0, 0, TEX_WORK, TEX_WORK),
    });
    g.destroy();
    return t;
  });
}

/** Steady double ring around a fighting ant (no animation, so nothing flashes). */
function fightTexture(app: Application): Texture {
  const g = new Graphics();
  const c = TEX_MARKER / 2;
  g.circle(c, c, c - 2).stroke({ width: 5, color: 0x000000, alpha: 0.85 });
  g.circle(c, c, c - 2).stroke({ width: 2.5, color: 0xffffff });
  g.circle(c, c, c - 8).stroke({ width: 2, color: 0xffffff });
  const t = app.renderer.generateTexture({
    target: g,
    resolution: 2,
    frame: new Rectangle(0, 0, TEX_MARKER, TEX_MARKER),
  });
  g.destroy();
  return t;
}

/** Outline of a nest marker: the shape differs per colony (circle, triangle, hexagon, square; P2). */
function nestShape(g: Graphics, colony: number, cx: number, cy: number, r: number): void {
  const sides = [0, 3, 6, 4][Math.min(colony, 3)] as number;
  if (sides === 0) {
    g.circle(cx, cy, r);
    return;
  }
  const pts: number[] = [];
  for (let k = 0; k < sides; k++) {
    const a = -Math.PI / 2 + (k * 2 * Math.PI) / sides;
    pts.push(cx + Math.cos(a) * r * 1.15, cy + Math.sin(a) * r * 1.15);
  }
  g.poly(pts, true);
}

/** Outline of a pile: a disc for sugar, a diamond (rotated square) for prey. */
function pileShape(g: Graphics, prey: boolean, cx: number, cy: number, r: number): void {
  if (!prey) {
    g.circle(cx, cy, r);
    return;
  }
  const d = r * 1.15;
  g.poly([cx, cy - d, cx + d, cy, cx, cy + d, cx - d, cy], true);
}

/**
 * Procedural vector ant pointing +x: gaster, thorax, head, three leg pairs, antennae. The
 * colours are baked in (the sprites are not tinted): a dark body inside a light halo.
 */
function antTexture(app: Application, body: number, halo: number): Texture {
  const g = new Graphics();
  drawAnt(g, halo, 5);
  drawAnt(g, body, 0);
  const frame = new Rectangle(0, 0, TEX_ANT_W, TEX_ANT_H);
  const t = app.renderer.generateTexture({ target: g, resolution: 2, frame });
  g.destroy();
  return t;
}

/** Dark body with a light halo: readable on a yellow trail and on the dark ground. */
const ANT_BODY = 0x33220e;
const ANT_HALO = 0xfff0c0;

function drawAnt(g: Graphics, color: number, grow: number): void {
  const cy = TEX_ANT_H / 2;
  const legs = [
    [28, -1, 20, -14],
    [34, -1, 34, -16],
    [40, -1, 46, -14],
  ] as const;
  for (const [x0, , x1, dy] of legs) {
    g.moveTo(x0, cy)
      .lineTo(x1, cy + dy)
      .moveTo(x0, cy)
      .lineTo(x1, cy - dy);
  }
  g.moveTo(52, cy - 3)
    .lineTo(62, cy - 9)
    .moveTo(52, cy + 3)
    .lineTo(62, cy + 9);
  g.stroke({ width: 1.5 + grow, color, cap: 'round' });
  g.ellipse(14, cy, 13 + grow / 2, 8 + grow / 2).fill(color); // gaster
  g.ellipse(34, cy, 7 + grow / 2, 5 + grow / 2).fill(color); // thorax
  g.circle(48, cy, 6 + grow / 2).fill(color); // head
}

function discTexture(app: Application, color: number): Texture {
  const g = new Graphics().circle(TEX_CRUMB / 2, TEX_CRUMB / 2, TEX_CRUMB / 2 - 1).fill(color);
  const t = app.renderer.generateTexture({ target: g, resolution: 2 });
  g.destroy();
  return t;
}

function dotTexture(app: Application, color: number): Texture {
  const g = new Graphics().ellipse(TEX_DOT_W / 2, TEX_DOT_H / 2, TEX_DOT_W / 2, TEX_DOT_H / 2);
  g.fill(color);
  const t = app.renderer.generateTexture({ target: g, resolution: 4 });
  g.destroy();
  return t;
}

function diamondTexture(app: Application, color: number): Texture {
  const c = TEX_CRUMB / 2;
  const g = new Graphics().poly([c, 0, TEX_CRUMB, c, c, TEX_CRUMB, 0, c], true).fill(color);
  const t = app.renderer.generateTexture({ target: g, resolution: 2 });
  g.destroy();
  return t;
}

/** Ring marker; the stalled one is dashed so shape, not only hue, tells the states apart. */
function markerTexture(app: Application, color: number, dashed: boolean): Texture {
  const g = new Graphics();
  const c = TEX_MARKER / 2;
  const r = c - 2;
  if (dashed) {
    const seg = (Math.PI * 2) / 8;
    for (let k = 0; k < 8; k += 2)
      g.arc(c, c, r, k * seg, (k + 1) * seg).stroke({ width: 3, color });
  } else {
    g.circle(c, c, r).stroke({ width: 3, color });
  }
  const t = app.renderer.generateTexture({
    target: g,
    resolution: 2,
    frame: new Rectangle(0, 0, TEX_MARKER, TEX_MARKER),
  });
  g.destroy();
  return t;
}

/**
 * Brood in the same 64 x 40 frame as the ants: an egg is a small pale oval, a larva a curved
 * row of segments, a pupa a long tan oval with a dark midline.
 */
function broodTexture(app: Application, kind: 'egg' | 'larva' | 'pupa'): Texture {
  const g = new Graphics();
  const cy = TEX_ANT_H / 2;
  if (kind === 'egg') {
    g.ellipse(32, cy, 22, 14).fill(COLORS.egg).stroke({ width: 2, color: 0x8a8a7a });
  } else if (kind === 'larva') {
    const segs = [
      [12, 4],
      [22, 0],
      [32, -2],
      [42, 0],
      [52, 4],
    ] as const;
    for (const [x, dy] of segs) {
      g.circle(x, cy + dy, 9)
        .fill(COLORS.larva)
        .stroke({ width: 2, color: COLORS.larvaEdge });
    }
  } else {
    g.ellipse(32, cy, 30, 12).fill(COLORS.pupa).stroke({ width: 2, color: COLORS.pupaEdge });
    g.moveTo(8, cy).lineTo(56, cy).stroke({ width: 2, color: COLORS.pupaEdge });
  }
  const frame = new Rectangle(0, 0, TEX_ANT_W, TEX_ANT_H);
  const t = app.renderer.generateTexture({ target: g, resolution: 2, frame });
  g.destroy();
  return t;
}
