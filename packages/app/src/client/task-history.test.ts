import { describe, expect, it } from 'vitest';
import {
  HISTORY_CAPACITY,
  TASK_HISTORY_TICKS_PER_SAMPLE,
  TaskHistory,
  type HistoryInput,
} from './task-history.ts';

const input = (n: number): HistoryInput => ({
  tasks: [n, n + 1, n + 2, 0, 0, 0, 0, 0],
  eggs: n,
  larvae: n + 1,
  pupae: n + 2,
});

describe('TaskHistory', () => {
  it('samples once per game hour (300 ticks) and ignores the rounds in between', () => {
    const h = new TaskHistory();
    expect(h.offer(0, input(1))).toBe(true);
    // a 1x status round is 10 ticks, a 10x one 25: none of these is an hour yet
    for (let t = 10; t < TASK_HISTORY_TICKS_PER_SAMPLE; t += 25)
      expect(h.offer(t, input(9))).toBe(false);
    expect(h.length).toBe(1);
    expect(h.offer(300, input(2))).toBe(true);
    expect(h.offer(310, input(9))).toBe(false);
    expect(h.offer(625, input(3))).toBe(true);
    expect(h.length).toBe(3);
    expect(h.at(2).tick).toBe(625);
    expect(h.at(0).tasks[0]).toBe(1);
  });

  it('does not miss an hour at 10x speed (rounds of 25 ticks)', () => {
    const h = new TaskHistory();
    for (let t = 0; t <= 3000; t += 25) h.offer(t, input(0));
    expect(h.length).toBe(11); // hours 0..10
  });

  it('keeps the newest 672 samples (a 28-day year) and wraps', () => {
    const h = new TaskHistory();
    for (let i = 0; i < HISTORY_CAPACITY + 10; i++) h.offer(i * 300, input(i));
    expect(h.length).toBe(HISTORY_CAPACITY);
    expect(h.at(0).tick).toBe(10 * 300);
    expect(h.at(0).eggs).toBe(10);
    expect(h.at(HISTORY_CAPACITY - 1).tick).toBe((HISTORY_CAPACITY + 9) * 300);
  });

  it('recent(n) gives the newest n samples, oldest first', () => {
    const h = new TaskHistory();
    for (let i = 0; i < 100; i++) h.offer(i * 300, input(i));
    const r = h.recent(72);
    expect(r).toHaveLength(72);
    expect(r[0]?.eggs).toBe(28);
    expect(r[71]?.eggs).toBe(99);
    expect(new TaskHistory().recent(72)).toEqual([]);
  });

  it('starts over when the tick goes backwards (a new run) and on clear', () => {
    const h = new TaskHistory();
    h.offer(0, input(1));
    h.offer(300, input(2));
    expect(h.offer(0, input(7))).toBe(true);
    expect(h.length).toBe(1);
    expect(h.at(0).eggs).toBe(7);
    h.clear();
    expect(h.length).toBe(0);
    expect(h.offer(5000, input(1))).toBe(true);
  });

  it('copies the input (a later change to the arrays does not rewrite the past)', () => {
    const h = new TaskHistory();
    const i = input(4);
    h.offer(0, i);
    (i.tasks as number[])[0] = 99;
    expect(h.at(0).tasks[0]).toBe(4);
  });
});
