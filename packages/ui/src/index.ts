export const PACKAGE_NAME = '@formicarium/ui';
export { mountHud, Hud, DebugReadout, TimeControls } from './hud.tsx';
export type { TimeHandlers } from './hud.tsx';
export { createHudStore, initialHudState } from './hud-store.ts';
export type { HudState, HudStore } from './hud-store.ts';
export { t, setCatalog } from './i18n/index.ts';
export type { MessageKey } from './i18n/index.ts';
