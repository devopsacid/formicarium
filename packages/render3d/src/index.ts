export const PACKAGE_NAME = '@formicarium/render3d';
export { startSpike, hasWebGL2, DEFAULT_SPIKE } from './spike.ts';
export type { SpikeHandle, SpikeOptions, SpikeStats } from './spike.ts';
export * from './camera3d.ts';
export { makeHeights, makeOverlay } from './heightmap.ts';
export { ANT_STRIDE, makeSyntheticSnapshot, packAnts } from './ant-pack.ts';
