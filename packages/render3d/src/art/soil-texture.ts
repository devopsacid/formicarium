/**
 * The baked "art" texture of the terrain shader: one small repeating RGBA image, made once.
 *
 *   R  topsoil share of the block's cut side (1 dark topsoil, 0 subsoil), with its wavy lower edge
 *   G  brightness of the cut side (mottling and faint strata), stored / `ART_GAIN`
 *   B  stones in the subsoil
 *   A  a value per ground cell: read with linear filtering it is the soft brightness blotches
 *
 * RGB is addressed by (cm along the side / `ART_W`, cm below the turf / `ART_DEPTH_CM`), A by the
 * ground cell (one texel a cell). Both wrap. A fetch here replaces four value-noise calls in the
 * fragment shader, which a software rasteriser runs for every terrain pixel whether it is on the
 * side or not (measured: docs/design/environments-art.md section 7).
 */
/** Thickness of the dark topsoil band on the cut side, cm. */
export const TOPSOIL_CM = 3.2;
export const ART_W = 128;
export const ART_H = 64;
/** Depth below the turf that the texture's height spans (its rows repeat below that). */
export const ART_DEPTH_CM = 48;
/** G holds brightness / `ART_GAIN` (brightness runs 0.79 to 1.1). */
export const ART_GAIN = 1.1;

function hash(x: number, y: number, salt: number): number {
  let h = Math.imul(x + 0x9e37, 0x27d4eb2d) ^ Math.imul(y + salt * 0x1f35, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
}

/** Value noise whose lattice wraps every `period` cells in x, so the texture tiles along the side. */
function pnoise(x: number, y: number, period: number, salt: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  let fx = x - xi;
  let fy = y - yi;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  const x0 = ((xi % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const a = hash(x0, yi, salt);
  const b = hash(x1, yi, salt);
  const c = hash(x0, yi + 1, salt);
  const d = hash(x1, yi + 1, salt);
  return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
}

const smooth = (e0: number, e1: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/** Fill `out` (`ART_W` x `ART_H` RGBA bytes) and return it. The same bytes on every call. */
export function bakeArtTexture(out = new Uint8Array(ART_W * ART_H * 4)): Uint8Array {
  const rowCm = ART_DEPTH_CM / ART_H;
  for (let y = 0; y < ART_H; y++)
    for (let x = 0; x < ART_W; x++) {
      const below = (y + 0.5) * rowCm;
      // lattice periods along the side: 14, 64, 9 and 76 cells in 128 cm
      const wave = pnoise((x * 14) / ART_W, 3, 14, 1);
      const top = 1 - smooth(0, 1.6, below - TOPSOIL_CM - (wave - 0.5) * 3);
      const mottle = 0.9 + 0.2 * pnoise(x * 0.5, below * 1.2, 64, 2);
      const strata = 1 - 0.12 * smooth(0.62, 0.9, pnoise((x * 9) / ART_W, below * 1.1, 9, 3));
      const stone = smooth(0.8, 0.86, pnoise((x * 76) / ART_W, below * 0.8, 76, 4)) * (1 - top);
      const o = (y * ART_W + x) * 4;
      out[o] = Math.round(top * 255);
      out[o + 1] = Math.round(((mottle * strata) / ART_GAIN) * 255);
      out[o + 2] = Math.round(stone * 255);
      out[o + 3] = Math.round(hash(x, y, 5) * 255);
    }
  return out;
}
