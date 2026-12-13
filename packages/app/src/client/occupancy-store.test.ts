import {
  OCCUPANCY_ROW_WORDS,
  OccWord,
  ZoneKind,
  encodeOccupancy,
  readOccupancy,
} from '@formicarium/protocol';
import { describe, expect, it } from 'vitest';
import {
  OBSERVED_AFTER_MS,
  OCC_NO_NEST,
  OccupancyStore,
  type RoomLite,
} from './occupancy-store.ts';

const ROOMS: RoomLite[] = [
  { id: 1, tag: ZoneKind.QUEEN, cells: 40 },
  { id: 2, tag: ZoneKind.BROOD, cells: 60 },
  { id: 3, tag: ZoneKind.GENERAL, cells: 30 },
];

/** A message with one row per entry of `rows` (row 0 first); `cells` defaults to the room's. */
function message(rows: Record<number, Record<number, number>>[] | Array<Record<number, number>>) {
  const words = new Int32Array(rows.length * OCCUPANCY_ROW_WORDS);
  rows.forEach((row, i) => {
    for (const [w, v] of Object.entries(row)) words[i * OCCUPANCY_ROW_WORDS + Number(w)] = v;
  });
  return readOccupancy(encodeOccupancy(0, 2, 0, words, rows.length));
}
const roomRow = (id: number, extra: Record<number, number> = {}): Record<number, number> => ({
  [OccWord.ROOM_ID]: id,
  [OccWord.CELLS]: ROOMS.find((r) => r.id === id)?.cells ?? 0,
  ...extra,
});

describe('OccupancyStore', () => {
  it('counts the workers of a room by task, not the queens and alates', () => {
    const s = new OccupancyStore();
    s.setRooms(ROOMS);
    s.apply(
      message([
        { [OccWord.TASK_FIRST]: 2 }, // tunnels: two idle
        roomRow(2, { [OccWord.TASK_FIRST + 2]: 5, [OccWord.TASK_FIRST]: 3 }),
        roomRow(1, { [OccWord.QUEENS]: 1, [OccWord.TASK_FIRST + 2]: 4 }),
      ]),
      0,
    );
    expect(s.workersIn(2)).toBe(8);
    expect(s.workersIn(1)).toBe(4); // the queen is not counted
    expect(s.workersIn(0)).toBe(2);
    expect(s.workersIn(3)).toBeNull(); // no row for it
    expect(s.workersIn(99)).toBeNull();
  });

  it('drops a row whose cells differ from the room table (a stale row)', () => {
    const s = new OccupancyStore();
    s.setRooms(ROOMS);
    s.apply(message([{}, roomRow(2, { [OccWord.TASK_FIRST]: 3 })]), 0);
    expect(s.workersIn(2)).toBe(3);
    s.setRooms([{ id: 2, tag: ZoneKind.BROOD, cells: 61 }]); // the room grew
    expect(s.workersIn(2)).toBeNull();
    expect(s.rowOf(2)).toBeNull();
    expect(s.workersIn(0)).toBe(0); // tunnels have no room to disagree with
  });

  it('forgets everything on clear and ignores a message for another nest', () => {
    const s = new OccupancyStore();
    s.setRooms(ROOMS);
    s.setNest(0);
    s.apply(message([{}, roomRow(2, { [OccWord.TASK_FIRST]: 3 })]), 0);
    expect(s.workersIn(2)).toBe(3);
    s.setNest(1);
    expect(s.workersIn(2)).toBeNull();
    s.apply(message([{}, roomRow(2, { [OccWord.TASK_FIRST]: 3 })]), 0); // nest row 0 again
    expect(s.workersIn(2)).toBeNull();
  });

  it('ignores every message while no nest is viewed', () => {
    const s = new OccupancyStore();
    s.setRooms(ROOMS);
    s.setNest(OCC_NO_NEST);
    s.apply(message([{}, roomRow(2, { [OccWord.TASK_FIRST]: 3 })]), 0);
    expect(s.workersIn(2)).toBeNull();
  });

  it('copies the rows (the message buffer may go)', () => {
    const s = new OccupancyStore();
    s.setRooms(ROOMS);
    const m = message([{}, roomRow(2, { [OccWord.TASK_FIRST]: 3 })]);
    s.apply(m, 0);
    m.row(1)[OccWord.TASK_FIRST] = 99;
    expect(s.workersIn(2)).toBe(3);
  });

  it('sums the workers of each tag, tunnels and digging apart', () => {
    const s = new OccupancyStore();
    s.setRooms(ROOMS);
    s.apply(
      message([
        { [OccWord.TASK_FIRST]: 2, [OccWord.TASK_FIRST + 5]: 3 },
        roomRow(1, { [OccWord.TASK_FIRST + 2]: 4 }),
        roomRow(2, { [OccWord.TASK_FIRST + 2]: 5, [OccWord.TASK_FIRST]: 1 }),
        roomRow(3, { [OccWord.TASK_FIRST]: 2 }),
      ]),
      0,
    );
    const w = s.where();
    expect(w.tunnels).toBe(2);
    expect(w.digging).toBe(3);
    expect(w.byTag.get(ZoneKind.QUEEN)).toBe(4);
    expect(w.byTag.get(ZoneKind.BROOD)).toBe(6);
    expect(w.byTag.get(ZoneKind.GENERAL)).toBe(2);
  });

  describe('observed use', () => {
    const run = (rows: Array<Record<number, number>>, at = 0) => {
      const s = new OccupancyStore();
      s.setRooms(ROOMS);
      s.apply(message(rows), at);
      return s;
    };
    const nursery = [
      {},
      roomRow(2, { [OccWord.EGGS]: 2 }),
      roomRow(3, { [OccWord.EGGS]: 4, [OccWord.LARVAE]: 3 }),
    ];

    it('names a brood room use only after it held for 0.75 s', () => {
      const s = run(nursery, 1000);
      expect(s.observedOf(3, 1000)).toEqual([]);
      expect(s.observedOf(3, 1000 + OBSERVED_AFTER_MS)).toEqual(['brood']);
      // a tagged brood room is not "observed"
      expect(s.observedOf(2, 5000)).toEqual([]);
    });

    it('needs 5 brood and 20 % of the nest brood', () => {
      const few = run([{}, roomRow(3, { [OccWord.EGGS]: 4 })], 0);
      expect(few.observedOf(3, 9999)).toEqual([]);
      const share = run(
        [{}, roomRow(3, { [OccWord.EGGS]: 5 }), roomRow(2, { [OccWord.EGGS]: 30 })],
        0,
      );
      expect(share.observedOf(3, 9999)).toEqual([]);
    });

    it('resets when the condition stops holding', () => {
      const s = run(nursery, 0);
      s.apply(message([{}, roomRow(3, {})]), 400);
      s.apply(message(nursery), 500);
      expect(s.observedOf(3, 500 + OBSERVED_AFTER_MS - 1)).toEqual([]);
      expect(s.observedOf(3, 500 + OBSERVED_AFTER_MS)).toEqual(['brood']);
    });

    it('names corpses (3 or more outside a midden) and the queen outside her chamber', () => {
      const s = run(
        [
          {},
          roomRow(1, {}),
          roomRow(3, { [OccWord.CORPSES]: 3, [OccWord.QUEENS]: 1 }),
          roomRow(2, { [OccWord.CORPSES]: 2 }),
        ],
        0,
      );
      expect(s.observedOf(3, 5000)).toEqual(['midden', 'queen']);
      expect(s.observedOf(2, 5000)).toEqual([]);
      expect(s.queenIsHome(1)).toBe(false);
      expect(s.queensInNest()).toBe(1);
    });
  });
});
