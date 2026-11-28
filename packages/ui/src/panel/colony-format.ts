/**
 * Pure helpers for the colony panel: turn the decoded aggregates (`ColonyPanel`, ADR-008 i.2) into
 * the numbers the panel shows. No DOM, no state: everything here is unit tested.
 */
import { formatNumber, t } from '../i18n/index.ts';
import {
  ColonyFlag,
  QueenState,
  TASK_COUNT_WORDS,
  type ColonyPanel,
  type DeathCause,
} from '@formicarium/protocol';

export interface Mass {
  /** Already rounded for display, ASCII digits. */
  value: string;
  unit: 'mg' | 'g';
}

/**
 * Micrograms as mg (or g from 1,000 mg) with 3 significant digits at most: 2400 µg → 2.40 mg,
 * 12,345 µg → 12.3 mg, 456,789 µg → 457 mg. Negative or zero shows as 0 mg.
 */
export function formatMass(ug: number): Mass {
  if (!(ug > 0)) return { value: '0', unit: 'mg' };
  const mg = ug / 1000;
  if (mg >= 1000) return { value: sig3(mg / 1000), unit: 'g' };
  return { value: sig3(mg), unit: 'mg' };
}

/** The number of a mass in the active locale: the value string carries its decimals ("2.40"). */
export function massValue(m: Mass): string {
  const dot = m.value.indexOf('.');
  return formatNumber(Number(m.value), dot < 0 ? 0 : m.value.length - dot - 1);
}

/** A mass as text in the active locale: "2.40 mg", "2,40 mg" in Slovak. */
export function massText(m: Mass): string {
  return t('colony.mass', { value: massValue(m), unit: m.unit });
}

function sig3(x: number): string {
  if (x < 10) return x.toFixed(2);
  if (x < 100) return x.toFixed(1);
  return x.toFixed(0);
}

/** A Q8 fraction (256 = 1) as a whole percent, 0..100. */
export function q8Percent(q8: number): number {
  return clampPercent(Math.round((q8 * 100) / 256));
}

/** `part` of `whole` as a whole percent, 0 when the whole is empty. */
export function shareOf(part: number, whole: number): number {
  if (!(whole > 0)) return 0;
  return clampPercent(Math.round((part * 100) / whole));
}

function clampPercent(n: number): number {
  return Math.min(100, Math.max(0, n));
}

/** Idle workers as a percent of the adult workers. */
export function idleShare(p: ColonyPanel): number {
  return shareOf(p.taskCount[0] ?? 0, p.workers);
}

/**
 * What the panel says about the queen. `QueenState` only knows none/alive/dead; the panel adds:
 * starving (alive with her reserve under a quarter), laying (alive with a laying rate) and
 * resting (alive, not laying). The orphan flag counts as absent.
 */
export type QueenStatus = 'laying' | 'resting' | 'starving' | 'dead' | 'absent';
/** Reserve fill (Q8) under which an alive queen is shown as starving. */
export const QUEEN_STARVING_RESERVE_Q8 = 64;

export function queenStatus(p: ColonyPanel): QueenStatus {
  if (p.queen.state === QueenState.DEAD) return 'dead';
  if (p.queen.state !== QueenState.ALIVE || (p.flags & ColonyFlag.QUEEN_ABSENT) !== 0)
    return 'absent';
  if (p.queen.reserveQ8 < QUEEN_STARVING_RESERVE_Q8) return 'starving';
  return p.queen.layRatePerGameDay > 0 ? 'laying' : 'resting';
}

export interface PyramidRow {
  /** 0 = the youngest tenth of the potential lifespan. */
  decile: number;
  count: number;
  /** Percent of the widest row. */
  width: number;
}

/** Age deciles oldest first (the top of a pyramid), widths relative to the largest decile. */
export function pyramidRows(p: ColonyPanel): PyramidRow[] {
  const counts = Array.from({ length: 10 }, (_, d) => p.ageDecile[d] ?? 0);
  const max = Math.max(0, ...counts);
  return counts.map((count, decile) => ({ decile, count, width: shareOf(count, max) })).reverse();
}

export interface TaskSlice {
  id: number;
  count: number;
  /** Percent of all workers counted by task. */
  share: number;
}

/** Workers per task id 0..7, non-zero tasks only, in id order. */
export function taskSlices(p: ColonyPanel): TaskSlice[] {
  const counts = Array.from({ length: TASK_COUNT_WORDS }, (_, i) => p.taskCount[i] ?? 0);
  const total = counts.reduce((a, b) => a + b, 0);
  return counts
    .map((count, id) => ({ id, count, share: shareOf(count, total) }))
    .filter((s) => s.count > 0);
}

export interface DeathSlice {
  cause: DeathCause;
  count: number;
  share: number;
}

/** Deaths of one day by cause (index = `DeathCause`), largest first, ties by cause id. */
export function deathSlices(perCause: readonly number[]): DeathSlice[] {
  const total = perCause.reduce((a, b) => a + Math.max(0, b), 0);
  const out: DeathSlice[] = [];
  perCause.forEach((count, cause) => {
    if (count > 0) out.push({ cause: cause as DeathCause, count, share: shareOf(count, total) });
  });
  return out.sort((a, b) => b.count - a.count || a.cause - b.cause);
}

export interface DayBalance {
  laid: number;
  born: number;
  adultDeaths: number;
  broodDeaths: number;
  /** New workers minus adult deaths: the change of the workforce over the day. */
  net: number;
}

/** The last completed game day (the PREV_DAY words). */
export function dayBalance(p: ColonyPanel): DayBalance {
  const d = p.prevDay;
  return {
    laid: d.eggsLaid,
    born: d.eclosed,
    adultDeaths: d.adultDeaths,
    broodDeaths: d.broodDeaths,
    net: d.eclosed - d.adultDeaths,
  };
}

export interface StoreRow {
  mass: Mass;
  /** Percent of the colony's target store, 0..100. */
  fill: number;
}

export function storeRow(storeUg: number, targetUg: number): StoreRow {
  return { mass: formatMass(storeUg), fill: shareOf(storeUg, targetUg) };
}

export type BroodStageId = 'eggs' | 'larvae' | 'pupae' | 'eclosed';
export interface BroodStage {
  id: BroodStageId;
  count: number;
}

/** Eggs, larvae and pupae now, then the workers that eclosed over the last completed day. */
export function broodStages(p: ColonyPanel): BroodStage[] {
  return [
    { id: 'eggs', count: p.eggs },
    { id: 'larvae', count: p.larvae },
    { id: 'pupae', count: p.pupae },
    { id: 'eclosed', count: p.prevDay.eclosed },
  ];
}

/** A signed whole number for display: +6, −3 (true minus sign), 0. */
export function signed(n: number): string {
  if (n > 0) return `+${formatNumber(n)}`;
  if (n < 0) return `−${formatNumber(-n)}`;
  return '0';
}
