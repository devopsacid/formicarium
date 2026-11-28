import { describe, expect, it } from 'vitest';
import {
  dailyRateNgPerTickQ8,
  designGameDaysTicks,
  designPerGameDayNgPerTickQ8,
  designSecTicks,
  lifeHistoryRateQ32,
  lifeHistoryTicksOf,
  lifeHistoryTotalNg,
  loadNg,
  q16,
  q8,
  speedUnits,
  stockNg,
  timeBasis,
  toInt32,
  toTicks,
  toUint16,
} from './convert.ts';

const Y28 = timeBasis(7);

// Worked examples are the numbers of docs/design/m1-colony-numbers.md section 9 (N§9).
describe('time basis', () => {
  it('Y = 4 x days per season; the default season is 7 days', () => {
    expect(Y28.daysPerYear).toBe(28);
    expect(timeBasis().daysPerYear).toBe(28);
    expect(timeBasis(14).daysPerYear).toBe(56);
  });
});

describe('behaviour class: ticks = round(s x 10)', () => {
  it.each([
    ['sourceFeedS 30 s', 30, 300],
    ['larvaFeedBoutS 10 s', 10, 100],
    ['undertakerPickupS 3 s', 3, 30],
    ['foodTrail half-life 240 s', 240, 2400],
  ])('%s', (_n, s, ticks) => {
    expect(toTicks('x', Math.round(s * 10))).toBe(ticks);
  });
});

describe('life-history class: ticks = round(d x Y x 7200 / 365), years x 365 first (N9.2)', () => {
  it.each([
    ['egg 12 d', 12, 6628],
    ['larva 18 d', 18, 9942],
    ['pupa 18 d', 18, 9942],
    ['worker lifespan 500 d', 500, 276_164],
    ['callow 5 d', 5, 2762],
    ['nurseBiasEnd 30 d', 30, 16_570],
    ['forageBiasStart 60 d', 60, 33_140],
    ['larvaStallLimit 3 d', 3, 1657],
  ])('%s', (_n, days, ticks) => {
    expect(lifeHistoryTicksOf(days, Y28)).toBe(ticks);
  });
  it('queen 20 years = 20 game years = 4,032,000 ticks; the lab record of N9.2 (10,592 d) = 5,850,266', () => {
    expect(lifeHistoryTicksOf(20 * 365, Y28)).toBe(4_032_000);
    expect(lifeHistoryTicksOf(10_592, Y28)).toBe(5_850_266);
  });
  it('scales with the season length', () => {
    expect(lifeHistoryTicksOf(12, timeBasis(14))).toBe(13_256);
  });
});

describe('life-history totals: ng = round(ug x 1000 x Y / 365)', () => {
  it('protein per worker 1,000 ug -> 76.7 ug (76,712 ng)', () => {
    expect(lifeHistoryTotalNg(1000, Y28)).toBe(76_712);
  });
  it('larval sugar 500 ug -> 38.4 ug; protein per egg 40 ug -> 3.07 ug', () => {
    expect(lifeHistoryTotalNg(500, Y28)).toBe(38_356);
    expect(lifeHistoryTotalNg(40, Y28)).toBe(3068);
  });
});

describe('life-history rates: Q32 per tick = round(r x 365 x 2^32 / (Y x 7200)) (N9.3)', () => {
  it('eggs 1 per real day = 13.04 per game day = 0.001811 per tick', () => {
    const q = lifeHistoryRateQ32(1, Y28, 'eggBase');
    expect(q).toBe(7_776_106);
    expect(q / 4294967296).toBeCloseTo(0.001811, 6);
  });
  it('0.04 per worker per real day = 7.242e-5 per tick', () => {
    const q = lifeHistoryRateQ32(0.04, Y28, 'eggsPerWorker');
    expect(q).toBe(311_044);
    expect(q / 4294967296).toBeCloseTo(7.242e-5, 8);
  });
  it('forager hazard 0.02 per real day = 0.2607 per game day = 3.621e-5 per tick', () => {
    const q = lifeHistoryRateQ32(0.02, Y28, 'hazard');
    expect(q).toBe(155_522);
    expect(q / 4294967296).toBeCloseTo(3.621e-5, 8);
  });
  it('the ceiling of 100 eggs per real day is 0.1811 per tick', () => {
    expect(lifeHistoryRateQ32(100, Y28, 'eggMax') / 4294967296).toBeCloseTo(0.1811, 4);
  });
  it('a rate of one or more per tick does not fit Q32 and fails naming the field', () => {
    expect(() => lifeHistoryRateQ32(600, Y28, 'castes.queen.eggMaxRatePerRealDay')).toThrow(
      /castes\.queen\.eggMaxRatePerRealDay/,
    );
  });
  it('zero stays zero', () => {
    expect(lifeHistoryRateQ32(0, Y28, 'inside')).toBe(0);
  });
});

describe('daily rates: ng per tick, Q8 = round(ug x 1000 x 256 / 7200), not time-scaled', () => {
  it('worker rest 20 ug per day -> 711 (2.78 ng per tick)', () => {
    expect(dailyRateNgPerTickQ8(20)).toBe(711);
    expect(dailyRateNgPerTickQ8(20) / 256).toBeCloseTo(2.7773, 3);
  });
  it('queen 130 ug -> 4,622; colony average 35 ug -> 1,244 (0.004861 ug per tick)', () => {
    expect(dailyRateNgPerTickQ8(130)).toBe(4622);
    expect(dailyRateNgPerTickQ8(35)).toBe(1244);
  });
  it('does not depend on the season length (ADR-001 daily rate)', () => {
    expect(dailyRateNgPerTickQ8(20)).toBe(711);
  });
});

describe('stocks and loads', () => {
  it('stocks are ug x 1000, no time scaling: crop 100 ug = 100,000 ng', () => {
    expect(stockNg(100)).toBe(100_000);
    expect(stockNg(10)).toBe(10_000);
  });
  it('loads are the real load x k: k = 1 gives 100 ug, k = 120 gives 12 mg (N5.2)', () => {
    expect(loadNg(100, 1)).toBe(100_000);
    expect(loadNg(100, 120)).toBe(12_000_000);
    expect(loadNg(100, 2.5)).toBe(250_000);
  });
});

describe('speed and fixed-point fractions', () => {
  it('3 cm/s = 1,229 speed units (1/4,096 cm per tick)', () => {
    expect(speedUnits(3, 'speed')).toBe(1229);
  });
  it('a speed beyond Uint16 fails', () => {
    expect(() => speedUnits(170, 'castes.worker.speedCmS')).toThrow(/castes\.worker\.speedCmS/);
  });
  it('Q8 and Q16 round to the 1/256 and 1/65536 grids', () => {
    expect(q8(0.5)).toBe(128);
    expect(q8(0.2)).toBe(51);
    expect(q16(0.008)).toBe(524);
    expect(q16(0.1)).toBe(6554);
  });
});

describe('design class', () => {
  it('Sec x 10: death cue 60 s -> 600 ticks', () => {
    expect(designSecTicks(60, 'deathCueDelaySec')).toBe(600);
  });
  it('GameDays x 7,200: ramp 1 -> 7,200; satiety window 0.5 -> 3,600; corpse 2 -> 14,400', () => {
    expect(designGameDaysTicks(1, 'policyRampGameDays')).toBe(7200);
    expect(designGameDaysTicks(0.5, 'queenLayingSatietyWindowGameDays')).toBe(3600);
    expect(designGameDaysTicks(2, 'corpseDecayToGoneGameDays')).toBe(14_400);
  });
  it('PerGameDay is ng per tick in Q8: 25 mg per game day = 888,889', () => {
    expect(designPerGameDayNgPerTickQ8(25_000, 'renew')).toBe(888_889);
  });
});

describe('loader assertions name the field', () => {
  it('Int32 results stay below 2^31 - 1', () => {
    expect(toInt32('a.b', 2_147_483_646)).toBe(2_147_483_646);
    expect(() => toInt32('a.b', 2_147_483_647)).toThrow(/a\.b/);
  });
  it('Uint16 results stay below 65,536', () => {
    expect(toUint16('speed', 65_535)).toBe(65_535);
    expect(() => toUint16('speed', 65_536)).toThrow(/speed/);
  });
  it('a tick count of 0 fails where the schema needs at least 1 tick', () => {
    expect(toTicks('x', 1)).toBe(1);
    expect(() => toTicks('brood.eggDurationRealDays', 0)).toThrow(/eggDurationRealDays/);
  });
});
