import { describe, expect, it } from 'vitest';
import {
  EntityFlag,
  KindCode,
  OCCUPANCY_MAX_BYTES,
  OCCUPANCY_ROW_WORDS,
  OccWord,
  TASK_NONE,
  TaskId,
  WorkerVisual,
  encodeOccupancy,
  occupancyMessageBytes,
  packVisual,
  readOccupancy,
  taskOfVisual,
} from './index.ts';

function rows(n: number): Int32Array {
  const a = new Int32Array(n * OCCUPANCY_ROW_WORDS);
  for (let i = 0; i < a.length; i++) a[i] = i + 1;
  return a;
}

describe('taskOfVisual', () => {
  it('maps every worker detail to the ADR-014 task', () => {
    const want: Record<number, number> = {
      [WorkerVisual.IDLE]: TaskId.IDLE,
      [WorkerVisual.FORAGE_OUTBOUND]: TaskId.FORAGE,
      [WorkerVisual.CARRYING_SUGAR]: TaskId.FORAGE,
      [WorkerVisual.CARRYING_PREY]: TaskId.FORAGE,
      [WorkerVisual.RETURNING_EMPTY]: TaskId.FORAGE,
      [WorkerVisual.NURSE]: TaskId.NURSE,
      [WorkerVisual.NURSE_WITH_PORTION]: TaskId.NURSE,
      [WorkerVisual.UNDERTAKER]: TaskId.UNDERTAKE,
      [WorkerVisual.UNDERTAKER_WITH_CORPSE]: TaskId.UNDERTAKE,
      [WorkerVisual.GUARD]: TaskId.GUARD,
      [WorkerVisual.DIG]: TaskId.DIG,
      [WorkerVisual.TROPHALLAXIS]: TaskId.IDLE,
      [WorkerVisual.CALLOW]: TaskId.IDLE,
      [WorkerVisual.CARRYING_SEED]: TaskId.FORAGE,
      [WorkerVisual.PROCESSING]: TaskId.STORE,
      [WorkerVisual.RELOCATING]: TaskId.IDLE,
    };
    for (let d = 0; d < 16; d++)
      expect(taskOfVisual(packVisual(KindCode.WORKER, d), EntityFlag.ALIVE)).toBe(want[d]);
  });

  it('FIGHTING makes a worker FIGHT; non-workers are TASK_NONE', () => {
    expect(
      taskOfVisual(packVisual(KindCode.WORKER, 1), EntityFlag.ALIVE | EntityFlag.FIGHTING),
    ).toBe(TaskId.FIGHT);
    for (const k of [
      KindCode.QUEEN,
      KindCode.EGG,
      KindCode.LARVA,
      KindCode.PUPA,
      KindCode.CORPSE,
      KindCode.MALE,
      KindCode.GYNE,
    ])
      for (let d = 0; d < 16; d++)
        expect(taskOfVisual(packVisual(k, d), EntityFlag.ALIVE | EntityFlag.FIGHTING)).toBe(
          TASK_NONE,
        );
  });
});

describe('occupancy codec', () => {
  it('round trips and reports sizes', () => {
    const r = rows(3);
    const buf = encodeOccupancy(2, 1, 0, r, 3);
    expect(buf.byteLength).toBe(32 + 96 * 3);
    expect(buf.byteLength).toBe(occupancyMessageBytes(3));
    const o = readOccupancy(buf);
    expect([o.nestRow, o.layer, o.colony, o.rowCount]).toEqual([2, 1, 0, 3]);
    expect([...o.row(2)]).toEqual([...r.subarray(48, 72)]);
    expect(o.row(1)[OccWord.TAG_MASK]).toBe(r[24 + OccWord.TAG_MASK]);
    expect(OCCUPANCY_MAX_BYTES).toBe(6272);
    expect(encodeOccupancy(0, 0, 0, rows(65), 65).byteLength).toBe(6272);
  });

  it('the encoder refuses bad counts', () => {
    expect(() => encodeOccupancy(0, 0, 0, rows(66), 66)).toThrow();
    expect(() => encodeOccupancy(0, 0, 0, rows(1), 0)).toThrow();
    expect(() => encodeOccupancy(0, 0, 0, rows(1), 2)).toThrow();
  });

  it('the reader rejects malformed buffers', () => {
    const good = (): ArrayBuffer => encodeOccupancy(1, 0, 0, rows(2), 2);
    const word = (i: number, v: number): ArrayBuffer => {
      const b = good();
      new Int32Array(b)[i] = v;
      return b;
    };
    expect(() => readOccupancy(new ArrayBuffer(8))).toThrow(/size/);
    expect(() => readOccupancy(new ArrayBuffer(35))).toThrow(/size/);
    expect(() => readOccupancy(word(0, 2))).toThrow(/format/);
    expect(() => readOccupancy(word(4, 12))).toThrow(/row words/);
    expect(() => readOccupancy(word(3, 0))).toThrow(/row count/);
    expect(() => readOccupancy(word(3, 66))).toThrow(/row count/);
    expect(() => readOccupancy(word(3, 3))).toThrow(/length/);
    expect(() => readOccupancy(word(6, 1))).toThrow(/reserved/);
    expect(() => readOccupancy(word(1, -1))).toThrow(/header/);
    expect(() => readOccupancy(good().slice(0, good().byteLength - 4))).toThrow(/length/);
    expect(() => readOccupancy(good()).row(2)).toThrow();
  });
});
