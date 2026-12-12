/**
 * Hex to float colour for the 3D layers' uniforms (no colour-space conversion, see shaders.ts).
 * The light per theme, biome and preset is in `art/lighting.ts`.
 */
import type { Vector3 } from 'three';

export function hexVec3(hex: number, out: Vector3): Vector3 {
  return out.set(((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255);
}
