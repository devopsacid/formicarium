import { describe, expect, it } from 'vitest';
import { EntityFlag, KindCode, TaskId, WorkerVisual, packVisual } from '@formicarium/protocol';
import type { AntColumns } from '@formicarium/render/interpolate';
import { SLICE_ANT_STRIDE, packSliceAnts } from './ant-pack.ts';
import { MARK_STRIDE, NO_TASK, antTask, packSliceMarks, packSurfaceMarks } from './mark-pack.ts';
import { slicePoint, type SliceFrame } from './picking.ts';
import { minHeapGrowth } from './test-heap.ts';

const cols = (n: number): AntColumns => ({
  x: new Float32Array(n),
  y: new Float32Array(n),
  rot: new Float32Array(n),
  carrying: new Uint8Array(n),
  visual: new Uint8Array(n),
  flags: new Uint8Array(n),
  colony: new Uint8Array(n),
});

const frame: SliceFrame = {
  ax: 10,
  ay: 20,
  dirX: 0,
  dirY: 1,
  groundZ: 3,
  sectionW: 40,
  sectionD: 30,
};

/** nurse, idle, queen, fighting guard */
function fixture(): AntColumns {
  const c = cols(4);
  c.x.set([1, 2, 3, 4]);
  c.y.set([5, 6, 7, 8]);
  c.visual.set([
    packVisual(KindCode.WORKER, WorkerVisual.NURSE),
    packVisual(KindCode.WORKER, WorkerVisual.IDLE),
    packVisual(KindCode.QUEEN, 0),
    packVisual(KindCode.WORKER, WorkerVisual.GUARD),
  ]);
  c.flags.set([
    EntityFlag.ALIVE,
    EntityFlag.ALIVE,
    EntityFlag.ALIVE,
    EntityFlag.ALIVE | EntityFlag.FIGHTING,
  ]);
  return c;
}

describe('antTask', () => {
  it('is the task id of a worker, FIGHT from the flag, NO_TASK for the rest', () => {
    const c = fixture();
    expect([0, 1, 2, 3].map((i) => antTask(c.visual[i]!, c.flags[i]!))).toEqual([
      TaskId.NURSE,
      TaskId.IDLE,
      NO_TASK,
      TaskId.FIGHT,
    ]);
    expect(NO_TASK).toBe(-1);
  });
});

describe('slice ants carry their task', () => {
  it('writes the task into the first spare float of the slice instance', () => {
    const c = fixture();
    const out = new Float32Array(4 * SLICE_ANT_STRIDE);
    expect(packSliceAnts(4, c, frame, out)).toBe(4);
    expect([0, 1, 2, 3].map((i) => out[i * SLICE_ANT_STRIDE + 5])).toEqual([2, 0, -1, 8]);
  });
});

describe('packSliceMarks', () => {
  it('packs one mark per worker at the slice point with its task', () => {
    const c = fixture();
    const out = new Float32Array(4 * MARK_STRIDE);
    const k = packSliceMarks(4, c, frame, null, false, out);
    expect(k).toBe(3); // the queen has none
    const p = slicePoint(frame, 1, 5);
    expect([out[0], out[1], out[2], out[3]]).toEqual([p.x, p.y, p.z, TaskId.NURSE]);
    expect(out[2 * MARK_STRIDE + 3]).toBe(TaskId.FIGHT);
  });
  it('isolate keeps one task', () => {
    const out = new Float32Array(4 * MARK_STRIDE);
    expect(packSliceMarks(4, fixture(), frame, TaskId.IDLE, false, out)).toBe(1);
    expect(out[3]).toBe(TaskId.IDLE);
  });
  it('the crowd rule drops all marks, but not an isolated task', () => {
    const out = new Float32Array(4 * MARK_STRIDE);
    expect(packSliceMarks(4, fixture(), frame, null, true, out)).toBe(0);
    expect(packSliceMarks(4, fixture(), frame, TaskId.NURSE, true, out)).toBe(1);
  });
  it('never writes past the buffer', () => {
    const out = new Float32Array(2 * MARK_STRIDE);
    expect(packSliceMarks(4, fixture(), frame, null, false, out)).toBe(2);
  });
});

describe('packSurfaceMarks', () => {
  it('writes x, y (cm) and the task', () => {
    const out = new Float32Array(4 * MARK_STRIDE);
    expect(packSurfaceMarks(4, fixture(), null, false, out)).toBe(3);
    expect([out[0], out[1], out[2], out[3]]).toEqual([1, 5, 0, TaskId.NURSE]);
  });
});

describe('marks allocate nothing per frame (heap counter)', () => {
  it('pack slice and surface marks for 4,000 ants', () => {
    const n = 4000;
    const c = cols(n);
    for (let i = 0; i < n; i++) {
      c.x[i] = i % 97;
      c.y[i] = i % 31;
      c.visual[i] = packVisual(KindCode.WORKER, i % 16);
      c.flags[i] = EntityFlag.ALIVE | (i % 11 === 0 ? EntityFlag.FIGHTING : 0);
    }
    const out = new Float32Array(n * MARK_STRIDE);
    const slice = new Float32Array(n * SLICE_ANT_STRIDE);
    const grown = minHeapGrowth(() => {
      packSliceMarks(n, c, frame, null, false, out);
      packSurfaceMarks(n, c, 2, false, out);
      packSliceAnts(n, c, frame, slice);
    }, 100);
    expect(grown).toBeLessThan(100_000);
  });
});
