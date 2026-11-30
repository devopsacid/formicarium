import { PheromoneType, decodeFieldKey } from '@formicarium/protocol';

/**
 * Pheromone overlay palette (tokens). Colour-blind-safe: picked from the Okabe-Ito set so the
 * three types stay apart under protan, deutan and tritan vision (yellow, sky blue, reddish
 * purple). The UI mirrors these as CSS custom properties `--ph-food`, `--ph-home`,
 * `--ph-noentry`.
 */
export const PHEROMONE_COLORS: Readonly<Record<number, number>> = {
  [PheromoneType.FoodTrail]: 0xf0e442,
  [PheromoneType.Home]: 0x56b4e9,
  [PheromoneType.NoEntry]: 0xcc79a7,
  /** War alarm (ADR-011): white, apart from the other three under every colour-vision type. */
  [PheromoneType.Alarm]: 0xffffff,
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
