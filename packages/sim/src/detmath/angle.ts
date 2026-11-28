import { ATAN_BAM, COS_Q14, SIGMOID_Q16 } from '../generated/tables.ts';

/** Binary angle: 65,536 steps per turn; 0 = +x, 16,384 = +y (y south). */
export const BAM_PER_TURN = 65536;
/** Antenna offset: 30 degrees. */
export const ANTENNA_BAM = 5461;

/** cos of table index i in the 4096-step domain, Q14. `i` must be in [0, 4096). */
export function cosQ14At(i: number): number {
  return COS_Q14[i] as number;
}

/** sin of table index i, Q14: `COS_Q14[(i - 1024) & 4095]`. */
export function sinQ14At(i: number): number {
  return COS_Q14[(i - 1024) & 4095] as number;
}

/**
 * Displacement along x in pu for one tick: `speed` in 1/4096 cm per tick, heading in BAM.
 * `(speed * cos + 131072) >> 18`, round half up; the product stays below 2^31. Multiply by dt
 * after rounding.
 */
export function dispX(speed: number, heading: number): number {
  return (speed * (COS_Q14[heading >>> 4] as number) + 131072) >> 18;
}

export function dispY(speed: number, heading: number): number {
  return (speed * (COS_Q14[((heading >>> 4) - 1024) & 4095] as number) + 131072) >> 18;
}

export function addHeading(heading: number, delta: number): number {
  return (heading + delta) & 0xffff;
}

/** Shortest signed arc from h0 to h1 in BAM, in [-32768, 32767]. */
export function headingDiff(h0: number, h1: number): number {
  return (((h1 - h0 + 32768) & 0xffff) - 32768) | 0;
}

/**
 * Heading of the vector (dx, dy) in BAM (0 for the zero vector). Octant reduction with the
 * first-octant table; |dx|, |dy| < 2^31.
 */
export function atan2Bam(dy: number, dx: number): number {
  const ax = dx < 0 ? -dx : dx;
  const ay = dy < 0 ? -dy : dy;
  if (ax === 0 && ay === 0) return 0;
  let a: number; // angle of (ax, ay) in [0, 16384]
  if (ay <= ax) {
    a = ATAN_BAM[Math.floor((ay * 1024 + (ax >> 1)) / ax)] as number;
  } else {
    a = 16384 - (ATAN_BAM[Math.floor((ax * 1024 + (ay >> 1)) / ay)] as number);
  }
  if (dx >= 0) return dy >= 0 ? a : (65536 - a) & 0xffff;
  return dy >= 0 ? 32768 - a : 32768 + a;
}

/** Sigmoid lookup, Q16: `i = clamp(floor(fround(x * 64)) + 512, 0, 1023)`. */
export function sigmoidLookupQ16(x: number): number {
  const i = Math.floor(Math.fround(x * 64)) + 512;
  return SIGMOID_Q16[i < 0 ? 0 : i > 1023 ? 1023 : i] as number;
}
