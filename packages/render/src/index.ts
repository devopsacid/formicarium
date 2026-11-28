export const PACKAGE_NAME = '@formicarium/render';
export { Renderer } from './renderer.ts';
export type { RendererOptions, RenderInfo } from './renderer.ts';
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
} from './field-colors.ts';
export { COLORS } from './tokens.ts';
export * from './visual-style.ts';
export { attachControls } from './controls.ts';
export type { ControlsOptions } from './controls.ts';
