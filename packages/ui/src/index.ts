export const PACKAGE_NAME = '@formicarium/ui';
export { mountHud, Hud, DebugReadout, TimeControls, ToolPanel } from './hud.tsx';
export type { HudHandlers, TimeHandlers } from './hud.tsx';
export {
  OVERLAY_TYPES,
  MAX_NEW_WORLD_ANTS,
  createHudStore,
  formatHash,
  parseNewWorld,
  initialHudState,
  shortcutFor,
  toggleOverlay,
} from './hud-store.ts';
export type { BrushType, HudState, HudStore, NewWorldChoice, ToolId } from './hud-store.ts';
export { formatClock, formatTick, worldClock } from './clock.ts';
export { t, setCatalog } from './i18n/index.ts';
export type { MessageKey } from './i18n/index.ts';
