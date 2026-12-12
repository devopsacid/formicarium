import type { KeyValueStore } from '../hud-store.ts';

/** The two views of the world (ADR-012 section 4.1): 2D is the default, 3D is opt-in. */
export type ViewMode = '2d' | '3d';
/** Quality presets of the 3D view (ADR-012 section 4.9). */
export type QualityId = 'low' | 'medium' | 'high';
export const QUALITIES: readonly QualityId[] = ['low', 'medium', 'high'];

export const VIEW_KEY = 'formicarium.view.v1';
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

/** The remembered view; 2D when nothing valid is stored or storage is unavailable. */
export function savedView(storage: () => KeyValueStore | null): ViewMode {
  try {
    return parseView(storage()?.getItem(VIEW_KEY) ?? null) ?? '2d';
  } catch {
    return '2d';
  }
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
