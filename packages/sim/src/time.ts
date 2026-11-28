/** Time scales (ADR-001). The protocol owns the canonical constants; this adds the helpers. */
import {
  DEFAULT_DAYS_PER_SEASON,
  REAL_DAYS_PER_REAL_YEAR,
  SEASONS_PER_YEAR,
  TICKS_PER_DAY,
} from '@formicarium/protocol';

export {
  DEFAULT_DAYS_PER_SEASON,
  DIEL_COMPRESSION,
  REAL_DAYS_PER_REAL_YEAR,
  REAL_SECONDS_PER_REAL_DAY,
  SEASONS_PER_YEAR,
  SIM_MS_PER_TICK,
  SIM_SECONDS_PER_DAY,
  SPEED_LEVELS,
  TICKS_PER_DAY,
  TICKS_PER_SIM_SECOND,
} from '@formicarium/protocol';
export type { SpeedLevel } from '@formicarium/protocol';

export function daysPerYear(daysPerSeason: number = DEFAULT_DAYS_PER_SEASON): number {
  return SEASONS_PER_YEAR * daysPerSeason;
}

export function ticksPerYear(daysPerSeason: number = DEFAULT_DAYS_PER_SEASON): number {
  return daysPerYear(daysPerSeason) * TICKS_PER_DAY;
}

/** Behaviour class: real seconds to ticks (x1). Data-load time only. */
export function behaviourTicks(seconds: number): number {
  return Math.round(seconds * 10);
}

/** Diel class: fraction of a day to ticks. */
export function dielTicks(fractionOfDay: number): number {
  return Math.round(fractionOfDay * TICKS_PER_DAY);
}

/** Life-history class: real days to ticks; multiplies before dividing (ADR-001). */
export function lifeHistoryTicks(
  realDays: number,
  daysPerSeason: number = DEFAULT_DAYS_PER_SEASON,
): number {
  return Math.round(
    (realDays * daysPerYear(daysPerSeason) * TICKS_PER_DAY) / REAL_DAYS_PER_REAL_YEAR,
  );
}
