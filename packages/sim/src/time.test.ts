import { describe, expect, it } from 'vitest';
import {
  TICKS_PER_DAY,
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
