import { DEFAULT_DAYS_PER_SEASON, SEASONS_PER_YEAR, TICKS_PER_DAY } from '@formicarium/protocol';

/** 0 spring, 1 summer, 2 autumn, 3 winter at `tick` (the same rule as the HUD clock). */
export function worldSeason(tick: number): number {
  return Math.floor(tick / TICKS_PER_DAY / DEFAULT_DAYS_PER_SEASON) % SEASONS_PER_YEAR;
}
