/** Log kind 7 `blueprint` (ADR-006 section 7.5): record codec and the generic bounds of the reader. */
import { describe, expect, it } from 'vitest';
import { LogKind, BlueprintOp } from '@formicarium/protocol';
import type { Intent } from '@formicarium/protocol';
import { InputLogError, InputLogWriter, readInputLog } from './input-log.ts';
import { GENERIC_BOUNDS, validateIntent } from './validate-intent.ts';

const header = { seed: 1, dataHash: 2, capacity: 64, antCount: 0, scenario: 'm2-rain-collapse' };

const bp = (over: Partial<Extract<Intent, { kind: 'blueprint' }>> = {}): Intent => ({
  kind: 'blueprint',
  nest: 0,
  op: BlueprintOp.MARK_DIG,
  tag: 2,
  x0: 10,
  y0: 4,
  x1: 22,
  y1: 12,
  tick: 5,
  seq: 1,
  ...over,
});

describe('blueprint log records', () => {
  it('round-trips every op through the writer and the reader', () => {
    const w = new InputLogWriter(header);
    const ops = [
      BlueprintOp.MARK_DIG,
      BlueprintOp.UNMARK,
      BlueprintOp.TAG,
      BlueprintOp.TAG_ROOM,
      BlueprintOp.SEAL,
    ];
    ops.forEach((op, k) => w.appendIntent(bp({ op, seq: k + 1, y0: -3 })));
    const bytes = w.finishWithEnd(5, 1, 2);
    const log = readInputLog(bytes);
    const got = log.records.filter((r) => r.kind === 'blueprint');
    expect(got.length).toBe(5);
    expect(got.map((r) => (r as { op: number }).op)).toEqual(ops);
    expect(got[0]).toMatchObject({ nest: 0, tag: 2, x0: 10, y0: -3, x1: 22, y1: 12, seq: 1 });
  });

  it('uses record kind 7 with a 12 byte payload', () => {
    const w = new InputLogWriter(header);
    const before = w.byteLength;
    w.appendIntent(bp());
    const bytes = w.finish();
    expect(bytes[before + 8]).toBe(LogKind.Blueprint);
    expect(bytes[before + 10]).toBe(12);
    expect(w.byteLength - before).toBe(12 + 12);
  });

  it('refuses a record outside the generic bounds', () => {
    expect(validateIntent(bp({ x1: 200 }), GENERIC_BOUNDS)).not.toBeNull(); // wider than 64
    expect(validateIntent(bp({ nest: 16 }), GENERIC_BOUNDS)).not.toBeNull();
    expect(validateIntent(bp({ y0: -40 }), GENERIC_BOUNDS)).not.toBeNull();
    expect(validateIntent(bp({ tag: 16 }), GENERIC_BOUNDS)).not.toBeNull();
    expect(validateIntent(bp(), GENERIC_BOUNDS)).toBeNull();
  });

  it('a hand-damaged record is rejected by the reader', () => {
    const w = new InputLogWriter(header);
    const at = w.byteLength;
    w.appendIntent(bp());
    const bytes = w.finishWithEnd(5, 1, 2);
    bytes[at + 12 + 1] = 9; // op out of range
    expect(() => readInputLog(bytes)).toThrow(InputLogError);
  });
});
