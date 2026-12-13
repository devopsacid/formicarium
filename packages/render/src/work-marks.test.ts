import { describe, expect, it } from 'vitest';
import {
  EntityFlag,
  Hdr,
  KindCode,
  TASK_NONE,
  TaskId,
  WorkerVisual,
  createSlotViews,
  packVisual,
  slotByteLength,
} from '@formicarium/protocol';
import {
  WORK_MARK_COLORS,
  WORK_MARK_PLATE,
  WORK_MARK_SHAPES,
  WORK_MARK_TASKS,
  WORK_MARKS_DENSITY_MAX,
  countWorkTasks,
  markShown,
  marksReduced,
} from './work-marks.ts';
import { contrastRatio } from './colony-palette.ts';

describe('work marks: table', () => {
  it('has nine tasks in TaskId order with nine distinct shapes and colours', () => {
    expect(WORK_MARK_TASKS).toBe(9);
    expect(WORK_MARK_SHAPES).toEqual([
      'ring',
      'triangle',
      'disc',
      'cross',
      'diamond',
      'square',
      'bar',
      'plus',
      'bowtie',
    ]);
    expect(new Set(WORK_MARK_SHAPES).size).toBe(9);
    expect(new Set(WORK_MARK_COLORS).size).toBe(9);
    expect(WORK_MARK_SHAPES[TaskId.FIGHT]).toBe('bowtie');
    expect(WORK_MARK_SHAPES[TaskId.STORE]).toBe('bar');
  });
  it('every colour reads at 3:1 or more on the badge plate (the plate is the same in both themes)', () => {
    for (const c of WORK_MARK_COLORS)
      expect(contrastRatio(c, WORK_MARK_PLATE)).toBeGreaterThan(3.4);
  });
});

describe('work marks: selection and reduction', () => {
  it('shows every mark when nothing is isolated and the view is not crowded', () => {
    for (let t = 0; t < 9; t++) expect(markShown(t, null, false)).toBe(true);
  });
  it('shows no mark for a non-worker', () => {
    expect(markShown(TASK_NONE, null, false)).toBe(false);
    expect(markShown(TASK_NONE, 2, false)).toBe(false);
  });
  it('isolating a task shows that task only, crowded or not', () => {
    expect(markShown(TaskId.NURSE, TaskId.NURSE, false)).toBe(true);
    expect(markShown(TaskId.IDLE, TaskId.NURSE, false)).toBe(false);
    expect(markShown(TaskId.NURSE, TaskId.NURSE, true)).toBe(true);
    expect(markShown(TaskId.IDLE, TaskId.NURSE, true)).toBe(false);
  });
  it('more than 400 ants on screen: only an isolated class shows badges', () => {
    expect(WORK_MARKS_DENSITY_MAX).toBe(400);
    expect(marksReduced(400)).toBe(false);
    expect(marksReduced(401)).toBe(true);
    expect(markShown(TaskId.FORAGE, null, true)).toBe(false);
  });
});

describe('work marks: counts', () => {
  it('counts workers of the layer per task, zero for tasks nobody does, FIGHT from the flag', () => {
    const cap = 12;
    const s = createSlotViews(new ArrayBuffer(slotByteLength(cap)), 0, cap);
    s.header[Hdr.HWM] = cap;
    const set = (i: number, kind: number, detail: number, layer: number, extra = 0): void => {
      s.flags[i] = EntityFlag.ALIVE | extra;
      s.layer[i] = layer;
      s.visual[i] = packVisual(kind, detail);
    };
    set(0, KindCode.WORKER, WorkerVisual.NURSE, 2);
    set(1, KindCode.WORKER, WorkerVisual.NURSE_WITH_PORTION, 2);
    set(2, KindCode.WORKER, WorkerVisual.DIG, 2);
    set(3, KindCode.WORKER, WorkerVisual.IDLE, 3); // another layer
    set(4, KindCode.QUEEN, 0, 2); // not a worker
    set(5, KindCode.LARVA, 0, 2);
    set(6, KindCode.WORKER, WorkerVisual.GUARD, 2, EntityFlag.FIGHTING);
    set(7, KindCode.WORKER, WorkerVisual.PROCESSING, 2);
    s.flags[8] = 0; // dead
    s.layer[8] = 2;
    s.visual[8] = packVisual(KindCode.WORKER, WorkerVisual.NURSE);
    const out = new Int32Array(9).fill(7);
    const total = countWorkTasks(s, 2, out);
    expect(Array.from(out)).toEqual([0, 0, 2, 0, 0, 1, 1, 0, 1]);
    expect(total).toBe(5);
  });
});
