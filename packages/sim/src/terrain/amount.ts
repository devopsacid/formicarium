/**
 * Stateless per-cadence amounts (ADR-012 addendum "S-TER pre-build rulings" 3). A rate of `A`
 * milli-hq per game hour is split at init into `q = floor(A / 6000)` and `r = A - 6000 q`; the
 * amount of cadence `n` (with `m = n % 6000`) is
 * `q + floor((m + 1) r / 6000) - floor(m r / 6000)`. Over any 6,000 consecutive cadences it sums
 * to exactly `A` hq, it needs no state, hash word or save word, and every product stays below
 * 2^31 because `r < 6000`.
 */
import { AMOUNT_PERIOD } from './constants.ts';

/** `floor(A / 6000)`. */
export function rateQ(a: number): number {
  return Math.floor(a / AMOUNT_PERIOD);
}

/** `A - 6000 floor(A / 6000)`. */
export function rateR(a: number): number {
  return a - Math.floor(a / AMOUNT_PERIOD) * AMOUNT_PERIOD;
}

/** hq of cadence `m` (0 .. 5,999) for the split rate `(q, r)`. */
export function cadenceAmount(q: number, r: number, m: number): number {
  return q + Math.floor(((m + 1) * r) / AMOUNT_PERIOD) - Math.floor((m * r) / AMOUNT_PERIOD);
}
