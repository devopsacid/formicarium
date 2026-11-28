import { describe, expect, it } from 'vitest';
import {
  DIEL_COMPRESSION,
  TICKS_PER_DAY,
  dayClock,
  TICKS_PER_SIM_SECOND,
  behaviourTicks,
  dielTicks,
  lifeHistoryTicks,
  ticksPerYear,
  daysPerYear,
} from './time.ts';

describe('time (ADR-001)', () => {
  it('has the canonical constants', () => {
    expect(TICKS_PER_SIM_SECOND).toBe(10);
    expect(TICKS_PER_DAY).toBe(7200);
    expect(daysPerYear(7)).toBe(28);
    expect(ticksPerYear(7)).toBe(201_600);
  });

  it('converts behaviour-class seconds', () => {
    expect(behaviourTicks(240)).toBe(2400); // food trail half-life
    expect(behaviourTicks(1200)).toBe(12_000); // home marker
    expect(behaviourTicks(20)).toBe(200); // alarm
    expect(behaviourTicks(0.05)).toBe(1); // rounds half up: 0.5 tick
  });

  it('converts diel fractions', () => {
    expect(dielTicks(0.5)).toBe(3600);
    expect(dielTicks(1)).toBe(7200);
  });

  it('converts life-history days, multiplying before dividing (worked values)', () => {
    expect(lifeHistoryTicks(12, 7)).toBe(6628); // egg
    expect(lifeHistoryTicks(18, 7)).toBe(9942); // larva, pupa
    expect(lifeHistoryTicks(500, 7)).toBe(276_164); // worker lifespan
    expect(lifeHistoryTicks(365, 7)).toBe(201_600); // a real year is a game year
  });
});

describe('dayClock (the mapping the UI clock must show)', () => {
  it('one day is 7,200 ticks = 720 sim seconds = 12 real minutes at 1x, shown as 24 h', () => {
    expect(TICKS_PER_DAY).toBe(720 * TICKS_PER_SIM_SECOND);
    expect(dayClock(0)).toEqual({ day: 1, hour: 0, minute: 0 });
    expect(dayClock(TICKS_PER_DAY)).toEqual({ day: 2, hour: 0, minute: 0 });
    expect(dayClock(TICKS_PER_DAY - 1)).toEqual({ day: 1, hour: 23, minute: 59 });
    expect(dayClock(3600)).toEqual({ day: 1, hour: 12, minute: 0 });
  });

  it('at 1x (10 ticks per real second) one real minute advances the clock two hours, not one', () => {
    const oneRealMinuteAt1x = 60 * 10;
    expect(dayClock(oneRealMinuteAt1x)).toEqual({ day: 1, hour: 2, minute: 0 });
    expect(dayClock(300)).toEqual({ day: 1, hour: 1, minute: 0 }); // 30 real seconds: 1 h
    expect(dayClock(5)).toEqual({ day: 1, hour: 0, minute: 1 }); // 0.5 s: 1 clock minute
    // 1 clock minute = 5 ticks; so the factor is 120 (DIEL_COMPRESSION), not 2
    expect(1440 / 12).toBe(DIEL_COMPRESSION);
  });
});
