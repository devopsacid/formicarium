export const PACKAGE_NAME = '@formicarium/ui';
export { mountHud, Hud, DebugReadout, TimeControls, ToolPanel, ViewBar } from './hud.tsx';
export type { HudHandlers, TimeHandlers } from './hud.tsx';
export {
  OVERLAY_TYPES,
  FATAL_PROBLEMS,
  MAX_NEW_WORLD_ANTS,
  NEW_WORLD_CONFIRM_TICKS,
  introDismissed,
  needsNewWorldConfirm,
  rememberIntroDismissed,
  createHudStore,
  formatHash,
  parseNewWorld,
  initialHudState,
  shortcutFor,
  toggleOverlay,
} from './hud-store.ts';
export type {
  BrushType,
  HudState,
  HudStore,
  KeyValueStore,
  NewWorldChoice,
  Problem,
  ProblemKind,
  ShortcutAction,
  ToolId,
} from './hud-store.ts';
export { ViewToggle, isViewToggleKey, viewToggleLabel } from './view-toggle.tsx';
export type { KeyLike } from './view-toggle.tsx';
export { scaleBar, scaleLabel } from './scale-bar.ts';
export { formatClock, formatTick, worldClock } from './clock.ts';
export { ColonyDrawer } from './panel/colony-panel.tsx';
export { createColonyStore } from './panel/colony-store.ts';
export type { ColonyState, ColonyStore } from './panel/colony-store.ts';
export { t, setCatalog } from './i18n/index.ts';
export type { MessageKey } from './i18n/index.ts';
