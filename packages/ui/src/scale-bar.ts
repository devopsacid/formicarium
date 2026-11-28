const NICE_CM = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000];

export interface ScaleBar {
  /** Length of the bar in screen px. */
  px: number;
  /** Length it stands for. */
  cm: number;
}

/**
 * The longest "round" length (1, 2, 5 times a power of ten cm) whose bar fits in `maxPx` at
 * `zoom` px per cm. Null when even 1 cm is wider than `maxPx` or the zoom is not usable.
 */
export function scaleBar(zoom: number, maxPx = 120): ScaleBar | null {
  if (!(zoom > 0) || !Number.isFinite(zoom)) return null;
  let best: ScaleBar | null = null;
  for (const cm of NICE_CM) {
    if (cm * zoom <= maxPx) best = { px: Math.round(cm * zoom), cm };
  }
  return best;
}

/** "50 cm" or "2 m": which catalog key and number to print for `cm`. */
export function scaleLabel(cm: number): { key: 'scale.cm' | 'scale.m'; n: number } {
  return cm >= 100 ? { key: 'scale.m', n: cm / 100 } : { key: 'scale.cm', n: cm };
}
