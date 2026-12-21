/**
 * Colours of the predators (ADR-015 section 9, lane PRED-R). One crimson body in both themes with a
 * halo, the way an ant is a dark body in a light halo, so a hunter reads on the yellow trail, the
 * dark soil and the pale sand. The hue (about 350 degrees, cooler and darker than the vermillion of prey, and clear of the
 * purple queen and the pink no-entry glow) is no ant, food, prey or colony colour of palette P2, and the shape (eight legs, three to six times the length of a
 * worker) says "not an ant" without it. The bird shadow is an ink with a rim.
 */
import type { CanvasTheme } from './tokens.ts';

export interface PredatorColors {
  /** Body fill. */
  body: number;
  /** Halo round the body and the colour of the state cues and the kill-site marker. */
  halo: number;
  /** Bird shadow fill. */
  ink: number;
  /** Rim of the bird shadow (the edge of the danger area). */
  rim: number;
}

export const PREDATOR_COLORS: Readonly<Record<CanvasTheme, Readonly<PredatorColors>>> = {
  dark: { body: 0xb3122e, halo: 0xffd9de, ink: 0x000000, rim: 0xffd9de },
  light: { body: 0xb3122e, halo: 0xfbf6ea, ink: 0x1d1a14, rim: 0x7a0f22 },
};

export function predatorColors(theme: CanvasTheme): Readonly<PredatorColors> {
  return PREDATOR_COLORS[theme] ?? PREDATOR_COLORS.dark;
}
