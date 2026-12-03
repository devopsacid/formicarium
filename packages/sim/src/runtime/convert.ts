/**
 * Conversion classes of ADR-005 section 5, applied once at load. Every product is taken before
 * any division; results are integers (ticks, ng, Q8/Q16/Q32) or small floats. Failures name the
 * field (`path`), so a bad data file points at its own key.
 */
import { DEFAULT_DAYS_PER_SEASON, SEASONS_PER_YEAR, TICKS_PER_DAY } from '../time.ts';

export const NG_PER_UG = 1000;
const INT32_MAX = 2_147_483_647;
const TWO32 = 4_294_967_296;
const REAL_DAYS_PER_YEAR = 365;

export interface TimeBasis {
  daysPerSeason: number;
  /** Y of ADR-001: game days per game year. */
  daysPerYear: number;
}

export function timeBasis(daysPerSeason: number = DEFAULT_DAYS_PER_SEASON): TimeBasis {
  return { daysPerSeason, daysPerYear: SEASONS_PER_YEAR * daysPerSeason };
}

function fail(path: string, message: string): never {
  throw new Error(`${path}: ${message}`);
}

/** Int32 result: below 2^31 - 1 (the column type; ADR-005 loader assertion). */
export function toInt32(path: string, v: number): number {
  if (!Number.isInteger(v) || v < -INT32_MAX || v >= INT32_MAX)
    fail(path, `${v} does not fit Int32 (below 2^31 - 1)`);
  return v;
}

/** Uint16 result: below 65,536. */
export function toUint16(path: string, v: number): number {
  if (!Number.isInteger(v) || v < 0 || v > 65_535) fail(path, `${v} does not fit Uint16`);
  return v;
}

export function toUint32(path: string, v: number): number {
  if (!Number.isInteger(v) || v < 0 || v >= TWO32) fail(path, `${v} does not fit Uint32`);
  return v;
}

/** A tick count where the schema says `x-min-ticks: 1`: at least one tick. */
export function toTicks(path: string, v: number): number {
  if (!Number.isInteger(v) || v < 1) fail(path, `${v} ticks; at least 1 tick is needed`);
  return toUint32(path, v);
}

/** behaviour: `...S`, ticks = round(s x 10). */
export function behaviourTicksOf(path: string, seconds: number): number {
  return toTicks(path, Math.round(seconds * 10));
}

/** speed: `...CmS`, units of 1/4,096 cm per tick = round(v x 4096 / 10), Uint16. */
export function speedUnits(cmS: number, path: string): number {
  return toUint16(path, Math.round((cmS * 4096) / 10));
}

/** lifeHistory: `...RealDays` (years x 365 first), ticks = round(d x Y x 7200 / 365). */
export function lifeHistoryTicksOf(realDays: number, basis: TimeBasis): number {
  return Math.round((realDays * basis.daysPerYear * TICKS_PER_DAY) / REAL_DAYS_PER_YEAR);
}

/** lifeHistoryTotal: a total over a life-history duration, ng = round(ug x 1000 x Y / 365). */
export function lifeHistoryTotalNg(ug: number, basis: TimeBasis): number {
  return Math.round((ug * NG_PER_UG * basis.daysPerYear) / REAL_DAYS_PER_YEAR);
}

/**
 * lifeHistoryRate: a count or probability per real day, as a Q32 probability or rate per tick =
 * round(r x 365 x 2^32 / (Y x 7200)). Per game day it is r x 365 / Y.
 */
export function lifeHistoryRateQ32(perRealDay: number, basis: TimeBasis, path: string): number {
  const q = Math.round(
    (perRealDay * REAL_DAYS_PER_YEAR * TWO32) / (basis.daysPerYear * TICKS_PER_DAY),
  );
  if (q >= TWO32) fail(path, `a rate of ${perRealDay} per real day is one or more per tick`);
  return q;
}

/** dailyRate: energy per real day = per game day; ng per tick in Q8 = round(ug x 1000 x 256 / 7200). */
export function dailyRateNgPerTickQ8(ugPerDay: number): number {
  return Math.round((ugPerDay * NG_PER_UG * 256) / TICKS_PER_DAY);
}

/** stock: game units as given, ng = round(ug x 1000); no time scaling. */
export function stockNg(ug: number): number {
  return Math.round(ug * NG_PER_UG);
}

/** load: ng = round(ug x 1000 x multiplier), multiplier 1..120. */
export function loadNg(realLoadUg: number, multiplier: number): number {
  return Math.round(realLoadUg * NG_PER_UG * multiplier);
}

/** design `...Sec`: x 10. */
export function designSecTicks(sec: number, path: string): number {
  return toTicks(path, Math.round(sec * 10));
}

/** design `...GameDays`: x 7,200. */
export function designGameDaysTicks(days: number, path: string): number {
  return toTicks(path, Math.round(days * TICKS_PER_DAY));
}

/** design `...PerGameDay` in ug: ng per tick in Q8. */
export function designPerGameDayNgPerTickQ8(ugPerGameDay: number, path: string): number {
  return toInt32(path, dailyRateNgPerTickQ8(ugPerGameDay));
}

/** Fractions as fixed point: Q8 is 1/256 (1.0 = 256), as the M0 loader. */
export function q8(fraction: number): number {
  return Math.round(fraction * 256);
}

export function q16(p: number): number {
  return Math.round(p * 65_536);
}

export function q32(p: number, path: string): number {
  const q = Math.round(p * TWO32);
  if (q >= TWO32) fail(path, 'probability of 1 does not fit Q32');
  return q;
}

/** Ticks in one game hour (diel class, ADR-006 numbers file section 0.1): 7,200 / 24. */
export const TICKS_PER_GAME_HOUR = TICKS_PER_DAY / 24;

/**
 * diel hazard: a probability per game hour as a Q32 probability per visit of `periodTicks`
 * ticks, round(p x periodTicks x 2^32 / 300). A real hour of weather is a game hour; no
 * life-history scaling.
 */
export function dielHazardPerVisitQ32(
  perGameHour: number,
  periodTicks: number,
  path: string,
): number {
  return q32((perGameHour * periodTicks) / TICKS_PER_GAME_HOUR, path);
}

/** diel amount per game hour spread over an update of `periodTicks`: round(v x scale x period / 300). */
export function dielPerUpdate(perGameHour: number, scale: number, periodTicks: number): number {
  return Math.round((perGameHour * scale * periodTicks) / TICKS_PER_GAME_HOUR);
}

/** diel amount per game day spread over an update of `periodTicks`: round(v x scale x period / 7200). */
export function dielPerUpdatePerDay(
  perGameDay: number,
  scale: number,
  periodTicks: number,
): number {
  return Math.round((perGameDay * scale * periodTicks) / TICKS_PER_DAY);
}
