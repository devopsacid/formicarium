/** Integer helpers and derived random forms (ADR-002 sections 1 and 5). */

/** Truncating division, exact for |a|, |b| < 2^31. */
export function truncDiv(a: number, b: number): number {
  return (a / b) | 0;
}

/** Flooring division, exact for |a|, |b| < 2^31. */
export function floorDiv(a: number, b: number): number {
  return Math.floor(a / b);
}

export function clampInt(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** floor(sqrt(n)) for integer 0 <= n < 2^52. */
export function isqrt(n: number): number {
  let r = Math.floor(Math.sqrt(n));
  if (r * r > n) r--;
  else if ((r + 1) * (r + 1) <= n) r++;
  return r;
}

/** Uniform integer in [0, n) from a uint32 draw; n < 2^21. */
export function uniform(u: number, n: number): number {
  return Math.floor((u * n) / 4294967296);
}

/** Triangular noise in [-65535, 65535] from a uint32 draw. */
export function triangular(u: number): number {
  return (u & 0xffff) + (u >>> 16) - 65535;
}

/** Bernoulli with Q16 probability p (0..65536 inclusive): hit if `(u >>> 16) < p`. */
export function bernoulliQ16(u: number, p: number): boolean {
  return u >>> 16 < p;
}
