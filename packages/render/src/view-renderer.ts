/**
 * `ViewRenderer`: the part of a renderer that the page (`main.ts`, `tutorial-glue.ts`) drives
 * (ADR-012 section 4.1). `Renderer` (2D, Pixi) implements it; `Renderer3D` (three.js, lane R3D)
 * will too, so the page can swap one for the other. Types only: no runtime code.
 *
 * Coordinates are world cm unless a name says `Px` (CSS px of the canvas). Methods the page calls
 * before the worker has sent the data they need must be harmless no-ops.
 */
import type {
  FieldChunkEntry,
  SnapshotFrame,
  SoilReader,
  TerrainReader,
  WaterMessage,
  WorldObjects,
} from '@formicarium/protocol';
import type { CameraState, RectCm } from './camera.ts';
import type { RendererOptions } from './renderer.ts';
import type { SurfaceInfo } from './terrain-store.ts';
import type { RoomScreenRect } from './room-chips.ts';
import type { RoomColourMode } from './soil-geometry.ts';
import type { CanvasTheme } from './tokens.ts';

/** Text the view draws itself; the page passes translated strings (see `Renderer.setLabels`). */
export type ViewLabels = NonNullable<RendererOptions['labels']>;

export interface ViewRenderer {
  /** The element to put in the page. Hide it (do not remove it) when another renderer is active. */
  readonly canvas: HTMLCanvasElement;
  /** CPU ms spent in the last `render` call. */
  readonly lastRenderMs: number;

  // camera
  /** The current 2D camera (centre and zoom in world cm). 3D derives it from its target and distance. */
  readonly camera: CameraState;
  readonly viewCentre: { x: number; y: number };
  readonly currentViewLayer: number;
  readonly visibleRect: RectCm;
  setViewListener(listener: ((cam: CameraState) => void) | null): void;
  panByPx(dx: number, dy: number): void;
  zoomAbout(factor: number, sxPx: number, syPx: number): void;
  resetView(): void;
  fitContent(topCoveredPx?: number): void;
  lookAt(xCm: number, yCm: number): void;
  setZoom(zoom: number): void;
  setViewInsets(insets: { left?: number; right?: number; top?: number; bottom?: number }): void;
  screenToWorld(sxPx: number, syPx: number): { x: number; y: number };
  /** Surface kind and water depth of the ground under a surface point (cm); null outside the world or before the terrain. */
  surfaceAt(xCm: number, yCm: number): SurfaceInfo | null;

  /**
   * The rooms of the viewed nest as boxes on the canvas (CSS px; the top-left corner is the
   * anchor of the room chip). Empty on the surface, before the soil, or (3D) when the slice faces
   * away from the camera. The DOM chip layer reads it each frame.
   */
  roomRects(): RoomScreenRect[];

  // layers (0 = surface, 2 and up = nest cross-sections)
  setViewLayer(layer: number): void;
  layerAtPoint(sxPx: number, syPx: number): number | null;

  // data from the worker
  setWorld(world: WorldObjects): void;
  setSoil(soil: SoilReader): void;
  /** A `terrain` part (merged until the whole send has arrived, then drawn). */
  setTerrain(terrain: TerrainReader): void;
  /** A `water` message (about 2 per second while water exists). */
  setWater(water: WaterMessage): void;
  applyFields(entries: readonly FieldChunkEntry[]): void;

  // look and tools
  setTheme(theme: CanvasTheme): void;
  /** Room colour: departments, a climate scale or off (the room outlines stay). */
  setClimateMode(mode: RoomColourMode): void;
  /**
   * Work marks (design 3.2): a badge with a shape per task above each worker; `isolate` (a task id)
   * shows that task only. `badgePx` 11 (12 on touch).
   */
  setWorkMarks(opts: { on: boolean; isolate: number | null; badgePx?: number }): void;
  /** Live workers of the viewed layer per task (9 entries; do not modify). */
  readonly workCounts: Int32Array;
  /** The crowd rule hides the badges (more than 400 ants on screen and nothing isolated). */
  readonly workMarksReduced: boolean;
  setLabels(labels: ViewLabels): void;
  addStrokePreview(pointsPu: Int32Array, radiusCm: number, type: number): void;

  /** Draw one display frame (once per animation frame; `nowMs` is `performance.now()`). */
  render(frame: SnapshotFrame | null, nowMs: number): void;
  /** Free GPU resources and detach. The instance is unusable afterwards. */
  dispose(): void;
}
