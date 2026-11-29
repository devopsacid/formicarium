import { describe, expect, it } from 'vitest';
import { BlueprintOp, blueprintBoundsError } from '@formicarium/protocol';
import {
  blueprintIntents,
  findEntranceCell,
  normalizeDrag,
  opOf,
  rectHeight,
  rectWidth,
  splitRect,
} from './blueprint-logic.ts';

const section = { w: 128, d: 96 };

describe('blueprint rectangle', () => {
  it('includes both corner cells, whichever way the drag goes', () => {
    expect(normalizeDrag({ x: 10, y: 5 }, { x: 14, y: 8 }, section)).toEqual({
      x0: 10,
      y0: 5,
      x1: 15,
      y1: 9,
    });
    expect(normalizeDrag({ x: 14, y: 8 }, { x: 10, y: 5 }, section)).toEqual({
      x0: 10,
      y0: 5,
      x1: 15,
      y1: 9,
    });
    expect(normalizeDrag({ x: 7, y: 7 }, { x: 7, y: 7 }, section)).toEqual({
      x0: 7,
      y0: 7,
      x1: 8,
      y1: 8,
    });
  });

  it('clamps to the section, headroom rows included', () => {
    expect(normalizeDrag({ x: -5, y: -40 }, { x: 3, y: 2 }, section)).toEqual({
      x0: 0,
      y0: -32,
      x1: 4,
      y1: 3,
    });
    expect(normalizeDrag({ x: 120, y: 90 }, { x: 300, y: 200 }, section)).toEqual({
      x0: 120,
      y0: 90,
      x1: 128,
      y1: 96,
    });
  });

  it('is empty when the whole drag lies outside', () => {
    expect(normalizeDrag({ x: 200, y: 5 }, { x: 210, y: 9 }, section)).toBeNull();
    expect(normalizeDrag({ x: 5, y: 100 }, { x: 9, y: 110 }, section)).toBeNull();
  });
});

describe('splitting into 64 x 64 pieces', () => {
  it('keeps a small rectangle whole', () => {
    expect(splitRect({ x0: 3, y0: 4, x1: 20, y1: 30 })).toEqual([{ x0: 3, y0: 4, x1: 20, y1: 30 }]);
  });

  it('cuts a large one row by row and covers it exactly', () => {
    const r = { x0: 10, y0: -20, x1: 150, y1: 90 }; // 140 x 110
    const pieces = splitRect(r);
    expect(pieces).toHaveLength(6); // 3 columns (64, 64, 12) x 2 rows (64, 46)
    expect(pieces[0]).toEqual({ x0: 10, y0: -20, x1: 74, y1: 44 });
    expect(pieces[2]).toEqual({ x0: 138, y0: -20, x1: 150, y1: 44 });
    expect(pieces[5]).toEqual({ x0: 138, y0: 44, x1: 150, y1: 90 });
    const area = pieces.reduce((n, p) => n + rectWidth(p) * rectHeight(p), 0);
    expect(area).toBe(rectWidth(r) * rectHeight(r));
    expect(pieces.every((p) => rectWidth(p) <= 64 && rectHeight(p) <= 64)).toBe(true);
  });

  it('never makes a piece the protocol would refuse (a 512-wide section)', () => {
    const pieces = splitRect({ x0: 0, y0: -32, x1: 512, y1: 168 });
    expect(pieces).toHaveLength(8 * 4);
    for (const p of pieces)
      expect(blueprintBoundsError({ nest: 0, op: 0, tag: 0, ...p })).toBeNull();
  });
});

describe('blueprint intents', () => {
  const rect = { x0: 70, y0: 40, x1: 80, y1: 48 };

  it('maps each mode to its protocol op', () => {
    expect(opOf('dig')).toBe(BlueprintOp.MARK_DIG);
    expect(opOf('cancel')).toBe(BlueprintOp.UNMARK);
    expect(opOf('room')).toBe(BlueprintOp.TAG_ROOM);
    expect(opOf('seal')).toBe(BlueprintOp.SEAL);
  });

  it('sends MARK_DIG with the chosen tag, one intent per piece', () => {
    const i = blueprintIntents({ mode: 'dig', rect, tag: 2 }, 1);
    expect(i).toEqual([{ kind: 'blueprint', nest: 1, op: 0, tag: 2, ...rect }]);
    const big = blueprintIntents(
      { mode: 'dig', rect: { x0: 0, y0: 0, x1: 100, y1: 10 }, tag: 0 },
      0,
    );
    expect(big).toHaveLength(2);
  });

  it('sends UNMARK with tag 0 whatever the tag selector says', () => {
    expect(blueprintIntents({ mode: 'cancel', rect, tag: 5 }, 0)[0]).toMatchObject({
      op: 1,
      tag: 0,
    });
  });

  it('sends TAG_ROOM and SEAL as one intent on the clicked cell', () => {
    const room = blueprintIntents(
      { mode: 'room', rect: { x0: 74, y0: 26, x1: 75, y1: 27 }, tag: 3 },
      0,
    );
    expect(room).toEqual([
      { kind: 'blueprint', nest: 0, op: 3, tag: 3, x0: 74, y0: 26, x1: 75, y1: 27 },
    ]);
    const seal = blueprintIntents(
      { mode: 'seal', rect: { x0: 60, y0: 0, x1: 61, y1: 1 }, tag: 3 },
      0,
    );
    expect(seal).toEqual([
      { kind: 'blueprint', nest: 0, op: 4, tag: 0, x0: 60, y0: 0, x1: 61, y1: 1 },
    ]);
  });

  it('sends nothing for a rectangle outside the protocol bounds', () => {
    expect(
      blueprintIntents({ mode: 'dig', rect: { x0: -3, y0: 0, x1: 5, y1: 5 }, tag: 0 }, 0),
    ).toEqual([]);
    expect(blueprintIntents({ mode: 'dig', rect, tag: 0 }, 16)).toEqual([]);
  });
});

describe('seal click', () => {
  const air =
    (set: number[]) =>
    (x: number, y: number): boolean =>
      y === 0 && set.includes(x);
  it('snaps to the nearest entrance cell of row 0', () => {
    expect(findEntranceCell({ x: 61, y: 3 }, air([60, 61]), section)).toEqual({ x: 61, y: 0 });
    expect(findEntranceCell({ x: 63, y: 0 }, air([60, 61]), section)).toEqual({ x: 61, y: 0 });
  });
  it('finds nothing farther than the reach or outside the section', () => {
    expect(findEntranceCell({ x: 70, y: 0 }, air([60, 61]), section)).toBeNull();
    expect(findEntranceCell({ x: -1, y: 0 }, air([0]), { w: 128, d: 96 }, 0)).toBeNull();
  });
});
