import { describe, expect, it } from 'vitest';
import { ZoneKind } from '@formicarium/protocol';
import {
  GLYPH_ONLY_BELOW_PX,
  boxOfCorners,
  glyphOfTag,
  layoutChips,
  levelForRoom,
  roomStepOrder,
  stepRoom,
  type ChipLevel,
  type RoomScreenRect,
} from './room-chips.ts';

const NO_INSETS = { left: 0, right: 0, top: 0, bottom: 0 };
const WIDTH: Record<ChipLevel, number> = { full: 90, compact: 40, glyph: 20 };
const room = (
  id: number,
  x: number,
  y: number,
  w: number,
  h = 60,
  cells = w * h,
): RoomScreenRect => ({
  id,
  tag: ZoneKind.BROOD,
  flags: 0,
  cells,
  x,
  y,
  w,
  h,
});
const opts = (insets = NO_INSETS, canvas = { w: 800, h: 600 }) => ({
  canvas,
  insets,
  chipH: 22,
  measure: (_id: number, level: ChipLevel) => WIDTH[level],
});
const overlaps = (a: { x: number; y: number; w: number; h: number }, b: typeof a): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe('levelForRoom', () => {
  it('is full when the chip fits the room plus 8 px, compact when not, glyph under 24 px', () => {
    expect(levelForRoom(82, 90)).toBe('full');
    expect(levelForRoom(81, 90)).toBe('compact');
    expect(levelForRoom(GLYPH_ONLY_BELOW_PX - 1, 90)).toBe('glyph');
    expect(levelForRoom(GLYPH_ONLY_BELOW_PX, 90)).toBe('compact');
  });
});

describe('layoutChips', () => {
  it('puts a chip above the top-left corner of each room, at the level its width allows', () => {
    const out = layoutChips(
      [room(1, 100, 100, 200), room(2, 400, 100, 50), room(3, 600, 100, 20)],
      opts(),
    );
    const by = (id: number) => out.find((c) => c.id === id)!;
    expect(by(1)).toMatchObject({ level: 'full', x: 100, y: 76, inside: false });
    expect(by(2).level).toBe('compact');
    expect(by(3).level).toBe('glyph');
  });

  it('never overlaps two chips: the smaller room drops a level, then hides', () => {
    // two rooms side by side, 30 px apart: the full chip of the big one would cover the other
    const rooms = [
      room(1, 100, 100, 200, 60, 12000),
      room(2, 130, 100, 60, 60, 3600),
      room(3, 150, 100, 60, 60, 3000),
    ];
    const out = layoutChips(rooms, opts());
    for (let i = 0; i < out.length; i++)
      for (let j = i + 1; j < out.length; j++)
        expect(overlaps(out[i]!, out[j]!), `${out[i]!.id} vs ${out[j]!.id}`).toBe(false);
    expect(out.find((c) => c.id === 1)?.level).toBe('full');
    expect(out.length).toBeLessThan(3);
  });

  it('places the largest room first', () => {
    const out = layoutChips(
      [room(1, 100, 100, 50, 10, 500), room(2, 100, 100, 50, 10, 900)],
      opts(),
    );
    expect(out[0]!.id).toBe(2);
  });

  it('moves a chip inside its room when there is no space above, and skips what the insets cover', () => {
    const top = layoutChips([room(1, 100, 10, 200)], opts());
    expect(top[0]).toMatchObject({ inside: true, y: 12 });
    const under = layoutChips(
      [room(1, 100, 100, 200)],
      opts({ left: 0, right: 0, top: 120, bottom: 0 }),
    );
    expect(under).toEqual([]);
    const left = layoutChips(
      [room(1, 20, 100, 200)],
      opts({ left: 60, right: 0, top: 0, bottom: 0 }),
    );
    expect(left[0]!.x).toBeGreaterThanOrEqual(60);
  });

  it('gives no chip to a room that is off the canvas, and keeps a chip on the canvas', () => {
    expect(layoutChips([room(1, 900, 100, 200)], opts())).toEqual([]);
    const out = layoutChips([room(1, 700, 100, 200)], opts());
    expect(out[0]!.x + out[0]!.w).toBeLessThanOrEqual(800);
  });
});

describe('room stepping', () => {
  const rooms = [
    { id: 4, cells: 10 },
    { id: 2, cells: 30 },
    { id: 7, cells: 30 },
  ];
  it('orders largest first, ties by id, and wraps both ways', () => {
    const order = roomStepOrder(rooms);
    expect(order).toEqual([2, 7, 4]);
    expect(stepRoom(order, null, 1)).toBe(2);
    expect(stepRoom(order, null, -1)).toBe(4);
    expect(stepRoom(order, 4, 1)).toBe(2);
    expect(stepRoom(order, 2, -1)).toBe(4);
    expect(stepRoom([], 1, 1)).toBeNull();
    // chips that are not on screen are skipped, both ways, wrapping
    const shown = (id: number): boolean => id !== 7;
    expect(stepRoom(order, 2, 1, shown)).toBe(4);
    expect(stepRoom(order, 4, -1, shown)).toBe(2);
    expect(stepRoom(order, null, 1, (id) => id === 4)).toBe(4);
    expect(stepRoom(order, null, -1, (id) => id === 2)).toBe(2);
    expect(stepRoom(order, 2, 1, () => false)).toBeNull();
    expect(stepRoom(order, 2, 1, (id) => id === 2)).toBe(2); // only itself: stays
  });
});

describe('glyphs and boxes', () => {
  it('maps every department to a glyph and an untagged room to the dashed one', () => {
    expect(glyphOfTag(ZoneKind.GRANARY)).toBe('granary');
    expect(glyphOfTag(ZoneKind.QUEEN)).toBe('queen');
    expect(glyphOfTag(ZoneKind.GENERAL)).toBe('general');
    expect(glyphOfTag(99)).toBe('general');
  });
  it('takes the screen bounding box of projected corners', () => {
    expect(
      boxOfCorners([
        { x: 3, y: 9 },
        { x: 10, y: 4 },
        { x: 8, y: 12 },
      ]),
    ).toEqual({ x: 3, y: 4, w: 7, h: 8 });
    expect(boxOfCorners([])).toBeNull();
  });
});
