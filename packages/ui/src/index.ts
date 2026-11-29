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
export { PolicySection } from './policy/policy-panel.tsx';
export type { PolicyHandlers } from './policy/policy-panel.tsx';
export { PolicyThrottle, POLICY_DRAG_INTERVAL_MS } from './policy/policy-throttle.ts';
export { InspectCard } from './inspect/inspect-card.tsx';
export type { InspectHandlers } from './inspect/inspect-card.tsx';
export {
  applyAnswer,
  clear as clearInspect,
  createInspectStore,
  select as selectInspect,
} from './inspect/inspect-store.ts';
export type {
  InspectAnswer,
  InspectState,
  InspectStore,
  InspectTarget,
} from './inspect/inspect-store.ts';
export type { PileCardInput } from './inspect/inspect-format.ts';
export type { ColonyState, ColonyStore } from './panel/colony-store.ts';
export {
  LOCALES,
  LOCALE_KEY,
  detectLocale,
  formatNumber,
  formatPercent,
  getLocale,
  isLocale,
  onLocaleChange,
  plural,
  pluralIndex,
  rememberLocale,
  savedLocale,
  setCatalog,
  setLocale,
  t,
} from './i18n/index.ts';
export type { Locale, LocaleStorage, MessageKey } from './i18n/index.ts';
export { useLocale } from './i18n/use-locale.ts';
export { LanguageSwitch } from './hud.tsx';
export * from './saves/index.ts';
