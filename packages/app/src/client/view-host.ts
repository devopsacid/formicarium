/**
 * The page's view (ADR-012 section 4.1): one object that stands for "the renderer" and holds the
 * 2D `Renderer` (always) and the 3D `Renderer3D` (created on first use from a lazy chunk). `main.ts`
 * talks only to the host. Everything the worker sends is remembered here and given to the active
 * renderer, and replayed into the other one when the player switches, so a switch needs no
 * message from the worker (except the nest soil, which the page asks for again).
 *
 * - Switching to 3D hides the Pixi canvas (its ticker is already stopped: the page draws it), carries
 *   the camera centre and zoom over (pitch 89 degrees, the same picture) and starts drawing the
 *   3D canvas. Switching back hides the 3D canvas, keeps the instance for `keepAliveMs` (60 s, so
 *   flipping is instant), then disposes it and frees its GPU memory.
 * - 3D refused or lost: no WebGL2, `?webgl=0`, a failed start, a lost context that did not come
 *   back, or a render that stays too slow. The host is back in 2D, and `onFallback` says why.
 *
 * Types of `@formicarium/render3d` only: the module itself is `import()`ed on first use, so the
 * main entry carries no three.js.
 */
import type { Renderer, RenderInfo, SurfaceInfo, WarNestView } from '@formicarium/render';
import type {
  CanvasTheme,
  CameraState,
  RectCm,
  BlueprintPreview,
  RoomColourMode,
  RoomScreenRect,
  ViewLabels,
} from '@formicarium/render';
import type {
  FieldChunkEntry,
  SnapshotFrame,
  SoilReader,
  TerrainReader,
  WaterMessage,
  WorldObjects,
} from '@formicarium/protocol';
import type { Renderer3D, Renderer3DInfo } from '@formicarium/render3d';

export type ViewKind = '2d' | '3d';
export type QualityName = 'low' | 'medium' | 'high';
/** Why the page is in 2D although 3D was wanted. */
export type FallbackReason = 'unavailable' | 'forced' | 'failed' | 'context-lost' | 'slow';

export type View3dModule = Pick<
  typeof import('@formicarium/render3d'),
  'Renderer3D' | 'hasWebGL2' | 'attachControls3D'
>;

type Active = Renderer | Renderer3D;
type Insets = { left?: number; right?: number; top?: number; bottom?: number };

export interface ViewHostOptions {
  renderer2d: Renderer;
  /** Loads the 3D module (`() => import('@formicarium/render3d')`), once. */
  load3d(): Promise<View3dModule>;
  /** Parent of the canvases (the 3D one is appended to it). */
  parent: HTMLElement;
  worldWidthCm: number;
  worldHeightCm: number;
  quality: QualityName;
  /** `?webgl=0`: 3D is never started. */
  forced2d?: boolean;
  reducedMotion?: boolean;
  /** How long the 3D renderer is kept after switching back to 2D (ms). */
  keepAliveMs?: number;
  labels(): ViewLabels;
  /** A new 3D canvas: the page makes it keyboard reachable and labelled. */
  prepareCanvas(canvas: HTMLCanvasElement): void;
  /** The active renderer changed (or was refused); the page rebinds its controls. */
  onSwitch(view: ViewKind): void;
  /** 3D was wanted but the page is in 2D; the page tells the player. */
  onFallback(reason: FallbackReason): void;
  timers?: {
    set(fn: () => void, ms: number): unknown;
    clear(handle: unknown): void;
  };
}

/** The 60 s of ADR-012 section 4.1. */
export const KEEP_ALIVE_MS = 60_000;

/** Radians per press of a rotate button: 15 degrees. */
const ROTATE_STEP_RAD = (15 * Math.PI) / 180;
const TILT_STEP_RAD = (8 * Math.PI) / 180;

export class ViewHost {
  private readonly o: ViewHostOptions;
  private readonly r2d: Renderer;
  private r3d: Renderer3D | null = null;
  private mod3d: View3dModule | null = null;
  private view: ViewKind = '2d';
  private quality: QualityName;
  private keepTimer: unknown = null;
  private loading: Promise<ViewKind> | null = null;
  private disposed = false;

  // what the worker and the page have told the view (replayed into a renderer that takes over)
  private world: WorldObjects | null = null;
  private terrain: TerrainReader[] = [];
  private water: WaterMessage | null = null;
  private theme: CanvasTheme | null = null;
  private climate: RoomColourMode | null = null;
  private work: { on: boolean; isolate: number | null; badgePx?: number } | null = null;
  private overlayTypes: readonly number[] | null = null;
  private overlayColony: number | null = null;
  private warColonies: number | null = null;
  private warNests: readonly WarNestView[] | null = null;
  private stores: Parameters<Renderer['setNestStores']> | null = null;
  private siteMarker: { x: number; y: number } | null = null;
  private cellMarker: { x: number; y: number } | null = null;
  private bpPreview: BlueprintPreview | null = null;
  private layer = 0;
  private insets: Insets = {};
  private listener: ((cam: CameraState) => void) | null = null;

  constructor(options: ViewHostOptions) {
    this.o = options;
    this.r2d = options.renderer2d;
    this.quality = options.quality;
    this.r2d.canvas.dataset['renderer'] = '2d';
  }

  // ---------------------------------------------------------------- the two views

  /** The view that is drawn now. */
  get mode(): ViewKind {
    return this.view;
  }
  /** The 2D renderer (always there). */
  get renderer2d(): Renderer {
    return this.r2d;
  }
  /** The 3D renderer while it exists (shown, or kept for the 60 s). */
  get renderer3d(): Renderer3D | null {
    return this.r3d;
  }
  /** The loaded 3D module (for `attachControls3D`), or null before the first use of 3D. */
  get module3d(): View3dModule | null {
    return this.mod3d;
  }
  /** The renderer that draws and takes input now. */
  get active(): Active {
    return this.view === '3d' && this.r3d !== null ? this.r3d : this.r2d;
  }
  /** The active renderer when it is the 3D one. */
  get active3d(): Renderer3D | null {
    return this.view === '3d' ? this.r3d : null;
  }

  /**
   * Show a view. Resolves with the view that is shown afterwards: asking for 3D can end in 2D
   * (then `onFallback` has been called). Calls during a load share its result.
   */
  async setMode(want: ViewKind): Promise<ViewKind> {
    if (this.disposed) return this.view;
    if (want === '2d') {
      this.show2d();
      return this.view;
    }
    if (this.view === '3d') return '3d';
    this.loading ??= this.start3d().finally(() => {
      this.loading = null;
    });
    return this.loading;
  }

  private async start3d(): Promise<ViewKind> {
    if (this.o.forced2d === true) return this.refuse('forced');
    this.cancelKeepAlive();
    if (this.r3d === null) {
      let mod: View3dModule;
      try {
        mod = await this.o.load3d();
        this.mod3d = mod;
        if (!mod.hasWebGL2()) return this.refuse('unavailable');
      } catch {
        return this.refuse('failed');
      }
      if (this.disposed) return this.view;
      // the 2D canvas gives up its place first, so the new canvas measures the free parent
      this.r2d.canvas.style.display = 'none';
      try {
        const r3d = new mod.Renderer3D(this.o.parent, {
          worldWidthCm: this.o.worldWidthCm,
          worldHeightCm: this.o.worldHeightCm,
          quality: this.quality,
          ...(this.theme === null ? {} : { theme: this.theme }),
          labels: this.o.labels(),
          reducedMotion: this.o.reducedMotion ?? false,
          onFallback: (reason) => this.fallbackFrom3d(reason),
        });
        this.r3d = r3d;
        this.o.prepareCanvas(r3d.canvas);
      } catch {
        this.r2d.canvas.style.display = '';
        return this.refuse('failed');
      }
    }
    const r3d = this.r3d;
    if (r3d === null) return this.view;
    this.r2d.canvas.style.display = 'none';
    r3d.canvas.style.display = '';
    try {
      this.replay(r3d);
      if (this.layer === 0) {
        // the renderer takes the insets (the free height) at its next frame: draw one now, so the
        // zoom is turned into a distance for the real free area
        r3d.render(null, performance.now());
        r3d.adoptCamera(this.r2d.camera);
      }
    } catch {
      // bad terrain part, GL error on the first draw: back to a working 2D page
      this.free3d();
      this.r2d.canvas.style.display = '';
      return this.refuse('failed');
    }
    this.r2d.setViewListener(null);
    this.view = '3d';
    this.o.onSwitch('3d');
    return '3d';
  }

  private show2d(): void {
    if (this.view === '2d') return;
    const r3d = this.r3d;
    this.view = '2d';
    if (r3d !== null) {
      r3d.canvas.style.display = 'none';
      r3d.setViewListener(null);
    }
    this.r2d.canvas.style.display = '';
    this.replay(this.r2d);
    if (r3d !== null && this.layer === 0) {
      const cam = r3d.camera;
      this.r2d.setZoom(cam.zoom);
      this.r2d.lookAt(cam.x, cam.y);
    }
    this.o.onSwitch('2d');
    if (r3d !== null) this.armKeepAlive();
  }

  private refuse(reason: FallbackReason): ViewKind {
    this.o.onFallback(reason);
    return this.view;
  }

  private fallbackFrom3d(reason: 'context-lost' | 'slow'): void {
    if (this.view === '3d') this.show2d();
    // a renderer that has fallen back stays dead (its flag is set, its context may be gone):
    // free it now instead of keeping it, so the next pick of 3D builds a new one
    this.cancelKeepAlive();
    this.free3d();
    this.o.onFallback(reason);
  }

  private armKeepAlive(): void {
    this.cancelKeepAlive();
    const set = this.o.timers?.set ?? ((fn, ms) => setTimeout(fn, ms));
    this.keepTimer = set(() => {
      this.keepTimer = null;
      if (this.view === '2d') this.free3d();
    }, this.o.keepAliveMs ?? KEEP_ALIVE_MS);
  }

  private cancelKeepAlive(): void {
    if (this.keepTimer === null) return;
    (this.o.timers?.clear ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>)))(
      this.keepTimer,
    );
    this.keepTimer = null;
  }

  private free3d(): void {
    const r3d = this.r3d;
    this.r3d = null;
    r3d?.dispose();
  }

  /** Give a renderer everything it was told while it was not the active one. */
  private replay(r: Active): void {
    if (this.theme !== null) r.setTheme(this.theme);
    r.setLabels(this.o.labels());
    if (this.climate !== null) r.setClimateMode(this.climate);
    if (this.work !== null) r.setWorkMarks(this.work);
    r.setViewInsets(this.insets);
    if (this.world !== null) r.setWorld(this.world);
    for (const p of this.terrain) r.setTerrain(p);
    if (this.water !== null) r.setWater(this.water);
    if (this.overlayColony !== null) r.setOverlayColony(this.overlayColony);
    if (this.overlayTypes !== null) r.setOverlayTypes(this.overlayTypes);
    if (this.warColonies !== null) r.setWar(this.warColonies);
    if (this.warNests !== null) r.setWarNests(this.warNests);
    if (this.stores !== null) r.setNestStores(...this.stores);
    r.setSiteMarker(this.siteMarker);
    r.setCellMarker(this.cellMarker);
    r.setBlueprintPreview(this.bpPreview);
    r.setViewLayer(this.layer);
    r.setViewListener(this.listener);
  }

  // ---------------------------------------------------------------- 3D settings and camera buttons

  /** The 3D quality preset; applied at once when the 3D renderer exists. */
  setQuality(quality: QualityName): void {
    this.quality = quality;
    this.r3d?.setQuality(quality);
  }

  /** One press of a rotate button (`dir` +1 clockwise); 3D only. */
  rotateStep(dir: -1 | 1): void {
    this.active3d?.rotateBy(dir * ROTATE_STEP_RAD);
  }

  /** One press of a tilt button (`dir` +1 looks more from above); 3D only. */
  tiltStep(dir: -1 | 1): void {
    const r = this.active3d;
    if (r === null) return;
    const o = r.orbitState;
    r.setOrbit({ ...o, pitch: o.pitch + dir * TILT_STEP_RAD });
  }

  // ---------------------------------------------------------------- ViewRenderer, forwarded

  get canvas(): HTMLCanvasElement {
    return this.active.canvas;
  }
  get lastRenderMs(): number {
    return this.active.lastRenderMs;
  }
  get camera(): CameraState {
    return this.active.camera;
  }
  get viewCentre(): { x: number; y: number } {
    return this.active.viewCentre;
  }
  get currentViewLayer(): number {
    return this.layer;
  }
  get visibleRect(): RectCm {
    return this.active.visibleRect;
  }
  get canvasRect(): RectCm {
    return this.active.canvasRect;
  }
  get isFitted(): boolean {
    return this.active.isFitted;
  }
  get info(): RenderInfo | Renderer3DInfo {
    return this.active.info;
  }
  get soilSection(): { w: number; d: number } | null {
    return this.active.soilSection;
  }

  setViewListener(listener: ((cam: CameraState) => void) | null): void {
    this.listener = listener;
    this.active.setViewListener(listener);
  }
  panByPx(dx: number, dy: number): void {
    this.active.panByPx(dx, dy);
  }
  zoomAbout(factor: number, sxPx: number, syPx: number): void {
    this.active.zoomAbout(factor, sxPx, syPx);
  }
  resetView(): void {
    this.active.resetView();
  }
  fitContent(topCoveredPx = 0): void {
    this.active.fitContent(topCoveredPx);
  }
  lookAt(xCm: number, yCm: number): void {
    this.active.lookAt(xCm, yCm);
  }
  setZoom(zoom: number): void {
    this.active.setZoom(zoom);
  }
  /** The insets last given to the renderer (CSS px; a missing side is 0). */
  get viewInsets(): Required<Insets> {
    const i = this.insets;
    return { left: i.left ?? 0, right: i.right ?? 0, top: i.top ?? 0, bottom: i.bottom ?? 0 };
  }
  setViewInsets(insets: Insets): void {
    this.insets = insets;
    this.active.setViewInsets(insets);
  }
  screenToWorld(sxPx: number, syPx: number): { x: number; y: number } {
    return this.active.screenToWorld(sxPx, syPx);
  }
  screenToCell(sx: number, sy: number, clamp = false): { x: number; y: number } | null {
    return this.active.screenToCell(sx, sy, clamp);
  }
  surfaceAt(xCm: number, yCm: number): SurfaceInfo | null {
    return this.active.surfaceAt(xCm, yCm);
  }
  cellOfNestPoint(xCm: number, yCm: number, clamp = false): { x: number; y: number } | null {
    return this.active.cellOfNestPoint(xCm, yCm, clamp);
  }
  cellToScreen(x: number, y: number): { x: number; y: number } {
    return this.active.cellToScreen(x, y);
  }
  soilCellAt(x: number, y: number): { soil: number; mark: number } | null {
    return this.active.soilCellAt(x, y);
  }
  blueprintStats(
    rect: Parameters<Renderer['blueprintStats']>[0],
  ): ReturnType<Renderer['blueprintStats']> {
    return this.active.blueprintStats(rect);
  }
  /** The rooms of the viewed nest as boxes on the canvas (px), for the DOM room chips. */
  roomRects(): RoomScreenRect[] {
    return this.active.roomRects();
  }
  roomAtCell(x: number, y: number): ReturnType<Renderer['roomAtCell']> {
    return this.active.roomAtCell(x, y);
  }

  setViewLayer(layer: number): void {
    this.layer = layer;
    this.active.setViewLayer(layer);
  }
  layerAtPoint(sxPx: number, syPx: number): number | null {
    return this.active.layerAtPoint(sxPx, syPx);
  }

  setWorld(world: WorldObjects): void {
    this.world = world;
    this.active.setWorld(world);
  }
  /** The nest soil goes to the active renderer only: the page asks for it again after a switch. */
  setSoil(soil: SoilReader): void {
    this.active.setSoil(soil);
  }
  setTerrain(part: TerrainReader): void {
    if (part.partIndex === 0) this.terrain = [];
    this.terrain.push(part);
    this.active.setTerrain(part);
  }
  setWater(water: WaterMessage): void {
    this.water = water;
    this.active.setWater(water);
  }
  applyFields(entries: readonly FieldChunkEntry[]): void {
    this.active.applyFields(entries);
  }
  fieldsApplied(tick: number): void {
    this.active.fieldsApplied(tick);
  }

  setTheme(theme: CanvasTheme): void {
    this.theme = theme;
    this.active.setTheme(theme);
    // the kept 3D renderer would show the old theme for a moment when it comes back: set it now
    if (this.r3d !== null && this.view === '2d') this.r3d.setTheme(theme);
  }
  setClimateMode(mode: RoomColourMode): void {
    this.climate = mode;
    this.active.setClimateMode(mode);
  }
  setWorkMarks(opts: { on: boolean; isolate: number | null; badgePx?: number }): void {
    this.work = opts;
    this.active.setWorkMarks(opts);
  }
  get workCounts(): Int32Array {
    return this.active.workCounts;
  }
  get workMarksReduced(): boolean {
    return this.active.workMarksReduced;
  }
  setLabels(labels: ViewLabels): void {
    this.active.setLabels(labels);
  }
  setOverlayTypes(types: readonly number[]): void {
    this.overlayTypes = types;
    this.active.setOverlayTypes(types);
  }
  setOverlayColony(colony: number): void {
    this.overlayColony = colony;
    this.active.setOverlayColony(colony);
  }
  setWar(colonies: number): void {
    this.warColonies = colonies;
    this.active.setWar(colonies);
  }
  setWarNests(nests: readonly WarNestView[]): void {
    this.warNests = nests;
    this.active.setWarNests(nests);
  }
  setNestStores(...args: Parameters<Renderer['setNestStores']>): void {
    this.stores = args;
    this.active.setNestStores(...args);
  }
  setBlueprintPreview(p: BlueprintPreview | null): void {
    this.bpPreview = p;
    this.active.setBlueprintPreview(p);
  }
  setCellMarker(cell: { x: number; y: number } | null): void {
    this.cellMarker = cell;
    this.active.setCellMarker(cell);
  }
  setSiteMarker(pt: { x: number; y: number } | null): void {
    this.siteMarker = pt;
    this.active.setSiteMarker(pt);
  }
  addStrokePreview(pointsPu: Int32Array, radiusCm: number, type: number): void {
    this.active.addStrokePreview(pointsPu, radiusCm, type);
  }
  ackStrokePreview(tick: number): void {
    this.active.ackStrokePreview(tick);
  }
  rejectStrokePreview(): void {
    this.active.rejectStrokePreview();
  }

  render(frame: SnapshotFrame | null, nowMs: number): void {
    this.active.render(frame, nowMs);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.cancelKeepAlive();
    this.free3d();
    this.r2d.dispose();
  }
}
