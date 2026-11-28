import { SIM_SECONDS_PER_DAY, TICKS_PER_DAY, TICKS_PER_SIM_SECOND } from '@formicarium/protocol';
import { describe, expect, it } from 'vitest';
import { formatClock, formatTick, worldClock } from './clock.ts';

describe('worldClock', () => {
  it('starts on day 1 at 00:00 in spring', () => {
    expect(worldClock(0)).toEqual({ day: 1, season: 0, hour: 0, minute: 0 });
  });
  it('maps ticks of the day to a 24 h clock', () => {
    expect(worldClock(TICKS_PER_DAY / 2)).toMatchObject({ day: 1, hour: 12, minute: 0 });
    expect(worldClock(TICKS_PER_DAY / 4 + 75)).toMatchObject({ hour: 6, minute: 15 });
    expect(worldClock(TICKS_PER_DAY - 1)).toMatchObject({ day: 1, hour: 23, minute: 59 });
    expect(worldClock(TICKS_PER_DAY)).toMatchObject({ day: 2, hour: 0, minute: 0 });
  });
  it('changes season every 7 days and wraps the year after 28', () => {
    expect(worldClock(6 * TICKS_PER_DAY).season).toBe(0);
    expect(worldClock(7 * TICKS_PER_DAY)).toMatchObject({ day: 8, season: 1 });
    expect(worldClock(21 * TICKS_PER_DAY).season).toBe(3);
    expect(worldClock(28 * TICKS_PER_DAY)).toMatchObject({ day: 29, season: 0 });
  });
});

describe('clock against wall time (ADR-001)', () => {
  // At 1x the sim runs 10 ticks per wall second, so a day (7,200 ticks) is 12 real minutes and
  // the 24 h face advances 2 hours per real minute. That is by design, not a doubled clock.
  const ticksAfter = (wallSeconds: number, speed: number): number =>
    wallSeconds * TICKS_PER_SIM_SECOND * speed;

  it('one day is 720 sim seconds, i.e. 12 real minutes at 1x', () => {
    expect(TICKS_PER_DAY).toBe(SIM_SECONDS_PER_DAY * TICKS_PER_SIM_SECOND);
    expect(worldClock(ticksAfter(12 * 60, 1))).toMatchObject({ day: 2, hour: 0, minute: 0 });
  });
  it('shows 2 game hours after one real minute at 1x', () => {
    expect(worldClock(ticksAfter(60, 1))).toMatchObject({ day: 1, hour: 2, minute: 0 });
    expect(worldClock(ticksAfter(30, 1))).toMatchObject({ hour: 1, minute: 0 });
  });
  it('runs 3 and 10 times as fast at 3x and 10x', () => {
    expect(worldClock(ticksAfter(60, 3))).toMatchObject({ hour: 6 });
    expect(worldClock(ticksAfter(60, 10))).toMatchObject({ hour: 20 });
  });
});

describe('formatting', () => {
  it('pads the clock and groups the tick counter', () => {
    expect(formatClock({ day: 3, season: 1, hour: 7, minute: 5 })).toBe('07:05');
    expect(formatTick(1234567)).toBe('1,234,567');
  });
});
