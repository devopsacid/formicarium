import { DEFAULT_DAYS_PER_SEASON, SEASONS_PER_YEAR, TICKS_PER_DAY } from '@formicarium/protocol';

export interface WorldClock {
  /** 1-based day since the start. */
  day: number;
  /** 0 spring, 1 summer, 2 autumn, 3 winter; changes every 7 days (ADR-001). */
  season: number;
  hour: number;
  minute: number;
}

/** Day clock from the tick counter: one sim day (7,200 ticks) maps to 24 h. */
export function worldClock(tick: number): WorldClock {
  const dayIndex = Math.floor(tick / TICKS_PER_DAY);
  const tod = tick - dayIndex * TICKS_PER_DAY;
  const minutes = Math.floor((tod * 24 * 60) / TICKS_PER_DAY);
  return {
    day: dayIndex + 1,
    season: Math.floor(dayIndex / DEFAULT_DAYS_PER_SEASON) % SEASONS_PER_YEAR,
    hour: Math.floor(minutes / 60),
    minute: minutes % 60,
  };
}

export function formatClock(c: WorldClock): string {
  return `${String(c.hour).padStart(2, '0')}:${String(c.minute).padStart(2, '0')}`;
}

export function formatTick(tick: number): string {
  return String(Math.trunc(tick)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}
