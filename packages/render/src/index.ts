export const PACKAGE_NAME = '@formicarium/render';
export { Renderer } from './renderer.ts';
export type { RendererOptions, RenderInfo, WarNestView } from './renderer.ts';
export * from './colony-palette.ts';
export {
  computeAlpha,
  headingDelta,
  interpolateAnts,
  interpolatePositions,
} from './interpolate.ts';
export * from './camera.ts';
export { Gestures } from './gestures.ts';
export type { GestureAction, PointerDown, PrimaryTool } from './gestures.ts';
export { FocusThrottle } from './focus-throttle.ts';
export { StrokeBuffer } from './stroke-buffer.ts';
export { StrokePreviews, PREVIEW_ALPHA, PREVIEW_FADE_MS } from './stroke-preview.ts';
export { DensityGrid } from './density.ts';
export {
  PHEROMONE_COLORS,
  OVERLAY_MAX_ALPHA,
  cssColor,
  fieldBytesToRgba,
  pheromoneColor,
  retintRgba,
} from './field-colors.ts';
export { COLORS, PALETTES } from './tokens.ts';
export type { CanvasPalette, CanvasTheme } from './tokens.ts';
export { applyCanvasTheme, currentCanvasTheme } from './canvas-theme.ts';
export * from './visual-style.ts';
export { attachControls } from './controls.ts';
export type { ControlsOptions } from './controls.ts';
export { LayerCameras, withWorldSize } from './layer-camera.ts';
export {
  ZONE_COLORS,
  ZONE_NAMES,
  nestFrame,
  nestLayerOf,
  storeGauges,
  storeLevel,
  zoneRects,
} from './nest-geometry.ts';
export type { GaugeRect, NestFrame, StoreLevel, ZoneRect } from './nest-geometry.ts';
export * from './hit-test.ts';
export { SoilStore } from './soil-store.ts';
export type { ChunkUpdate } from './soil-store.ts';
export type { BlueprintPreview, SoilInfo } from './soil-view.ts';
export * from './soil-colors.ts';
export * from './soil-geometry.ts';
export * from './room-chips.ts';
export * from './work-marks.ts';
export { TerrainStore } from './terrain-store.ts';
export type { ChunkSink, SurfaceInfo, TerrainInfo, TerrainPlanesView } from './terrain-store.ts';
export * from './terrain-colors.ts';
export type { ViewLabels, ViewRenderer } from './view-renderer.ts';
export * from './predator-size.ts';
export { predatorColors, PREDATOR_COLORS } from './predator-colors.ts';
export type { PredatorColors } from './predator-colors.ts';
