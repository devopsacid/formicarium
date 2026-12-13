import { describe, expect, it } from 'vitest';
import { en } from '../i18n/en.ts';
import { sk } from '../i18n/sk.ts';
import { initialHudState, shortcutFor } from '../hud-store.ts';
import { WORK_KEY, legendRows, nextIsolate, workHintKey } from './work-legend-logic.ts';

describe('legendRows', () => {
  it('lists the eight everyday tasks with their counts, including zeros, in task order', () => {
    const rows = legendRows([13, 13, 15, 2, 3, 2, 0, 0, 0], false);
    expect(rows.map((r) => r.task)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(rows.map((r) => r.count)).toEqual([13, 13, 15, 2, 3, 2, 0, 0]);
    expect(rows.filter((r) => r.empty).map((r) => r.task)).toEqual([6, 7]);
  });
  it('lists Store and Scout at zero (an honest key), muted', () => {
    const rows = legendRows(new Array(9).fill(0), false);
    expect(rows).toHaveLength(8);
    expect(rows.every((r) => r.empty && r.count === 0)).toBe(true);
  });
  it('adds Fight in a war or while someone fights', () => {
    expect(legendRows(new Array(9).fill(0), true).map((r) => r.task)).toContain(8);
    const c = new Array(9).fill(0);
    c[8] = 2;
    expect(legendRows(c, false).map((r) => r.task)).toContain(8);
  });
  it('treats missing counts as zero', () => {
    expect(legendRows([], false)[2]).toEqual({ task: 2, count: 0, empty: true });
  });
});

describe('nextIsolate', () => {
  it('isolates a task, and the same row again clears it; another row switches', () => {
    expect(nextIsolate(null, 2)).toBe(2);
    expect(nextIsolate(2, 2)).toBeNull();
    expect(nextIsolate(2, 5)).toBe(5);
  });
});

describe('work marks state and key', () => {
  it('starts off, with nine zero counts and no isolate', () => {
    expect(initialHudState.workMarks).toBe(false);
    expect(initialHudState.workIsolate).toBeNull();
    expect(initialHudState.workCounts).toEqual(new Array(9).fill(0));
    expect(initialHudState.workReduced).toBe(false);
  });
  it('the toggle key is a shortcut (not a camera key)', () => {
    expect(WORK_KEY).toBe('M');
    expect(shortcutFor('m')).toEqual({ kind: 'work' });
    expect(shortcutFor('M')).toEqual({ kind: 'work' });
    expect(shortcutFor('w')).toBeNull(); // W stays the camera's pan up
  });
  it('shows the isolate hint, or the zoom hint when the view is crowded', () => {
    expect(workHintKey(false)).toBe('work.isolateHint');
    expect(workHintKey(true)).toBe('work.zoomHint');
  });
  it('has en and sk names for all nine tasks', () => {
    for (let i = 0; i < 9; i++) {
      expect(en[`work.task.${i}` as keyof typeof en]).toBeTruthy();
      expect(sk[`work.task.${i}` as keyof typeof sk]).toBeTruthy();
    }
  });
});
