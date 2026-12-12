/** Small look helpers shared by the 3D layers: hex to float colour (no colour-space conversion, see shaders.ts) and the light levels per theme. */
import type { Vector3 } from 'three';
import type { CanvasTheme } from '@formicarium/render/tokens';

export function hexVec3(hex: number, out: Vector3): Vector3 {
  return out.set(((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255);
}

/** Terrain light per theme: ambient and sun strength (the ART lane tunes these). */
export const ANT_SHARED_LIGHT: Readonly<Record<CanvasTheme, { ambient: number; sun: number }>> = {
  dark: { ambient: 0.62, sun: 0.62 },
  light: { ambient: 0.72, sun: 0.5 },
};
