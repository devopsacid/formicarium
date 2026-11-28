import 'pixi.js/unsafe-eval'; // no eval or new Function: keeps the renderer CSP-safe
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
  FIELD_CHUNK_BYTES,
  FIELD_CHUNK_CELLS,
  FIELD_CHUNK_CM,
  FIELD_OP_DATA,
  HDR_FLAG_PAUSED,
  Hdr,
  PU_PER_CM,
  decodeFieldKey,
  type FieldChunkEntry,
  type SnapshotFrame,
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
  setWorldSize,
  visibleRectCm,
  worldToScreen,
  zoomAbout,
  type CameraState,
  type LodBand,
  type RectCm,
} from './camera.ts';
import { DensityGrid } from './density.ts';
import { OVERLAY_MAX_ALPHA, fieldBytesToRgba, pheromoneColor } from './field-colors.ts';
import { computeAlpha, interpolateAnts, type AntColumns } from './interpolate.ts';
import { StrokePreviews } from './stroke-preview.ts';
import { COLORS } from './tokens.ts';

export interface RendererOptions {
  /** World size in cm; replaced when the worker's `world` message arrives. */
  worldWidthCm: number;
  worldHeightCm: number;
  background?: number;
  /** Text drawn in the view; the page passes its (translated) strings. */
  labels?: { nest: string };
  /** `prefers-reduced-motion`: previews vanish instead of fading. */
  reducedMotion?: boolean;
}

/** Numbers the e2e tests and the HUD read. */
export interface RenderInfo {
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
  /** Brush stroke previews still shown. */
  previews: number;
}

const TEX_ANT_W = 64;
const TEX_ANT_H = 40;
const TEX_CRUMB = 16;
const TEX_DOT_W = 4;
const TEX_DOT_H = 2;
/** Food crumb carried at the ant's mandibles, cm. */
const CRUMB_CM = 0.2;
const CRUMB_OFFSET_CM = 0.3;
const MIN_PILE_PX = 3;
/** The nest entrance is drawn at least this big (screen px radius) and labelled. */
const MIN_NEST_PX = 10;
const NEST_RADIUS_CM = 3;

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
    private readonly texture: Texture,
  ) {}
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
export class Renderer {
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
  private readonly closePool: Pool;
  private readonly carryPool: Pool;
  private readonly midPool: Pool;
  private readonly chunks = new Map<number, OverlayChunk>();
  private visibleTypes = new Set<number>();
  private worldObjects: WorldObjects | null = null;
  private pileMax: number[] = [];
  private objectsZoom = 0;
  private lod: LodBand = 'far';
  private cols: AntColumns = {
    x: new Float32Array(0),
    y: new Float32Array(0),
    rot: new Float32Array(0),
    carrying: new Uint8Array(0),
  };
  private lastSeq = -1;
  private arrivalMs = 0;
  private ringRadiusCm = 0;
  private ringAt: { x: number; y: number } | null = null;
  private lastView = { x: -1, y: -1, zoom: -1 };
  private onViewChange: ((cam: CameraState) => void) | null = null;

  private constructor(
    app: Application,
    cam: CameraState,
    textures: { ant: Texture; crumb: Texture; dot: Texture },
    options: RendererOptions,
  ) {
    this.app = app;
    this.cam = cam;
    this.previews = new StrokePreviews(() => options.reducedMotion === true);
    this.labelText = options.labels?.nest ?? '';
    this.canvas = app.canvas;
    this.closePool = new Pool(makeContainer(textures.ant, true, false), textures.ant);
    this.carryPool = new Pool(makeContainer(textures.crumb, false, false), textures.crumb);
    this.midPool = new Pool(makeContainer(textures.dot, true, true), textures.dot);
    this.densityGrid = new DensityGrid(cam.worldW, cam.worldH);
    this.densitySource = makeDensitySource(this.densityGrid);
    this.densitySprite = new Sprite(new Texture({ source: this.densitySource }));
    this.densitySprite.visible = false;
    const wl = this.worldLayer;
    wl.addChild(
      this.ground,
      this.overlayLayer,
      this.previewGfx,
      this.objects,
      this.densitySprite,
      this.midPool.container,
      this.closePool.container,
      this.carryPool.container,
    );
    app.stage.addChild(wl, this.labelLayer, this.ring);
    this.midPool.container.visible = false;
    this.closePool.container.visible = false;
    this.carryPool.container.visible = false;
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
    const ant = antTexture(app);
    const crumb = discTexture(app, COLORS.food);
    const dot = dotTexture(app);
    const cam = createCamera(
      options.worldWidthCm,
      options.worldHeightCm,
      app.screen.width,
      app.screen.height,
    );
    return new Renderer(app, cam, { ant, crumb, dot }, options);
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
    this.cam = zoomAbout(this.cam, factor, sx, sy);
  }

  /** Back to the whole world, centred (key 0 / Home). */
  resetView(): void {
    this.cam = fitCamera(this.cam);
  }

  /** Current zoom as the "whole world fits" zoom, for the page (scale bar, reset button). */
  get isFitted(): boolean {
    return this.cam.zoom <= minZoom(this.cam) * 1.0001;
  }

  screenToWorld(sx: number, sy: number): { x: number; y: number } {
    return screenToWorld(this.cam, sx, sy);
  }

  /** Debug and test hook: jump to an exact zoom (px per cm) about the view centre. */
  setZoom(zoom: number): void {
    this.cam = zoomAbout(this.cam, zoom / this.cam.zoom, this.cam.viewW / 2, this.cam.viewH / 2);
  }

  get visibleRect(): RectCm {
    return visibleRectCm(this.cam);
  }

  // ------------------------------------------------------------------ world data

  /** World size, entrances and piles from the worker (`world` message). */
  setWorld(world: WorldObjects): void {
    const w = world.widthPu / PU_PER_CM;
    const h = world.heightPu / PU_PER_CM;
    if (w !== this.cam.worldW || h !== this.cam.worldH) {
      const fit = this.cam.zoom <= minZoom(this.cam) * 1.0001;
      this.cam = setWorldSize(this.cam, w, h);
      if (fit) this.cam = clampCamera({ ...this.cam, zoom: minZoom(this.cam) });
      this.densityGrid = new DensityGrid(w, h);
      this.densitySource = makeDensitySource(this.densityGrid);
      this.densitySprite.texture = new Texture({ source: this.densitySource });
      this.layoutDensitySprite();
      this.drawGround();
    }
    this.worldObjects = world;
    while (this.pileMax.length < world.piles.length) this.pileMax.push(0);
    world.piles.forEach((p, i) => {
      this.pileMax[i] = Math.max(this.pileMax[i] as number, p.amount);
    });
    this.objectsZoom = 0; // force a redraw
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

  /** Types whose chunks are drawn. Chunks of other types are freed. */
  setOverlayTypes(types: readonly number[]): void {
    this.visibleTypes = new Set(types);
    for (const [key, c] of [...this.chunks]) {
      if (!this.visibleTypes.has(c.type)) this.dropChunk(key);
    }
  }

  /** Show a brush stroke at once (it is not in the field until its tick has run). */
  addStrokePreview(pointsPu: Int32Array, radiusCm: number, type: number): void {
    this.previews.add(pointsPu, radiusCm, pheromoneColor(type), type, performance.now());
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
      lod: this.lod,
      zoom: this.cam.zoom,
      centerX: this.cam.x,
      centerY: this.cam.y,
      drawn: this.drawn,
      overlayChunks: this.chunks.size,
      visibleOverlayChunks: [...this.chunks.values()].filter((c) => c.sprite.visible).length,
      piles: this.worldObjects?.piles.length ?? 0,
      entrances: this.worldObjects?.entrances.length ?? 0,
      pileRadiiCm: this.pileRadii(),
      previews: this.previews.list.length,
    };
  }

  // ------------------------------------------------------------------ frame

  /** Draw one display frame. Call once per animation frame with `performance.now()`. */
  render(frame: SnapshotFrame | null, nowMs: number): void {
    const t0 = performance.now();
    const screen = this.app.screen;
    if (screen.width !== this.cam.viewW || screen.height !== this.cam.viewH) {
      this.cam = resizeCamera(this.cam, screen.width, screen.height);
    }
    const cam = this.cam;
    this.lod = lodBand(cam.zoom);
    this.worldLayer.scale.set(cam.zoom);
    this.worldLayer.position.set(
      cam.viewW / 2 - cam.x * cam.zoom,
      cam.viewH / 2 - cam.y * cam.zoom,
    );
    if (frame !== null) this.drawAnts(frame, nowMs);
    if (Math.abs(this.objectsZoom - cam.zoom) > this.objectsZoom * 0.05) this.drawObjects();
    this.drawPreviews(nowMs);
    this.drawLabels();
    this.drawRing();
    const v = this.lastView;
    if (v.x !== cam.x || v.y !== cam.y || v.zoom !== cam.zoom) {
      this.lastView = { x: cam.x, y: cam.y, zoom: cam.zoom };
      this.onViewChange?.(cam);
    }
    this.app.renderer.render(this.app.stage);
    this.lastRenderMs = performance.now() - t0;
  }

  destroy(): void {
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
    const cap = frame.latest.capacity;
    if (this.cols.x.length < cap) {
      this.cols = {
        x: new Float32Array(cap),
        y: new Float32Array(cap),
        rot: new Float32Array(cap),
        carrying: new Uint8Array(cap),
      };
    }
    const band = this.lod;
    const rect = band === 'far' ? null : padRect(visibleRectCm(this.cam), 1);
    const n = interpolateAnts(frame.latest, frame.prev, alpha, this.cols, rect, 0);
    this.midPool.container.visible = band === 'mid';
    this.closePool.container.visible = band === 'close';
    this.carryPool.container.visible = band === 'close';
    this.densitySprite.visible = band === 'far';
    if (band === 'far') this.drawDensity(n);
    else if (band === 'mid') this.drawMid(n);
    else this.drawClose(n);
    this.drawn = n;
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

  private xyScratch(n: number): Float32Array {
    if (this.xy.length < 2 * n) this.xy = new Float32Array(2 * Math.max(n, this.cols.x.length));
    for (let i = 0; i < n; i++) {
      this.xy[2 * i] = this.cols.x[i] as number;
      this.xy[2 * i + 1] = this.cols.y[i] as number;
    }
    return this.xy;
  }
  private xy = new Float32Array(0);

  private drawMid(n: number): void {
    const pool = this.midPool;
    pool.ensure(n);
    const zoom = this.cam.zoom;
    // 1.5 to 3 px long, half as wide, constant on screen.
    const lenPx = Math.min(3, Math.max(1.5, ANT_LENGTH_CM * zoom));
    const sx = lenPx / (zoom * TEX_DOT_W);
    const sy = lenPx / 2 / (zoom * TEX_DOT_H);
    const { x, y, rot } = this.cols;
    for (let i = 0; i < n; i++) {
      const p = pool.particles[i] as Particle;
      p.x = x[i] as number;
      p.y = y[i] as number;
      p.rotation = rot[i] as number;
      p.scaleX = sx;
      p.scaleY = sy;
      p.tint = COLORS.ant;
    }
    pool.use(n);
  }

  private drawClose(n: number): void {
    const ants = this.closePool;
    const crumbs = this.carryPool;
    ants.ensure(n);
    crumbs.ensure(n);
    const s = ANT_LENGTH_CM / TEX_ANT_W;
    const sc = CRUMB_CM / TEX_CRUMB;
    const { x, y, rot, carrying } = this.cols;
    let c = 0;
    for (let i = 0; i < n; i++) {
      const p = ants.particles[i] as Particle;
      const r = rot[i] as number;
      p.x = x[i] as number;
      p.y = y[i] as number;
      p.rotation = r;
      p.scaleX = s;
      p.scaleY = s;
      p.tint = 0xffffff;
      if (carrying[i] === 1) {
        const q = crumbs.particles[c++] as Particle;
        q.x = (x[i] as number) + Math.cos(r) * CRUMB_OFFSET_CM;
        q.y = (y[i] as number) + Math.sin(r) * CRUMB_OFFSET_CM;
        q.scaleX = sc;
        q.scaleY = sc;
      }
    }
    ants.use(n);
    crumbs.use(c);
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
      const max = this.pileMax[i] || 1;
      const r = (p.radiusPu / PU_PER_CM) * Math.sqrt(Math.max(0, p.amount) / max);
      return Math.round(r * 1000) / 1000;
    });
  }

  private drawObjects(): void {
    this.objectsZoom = this.cam.zoom;
    const g = this.objects;
    g.clear();
    const w = this.worldObjects;
    if (w === null) return;
    const minCm = MIN_PILE_PX / this.cam.zoom;
    const px = 1 / this.cam.zoom;
    const radii = this.pileRadii();
    w.piles.forEach((p, i) => {
      if (p.layer !== 0 || p.amount <= 0) return;
      const r = Math.max(radii[i] as number, minCm);
      g.circle(p.x / PU_PER_CM, p.y / PU_PER_CM, r).fill({ color: COLORS.food, alpha: 0.9 });
      g.circle(p.x / PU_PER_CM, p.y / PU_PER_CM, r).stroke({
        width: 1.5 * px,
        color: COLORS.foodEdge,
      });
    });
    for (const e of w.entrances) {
      if (e.layer !== 0) continue;
      const cx = e.x / PU_PER_CM;
      const cy = e.y / PU_PER_CM;
      const r = Math.max(NEST_RADIUS_CM, MIN_NEST_PX * px);
      g.circle(cx, cy, r * 1.35).fill({ color: COLORS.entranceRing, alpha: 0.25 });
      g.circle(cx, cy, r).fill(COLORS.entranceHole);
      g.circle(cx, cy, r).stroke({ width: 3 * px, color: COLORS.entranceRing });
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

  /** Screen-space text (constant size): the nest label next to the entrance. */
  private drawLabels(): void {
    const w = this.worldObjects;
    const e = w?.entrances.find((x) => x.layer === 0);
    if (this.labelText === '' || e === undefined) {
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
          fill: 0xffffff,
          stroke: { color: 0x000000, width: 4, join: 'round' },
        },
      });
      this.nestLabel.anchor.set(0.5, 1);
      this.labelLayer.addChild(this.nestLabel);
    }
    const s = worldToScreen(this.cam, e.x / PU_PER_CM, e.y / PU_PER_CM);
    const r = Math.max(NEST_RADIUS_CM * this.cam.zoom, MIN_NEST_PX);
    this.nestLabel.visible = true;
    this.nestLabel.position.set(Math.round(s.x), Math.round(s.y - r - 4));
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
    fieldBytesToRgba(data, pheromoneColor(type), OVERLAY_MAX_ALPHA, c.rgba);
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

/**
 * Procedural vector ant pointing +x: gaster, thorax, head, three leg pairs, antennae. The
 * colours are baked in (the sprites are not tinted): a dark body inside a light halo.
 */
function antTexture(app: Application): Texture {
  const g = new Graphics();
  drawAnt(g, ANT_HALO, 5);
  drawAnt(g, ANT_BODY, 0);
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

function dotTexture(app: Application): Texture {
  const g = new Graphics().ellipse(TEX_DOT_W / 2, TEX_DOT_H / 2, TEX_DOT_W / 2, TEX_DOT_H / 2);
  g.fill(0xffffff);
  const t = app.renderer.generateTexture({ target: g, resolution: 4 });
  g.destroy();
  return t;
}
