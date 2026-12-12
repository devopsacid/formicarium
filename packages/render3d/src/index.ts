export const PACKAGE_NAME = '@formicarium/render3d';
export { Renderer3D, hasWebGL2 } from './renderer3d.ts';
export type {
  FallbackReason,
  Renderer3DInfo,
  Renderer3DOptions,
  WarNestView3D,
} from './renderer3d.ts';
export { attachControls3D } from './controls3d.ts';
export type { Controls3DOptions } from './controls3d.ts';
export { PRESETS, QUALITY_PRESETS, defaultPreset } from './lod.ts';
export type { QualityPreset } from './lod.ts';
export * from './camera3d.ts';
export { groundFootprint, FOCUS_MAX_CHUNKS } from './footprint.ts';
export { ANT_STRIDE, makeSyntheticSnapshot } from './ant-pack.ts';
