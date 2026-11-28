/**
 * Canonical time constants (ADR-001). The protocol owns the copy so that `sim`, `render`, `ui`
 * and the worker share one definition without `protocol` importing `sim`.
 */
export const TICKS_PER_SIM_SECOND = 10;
export const SIM_MS_PER_TICK = 100;
export const SIM_SECONDS_PER_DAY = 720;
export const TICKS_PER_DAY = 7_200;
export const SEASONS_PER_YEAR = 4;
export const DEFAULT_DAYS_PER_SEASON = 7;
export const REAL_DAYS_PER_REAL_YEAR = 365;
export const REAL_SECONDS_PER_REAL_DAY = 86_400;
export const DIEL_COMPRESSION = 120;
/** Ticks per wall second = 10 * level; pause = no ticks. */
export const SPEED_LEVELS = [1, 3, 10] as const;
export type SpeedLevel = (typeof SPEED_LEVELS)[number];

export function isSpeedLevel(value: unknown): value is SpeedLevel {
  return value === 1 || value === 3 || value === 10;
}
