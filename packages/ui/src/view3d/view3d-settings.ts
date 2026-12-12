import type { KeyValueStore } from '../hud-store.ts';

/** The two views of the world (ADR-012 section 4.1): 3D is the default (owner decision 2026-12-12), 2D the fallback. */
export type ViewMode = '2d' | '3d';
/** Quality presets of the 3D view (ADR-012 section 4.9). */
export type QualityId = 'low' | 'medium' | 'high';
export const QUALITIES: readonly QualityId[] = ['low', 'medium', 'high'];

export const DEFAULT_VIEW: ViewMode = '3d';
export const VIEW_MODES: readonly ViewMode[] = ['3d', '2d'];
export const VIEW_KEY = 'formicarium.view.v1';
/** Device note: why 3D was given up on this device (`slow` or `context-lost`); not the player's pick. */
export const FALLBACK_KEY = 'formicarium.view.fallback.v1';
export type FallbackNote = 'slow' | 'context-lost';
export const QUALITY_KEY = 'formicarium.quality.v1';

/** One press of a rotate button turns the camera by this much. */
export const ROTATE_STEP_DEG = 15;
/** One press of a tilt button changes the pitch by this much, inside the orbit limits. */
export const TILT_STEP_DEG = 8;
export const PITCH_MIN_DEG = 15;
export const PITCH_MAX_DEG = 89;

export function parseView(raw: string | null): ViewMode | null {
  return raw === '2d' || raw === '3d' ? raw : null;
}
export function parseQuality(raw: string | null): QualityId | null {
  return QUALITIES.find((q) => q === raw) ?? null;
}

/** The view the player picked and the page remembered, or null when there is no valid choice. */
export function chosenView(storage: () => KeyValueStore | null): ViewMode | null {
  try {
    return parseView(storage()?.getItem(VIEW_KEY) ?? null);
  } catch {
    return null;
  }
}
/** The view to start in: the remembered choice, else 3D (the default for a new player). */
export function savedView(storage: () => KeyValueStore | null): ViewMode {
  return chosenView(storage) ?? DEFAULT_VIEW;
}
export function rememberView(storage: () => KeyValueStore | null, view: ViewMode): void {
  try {
    storage()?.setItem(VIEW_KEY, view);
  } catch {
    // the choice lasts for this visit only
  }
}

/** The quality the player chose, or null (then `defaultQuality` applies). */
export function savedQuality(storage: () => KeyValueStore | null): QualityId | null {
  try {
    return parseQuality(storage()?.getItem(QUALITY_KEY) ?? null);
  } catch {
    return null;
  }
}
export function rememberQuality(storage: () => KeyValueStore | null, quality: QualityId): void {
  try {
    storage()?.setItem(QUALITY_KEY, quality);
  } catch {
    // the choice lasts for this visit only
  }
}

/** Phones (coarse pointer) start on the low preset and may raise it; other devices on medium. */
export function defaultQuality(coarsePointer: boolean): QualityId {
  return coarsePointer ? 'low' : 'medium';
}

/** The pitch after one tilt step (`dir` +1 looks more from above), clamped to the orbit limits. */
export function stepPitchDeg(pitchDeg: number, dir: 1 | -1): number {
  return Math.min(PITCH_MAX_DEG, Math.max(PITCH_MIN_DEG, pitchDeg + dir * TILT_STEP_DEG));
}

/** The note a slow or context-lost fallback left on this device, or null. */
export function savedFallback(storage: () => KeyValueStore | null): FallbackNote | null {
  try {
    const v = storage()?.getItem(FALLBACK_KEY) ?? null;
    return v === 'slow' || v === 'context-lost' ? v : null;
  } catch {
    return null;
  }
}
export function rememberFallback(storage: () => KeyValueStore | null, note: FallbackNote): void {
  try {
    storage()?.setItem(FALLBACK_KEY, note);
  } catch {
    // the note lasts for this visit only
  }
}
/** An explicit 3D pick clears the note (KeyValueStore has no remove: an empty value reads as none). */
export function clearFallback(storage: () => KeyValueStore | null): void {
  try {
    storage()?.setItem(FALLBACK_KEY, '');
  } catch {
    // nothing to clear
  }
}
