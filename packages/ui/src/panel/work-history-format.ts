/**
 * Geometry and text of the colony charts (nest-detail-view 3.3): "Work over the last 3 days"
 * (a stacked area of the hourly `TaskHistory` samples) and "Where the workers are". Pure, so the
 * numbers are unit tested; the SVG is drawn from the paths computed here.
 */
import { plural, t, type MessageKey } from '../i18n/index.ts';
import { signed } from './colony-format.ts';
import type { HistorySample, WhereView } from './colony-store.ts';

/** Samples drawn: 3 game days of one sample per hour. */
export const WINDOW_SAMPLES = 72;
/** Ticks per game day (ADR-001). */
export const TICKS_PER_DAY = 7200;
/** Series order from the bottom: the bar's (nurse, idle, forage, undertaker, guard, dig, store, scout). */
export const SERIES_ORDER: readonly number[] = [2, 0, 1, 3, 4, 5, 6, 7];
export const CHART_W = 300;
export const CHART_H = 96;

export interface Area {
  /** `TaskId`. */
  id: number;
  d: string;
}

export interface WorkChart {
  areas: Area[];
  /** x of each day boundary (a tick that is a multiple of 7,200) inside the window. */
  dayLines: number[];
  /** Largest stack, the top of the y axis. */
  max: number;
  /** Samples in the window. */
  count: number;
  /** Span of the window in game days. */
  days: number;
}

const f = (v: number): string => (Math.round(v * 10) / 10).toString();

/** The newest `WINDOW_SAMPLES` samples as stacked areas, or null when fewer than two exist. */
export function workChart(
  all: readonly HistorySample[],
  w = CHART_W,
  h = CHART_H,
): WorkChart | null {
  const s = all.slice(-WINDOW_SAMPLES);
  if (s.length < 2) return null;
  const t0 = (s[0] as HistorySample).tick;
  const t1 = (s[s.length - 1] as HistorySample).tick;
  const span = Math.max(1, t1 - t0);
  const xs = s.map((p) => ((p.tick - t0) / span) * w);
  const totals = s.map((p) => SERIES_ORDER.reduce((a, id) => a + (p.tasks[id] ?? 0), 0));
  const max = Math.max(1, ...totals);
  const y = (v: number): number => h - (v / max) * h;
  const below = new Array<number>(s.length).fill(0);
  const areas: Area[] = [];
  for (const id of SERIES_ORDER) {
    const top = s.map((p, i) => (below[i] as number) + (p.tasks[id] ?? 0));
    const up = s.map((_, i) => `${f(xs[i] as number)} ${f(y(top[i] as number))}`);
    const down = s.map((_, i) => `${f(xs[i] as number)} ${f(y(below[i] as number))}`).reverse();
    areas.push({ id, d: `M${up.join('L')}L${down.join('L')}Z` });
    top.forEach((v, i) => (below[i] = v));
  }
  const dayLines: number[] = [];
  for (let tick = Math.ceil(t0 / TICKS_PER_DAY) * TICKS_PER_DAY; tick < t1; tick += TICKS_PER_DAY) {
    if (tick > t0) dayLines.push(((tick - t0) / span) * w);
  }
  return {
    areas,
    dayLines,
    max,
    count: s.length,
    days: Math.max(1, Math.round(span / TICKS_PER_DAY)),
  };
}

/** Accessible summary: nurses, idle and foragers now and their change over the window. */
export function historySummary(all: readonly HistorySample[]): string {
  const s = all.slice(-WINDOW_SAMPLES);
  const first = s[0];
  const last = s[s.length - 1];
  if (first === undefined || last === undefined) return '';
  const days = Math.max(1, Math.round((last.tick - first.tick) / TICKS_PER_DAY));
  return [2, 0, 1]
    .map((id) =>
      t('colony.pop.historySummary', {
        task: t(`colony.task.${id}` as MessageKey),
        n: last.tasks[id] ?? 0,
        change: signed((last.tasks[id] ?? 0) - (first.tasks[id] ?? 0)),
        days,
      }),
    )
    .join('. ');
}

export interface HourRow {
  /** Hours before the newest sample. */
  hoursAgo: number;
  tasks: number[];
}

/** The last day of samples (up to 24, newest first) for the visually hidden data table. */
export function hourRows(all: readonly HistorySample[]): HourRow[] {
  const last = all[all.length - 1];
  if (last === undefined) return [];
  return all
    .slice(-24)
    .reverse()
    .map((p) => ({
      hoursAgo: Math.round((last.tick - p.tick) / (TICKS_PER_DAY / 24)),
      tasks: SERIES_ORDER.map((id) => p.tasks[id] ?? 0),
    }));
}

/** Axis caption: "3 days ago". */
export function daysAgoText(days: number): string {
  return plural('colony.pop.daysAgo', days);
}

export interface WhereSlice {
  key: string;
  /** Department tag for a room row, else null. */
  tag: number | null;
  n: number;
}

/** The rows of "Where the workers are": departments, then tunnels, digging and outside. */
export function whereSlices(w: WhereView): WhereSlice[] {
  return [
    ...w.departments.map((d) => ({ key: `tag-${d.tag}`, tag: d.tag, n: d.n })),
    { key: 'tunnels', tag: null, n: w.tunnels },
    { key: 'digging', tag: null, n: w.digging },
    { key: 'outside', tag: null, n: w.outside },
  ];
}
