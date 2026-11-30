import type { KeyValueStore } from '../hud-store.ts';

/** UI scale steps in percent (the spec asks for 80 to 150). */
export const UI_SCALES = [80, 100, 125, 150] as const;
export type UiScale = (typeof UI_SCALES)[number];
export const DEFAULT_UI_SCALE: UiScale = 100;
export const UI_SCALE_KEY = 'formicarium.uiScale.v1';

export function parseUiScale(raw: string | null): UiScale | null {
  const n = raw === null ? NaN : Number(raw);
  return UI_SCALES.find((s) => s === n) ?? null;
}

/** The saved scale; 100 when nothing valid is stored or storage is unavailable. */
export function savedUiScale(storage: () => KeyValueStore | null): UiScale {
  try {
    return parseUiScale(storage()?.getItem(UI_SCALE_KEY) ?? null) ?? DEFAULT_UI_SCALE;
  } catch {
    return DEFAULT_UI_SCALE;
  }
}

export function rememberUiScale(storage: () => KeyValueStore | null, scale: UiScale): void {
  try {
    storage()?.setItem(UI_SCALE_KEY, String(scale));
  } catch {
    // the choice lasts for this visit only
  }
}
