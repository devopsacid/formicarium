export const PACKAGE_NAME = '@formicarium/ui';
export { mountHud, Hud, DebugReadout, TimeControls, ToolPanel, ViewBar } from './hud.tsx';
export type { HudExtras } from './hud.tsx';
export type { HudHandlers, TimeHandlers } from './hud.tsx';
export {
  OVERLAY_TYPES,
  WAR_OVERLAY_TYPES,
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
  ROOM_COLOUR_CHOICES,
} from './hud-store.ts';
export type {
  BrushType,
  RoomColourChoice,
  HudState,
  HudStore,
  KeyValueStore,
  NewWorldChoice,
  Problem,
  ProblemKind,
  ShortcutAction,
  ToolId,
} from './hud-store.ts';
export { PHONE_QUERY, SHORT_QUERY, bandOf, currentBand, matchesQuery } from './layout/band.ts';
export type { Band } from './layout/band.ts';
export { ViewToggle, viewToggleLabel } from './view-toggle.tsx';
export { CameraButtons, ViewModeToggle } from './view3d/view3d-controls.tsx';
export type { View3dHandlers } from './view3d/view3d-controls.tsx';
export {
  QUALITIES,
  clearFallback,
  rememberFallback,
  savedFallback,
  VIEW_MODES,
  DEFAULT_VIEW,
  chosenView,
  ROTATE_STEP_DEG,
  defaultQuality,
  rememberQuality,
  rememberView,
  savedQuality,
  savedView,
  stepPitchDeg,
} from './view3d/view3d-settings.ts';
export type { QualityId, ViewMode } from './view3d/view3d-settings.ts';
export { scaleBar, scaleLabel } from './scale-bar.ts';
export { formatClock, formatTick, worldClock } from './clock.ts';
export { skipBlock, skipBlockNotice } from './time/skip-model.ts';
export type { SkipBlock, SkipNotice } from './time/skip-model.ts';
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
export type { RoomCardInput, RoomCardRoom } from './inspect/room-card-format.ts';
export type { ColonyState, ColonyStore, HistorySample, WhereView } from './panel/colony-store.ts';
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
export { LanguageSwitch } from './menu/language-switch.tsx';
export { AppMenu } from './menu/app-menu.tsx';
export type { MenuHandlers } from './menu/app-menu.tsx';
export { UI_SCALES, parseUiScale, rememberUiScale, savedUiScale } from './menu/ui-scale.ts';
export type { UiScale } from './menu/ui-scale.ts';
export { WorldDialog } from './world/world-dialog.tsx';
export { worldChoices, startsWithQueen } from './world/world-choices.ts';
export { HelpDialog } from './help/help-dialog.tsx';
export { TopBar } from './hud.tsx';
export * from './saves/index.ts';
export * from './theme/index.ts';
export {
  createBlueprintStore,
  discarded,
  initialBlueprintState,
} from './blueprint/blueprint-store.ts';
export type {
  BlueprintState,
  BlueprintStatus,
  BlueprintStore,
} from './blueprint/blueprint-store.ts';
export type { BlueprintHandlers } from './blueprint/blueprint-panel.tsx';
export {
  BLUEPRINT_MODES,
  blueprintIntents,
  findEntranceCell,
  normalizeDrag,
  rectHeight,
  rectWidth,
  splitRect,
} from './blueprint/blueprint-logic.ts';
export type {
  BlueprintDraft,
  BlueprintDrag,
  BlueprintMode,
  Cell,
  CellRect,
  Section,
} from './blueprint/blueprint-logic.ts';
export { previewKind, previewLabel, summaryLines } from './blueprint/blueprint-summary.ts';
export type { DraftStats, PreviewKind } from './blueprint/blueprint-summary.ts';
export {
  bannerOf,
  canPickSite,
  chooseSite,
  foundingPhase,
  initialFounding,
  nextFounding,
  runEndOf,
} from './founding/founding-state.ts';
export type { Banner, FoundingInput, FoundingModel, RunEnd } from './founding/founding-state.ts';
export { applyAnimal, applyCellAnswer } from './inspect/inspect-store.ts';
export { PredatorWatch, isDaylight, pickAnimal, predatorToolState } from './predators/model.ts';
export type { PredatorsMode } from './predators/model.ts';
export { climateTexts, tagName, materialName } from './inspect/cell-format.ts';
export { createWarStore, samePanel } from './war/war-store.ts';
export type { WarState as WarUiState, WarStore } from './war/war-store.ts';
export { WarBanner, WarDrawer, WarNotice, WarOverlayColony } from './war/war-panel.tsx';
export {
  aliveSummary,
  colonyLetter,
  isObserver,
  isWar,
  outcomeOf,
  playerColonyOf,
} from './war/war-format.ts';
export { createTutorialController, continueTarget } from './tutorial/controller.ts';
export type { TutorialController, TutorialEffects, TutorialView } from './tutorial/controller.ts';
export { createHintEngine } from './hints/engine.ts';
export type { HintEngine } from './hints/engine.ts';
export { CHAPTERS, STEP_IDS } from './tutorial/steps.ts';
export { isChapterId, isStepId } from './tutorial/record.ts';
export { mountTutorial, missionSlot } from './tutorial/tutorial-ui.tsx';
export type { AnchorResolver, ResolvedAnchor } from './tutorial/tutorial-ui.tsx';
export type { Rect } from './tutorial/placement.ts';
export type {
  AckedStroke,
  Anchor,
  ChapterId,
  GhostId,
  OverlayToggle,
  Point,
  StepId,
  TutorialFacts,
  TutorialStatus,
} from './tutorial/types.ts';
export type { HintFacts } from './hints/types.ts';
export { SURFACE_KEYS, surfaceKey } from './view3d/surface-names.ts';
