import { afterEach, describe, expect, it } from 'vitest';
import { setLocale } from '../i18n/index.ts';
import type { HistorySample, WhereView } from './colony-store.ts';
import {
  CHART_H,
  CHART_W,
  WINDOW_SAMPLES,
  daysAgoText,
  historySummary,
  hourRows,
  whereSlices,
  workChart,
} from './work-history-format.ts';

const sample = (hour: number, tasks: number[]): HistorySample => ({
  tick: hour * 300,
  tasks,
  eggs: 0,
  larvae: 0,
  pupae: 0,
});
/** n hourly samples with 15 nurses, 13 idle and 13 foragers. */
const series = (n: number, start = 0): HistorySample[] =>
  Array.from({ length: n }, (_, i) => sample(start + i, [13, 13, 15, 0, 0, 0, 0, 0]));

afterEach(() => setLocale('en'));

describe('workChart', () => {
  it('needs two samples', () => {
    expect(workChart([])).toBeNull();
    expect(workChart(series(1))).toBeNull();
    expect(workChart(series(2))).not.toBeNull();
  });

  it('draws one area per task in bar order and keeps to the window', () => {
    const c = workChart(series(100));
    expect(c?.count).toBe(WINDOW_SAMPLES);
    expect(c?.areas.map((a) => a.id)).toEqual([2, 0, 1, 3, 4, 5, 6, 7]);
    expect(c?.days).toBe(Math.round((71 * 300) / 7200));
  });

  it('stacks the areas: the top one reaches the largest total at the top of the chart', () => {
    const c = workChart([sample(0, [2, 2, 6, 0, 0, 0, 0, 0]), sample(1, [2, 2, 6, 0, 0, 0, 0, 0])]);
    expect(c?.max).toBe(10);
    // nurse (6) is the bottom band: its upper edge is at 40 % of the height from the top
    const nurse = c?.areas[0]?.d ?? '';
    expect(nurse.startsWith(`M0 ${(CHART_H - (6 / 10) * CHART_H).toFixed(1)}`)).toBe(true);
    expect(nurse).toContain(`L${CHART_W} ${CHART_H}`); // lower edge on the baseline
    // the last band with workers (forage) ends at the top
    expect(c?.areas[2]?.d.startsWith('M0 0')).toBe(true);
  });

  it('puts day lines at multiples of 7,200 ticks inside the window', () => {
    const c = workChart(series(72, 10)); // ticks 3000 .. 24,300
    expect(c?.dayLines).toHaveLength(3); // 7,200, 14,400, 21,600
    const first = c?.dayLines[0] ?? 0;
    expect(first).toBeCloseTo(((7200 - 3000) / (24300 - 3000)) * CHART_W, 1);
  });

  it('copes with an empty colony (max floors at 1)', () => {
    const c = workChart([sample(0, [0, 0, 0, 0, 0, 0, 0, 0]), sample(1, [0, 0, 0, 0, 0, 0, 0, 0])]);
    expect(c?.max).toBe(1);
    expect(c?.areas[0]?.d).not.toContain('NaN');
  });
});

describe('text alternatives', () => {
  it('summarises nurses, idle and foragers now and their change', () => {
    const s = [sample(0, [10, 5, 8, 0, 0, 0, 0, 0]), sample(72, [13, 6, 15, 0, 0, 0, 0, 0])];
    expect(historySummary(s)).toBe(
      'Nurse 15 now, +7 in 3 days. Idle 13 now, +3 in 3 days. Forage 6 now, +1 in 3 days',
    );
    expect(historySummary([])).toBe('');
  });

  it('lists the last day newest first, in bar order, for the hidden table', () => {
    const rows = hourRows(series(30));
    expect(rows).toHaveLength(24);
    expect(rows[0]?.hoursAgo).toBe(0);
    expect(rows[23]?.hoursAgo).toBe(23);
    expect(rows[0]?.tasks).toHaveLength(8);
  });

  it('speaks Slovak', () => {
    setLocale('sk');
    expect(daysAgoText(3)).toBe('pred 3 dňami');
    expect(daysAgoText(1)).toBe('pred 1 dňom');
  });
});

describe('whereSlices', () => {
  it('lists departments, then tunnels, digging and outside', () => {
    const w: WhereView = {
      departments: [
        { tag: 1, n: 4 },
        { tag: 2, n: 6 },
      ],
      tunnels: 2,
      digging: 3,
      outside: 9,
    };
    expect(whereSlices(w).map((s) => [s.key, s.n])).toEqual([
      ['tag-1', 4],
      ['tag-2', 6],
      ['tunnels', 2],
      ['digging', 3],
      ['outside', 9],
    ]);
  });
});
