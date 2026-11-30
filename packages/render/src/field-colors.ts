import { PheromoneType, decodeFieldKey } from '@formicarium/protocol';
import { COLORS } from './tokens.ts';

/**
 * Pheromone overlay palette of the active theme (palette P2, see tokens.ts): food trail yellow,
 * home bluish green, no entry reddish purple, alarm the extreme of the ground. Okabe-Ito hues, so the
 * glows stay apart under protan, deutan and tritan vision. `applyCanvasTheme` rewrites it in
 * place; the UI mirrors it as `--ph-food`, `--ph-home`, `--ph-noentry` and `--ph-alarm`.
 */
export const PHEROMONE_COLORS: Record<number, number> = {
  [PheromoneType.FoodTrail]: COLORS.phFood,
  [PheromoneType.Home]: COLORS.phHome,
  [PheromoneType.NoEntry]: COLORS.phNoEntry,
  /** War alarm (ADR-011): apart from the other three under every colour-vision type. */
  [PheromoneType.Alarm]: COLORS.phAlarm,
};
export const DEFAULT_PHEROMONE_COLOR = 0xffffff;
/** Opacity of a full-strength cell. */
export const OVERLAY_MAX_ALPHA = 0.85;

export function pheromoneColor(type: number): number {
  return PHEROMONE_COLORS[type] ?? DEFAULT_PHEROMONE_COLOR;
}

export function cssColor(rgb: number): string {
  return `#${rgb.toString(16).padStart(6, '0')}`;
}

export function overlayKeyType(key: number): number {
  return decodeFieldKey(key).type;
}

/** One chunk of display bytes to premultiplied RGBA (4 bytes per cell). */
export function fieldBytesToRgba(
  bytes: Uint8Array,
  rgb: number,
  maxAlpha: number,
  out: Uint8Array,
): void {
  const r = (rgb >> 16) & 255;
  const g = (rgb >> 8) & 255;
  const b = rgb & 255;
  for (let i = 0; i < bytes.length; i++) {
    const v = bytes[i] as number;
    const o = i * 4;
    if (v === 0) {
      out[o] = out[o + 1] = out[o + 2] = out[o + 3] = 0;
      continue;
    }
    const a = (v / 255) * maxAlpha;
    out[o] = Math.round(r * a);
    out[o + 1] = Math.round(g * a);
    out[o + 2] = Math.round(b * a);
    out[o + 3] = Math.round(255 * a);
  }
}

/**
 * Re-colour a chunk made by `fieldBytesToRgba` without its source bytes: the alpha channel still
 * holds the strength, so the colour channels are rebuilt from it (a theme switch).
 */
export function retintRgba(rgba: Uint8Array, rgb: number): void {
  const r = (rgb >> 16) & 255;
  const g = (rgb >> 8) & 255;
  const b = rgb & 255;
  for (let o = 0; o + 3 < rgba.length; o += 4) {
    const a = (rgba[o + 3] as number) / 255;
    if (a === 0) continue;
    rgba[o] = Math.round(r * a);
    rgba[o + 1] = Math.round(g * a);
    rgba[o + 2] = Math.round(b * a);
  }
}
