import {
  FIXTURE_CAPACITY,
  FIXTURE_TICK_A,
  buildSnapshotV2Slot,
  buildSnapshotV2World,
  createSlotViewsV2,
  decodeWorldObjects,
  OCCUPANCY_ROW_WORDS,
  OccWord,
  ZoneKind,
  encodeOccupancy,
  encodeSoil,
  fixtureSoilMessage,
  readOccupancy,
  readSoil,
} from '@formicarium/protocol';
import { describe, expect, it } from 'vitest';
import { buildColonyPanelData } from './client/colony-panel.ts';
import { NestDetail } from './nest-detail.ts';

/** A whole colony panel (the v2 fixture's aggregates, decoded). */
const fixtureColonyPanel = () =>
  buildColonyPanelData(
    createSlotViewsV2(buildSnapshotV2Slot(0), 0, FIXTURE_CAPACITY).aggregates,
    FIXTURE_TICK_A,
    decodeWorldObjects(buildSnapshotV2World()),
  ).panel;

const soil = () => readSoil(encodeSoil(fixtureSoilMessage('full')));
const roomsOf = () => fixtureSoilMessage('full').rooms;

/** An occupancy message for the fixture rooms: 2 idle in the tunnels, room i holds i+1 nurses. */
function occupancy(extra?: (row: Int32Array, tag: number, i: number) => void) {
  const rooms = roomsOf();
  const rows = new Int32Array((rooms.length + 1) * OCCUPANCY_ROW_WORDS);
  rows[OccWord.TASK_FIRST] = 2;
  rooms.forEach((room, i) => {
    const at = (i + 1) * OCCUPANCY_ROW_WORDS;
    const row = rows.subarray(at, at + OCCUPANCY_ROW_WORDS);
    row[OccWord.ROOM_ID] = room.id;
    row[OccWord.CELLS] = room.cells;
    row[OccWord.TASK_FIRST + 2] = i + 1;
    extra?.(row, room.tag, i);
  });
  return readOccupancy(encodeOccupancy(0, 2, 0, rows, rooms.length + 1));
}

describe('NestDetail', () => {
  it('counts the ants of each room once occupancy arrives, and not before', () => {
    const d = new NestDetail();
    d.setNest(0);
    d.setSoil(soil());
    const rooms = roomsOf();
    expect(d.occupancy.workersIn(rooms[0]?.id ?? -1)).toBeNull();
    d.applyOccupancy(occupancy(), 0, 100);
    rooms.forEach((room, i) => expect(d.occupancy.workersIn(room.id)).toBe(i + 1));
    expect(d.occupancy.workersIn(0)).toBe(2);
  });

  it('builds the room card input from a fixture occupancy buffer', () => {
    const d = new NestDetail();
    d.setNest(0);
    d.setSoil(soil());
    const brood = roomsOf().find((r) => r.tag === ZoneKind.BROOD);
    expect(brood).toBeDefined();
    d.applyOccupancy(
      occupancy((row, tag) => {
        if (tag === ZoneKind.BROOD) {
          row[OccWord.EGGS] = 4;
          row[OccWord.LARVAE] = 3;
        }
      }),
      0,
      100,
    );
    const input = d.roomCardInput(brood?.id ?? -1, fixtureColonyPanel(), 0);
    expect(input?.room.tag).toBe(ZoneKind.BROOD);
    expect(input?.row?.[OccWord.EGGS]).toBe(4);
    expect(input?.row?.[OccWord.LARVAE]).toBe(3);
    expect(input?.hungryInNest).toBe(fixtureColonyPanel().larvaeHungry);
    expect(d.roomCardInput(9999, null, 0)).toBeNull();
    const c = d.roomCentre(brood?.id ?? -1);
    expect(c).toEqual({
      x: ((brood?.x0 ?? 0) + (brood?.x1 ?? 0)) / 2,
      y: ((brood?.y0 ?? 0) + (brood?.y1 ?? 0)) / 2,
    });
  });

  it('sums the workers by department for the colony panel', () => {
    const d = new NestDetail();
    d.setNest(0);
    d.setSoil(soil());
    expect(d.whereView(5)).toBeNull();
    d.applyOccupancy(occupancy(), 0, 100);
    const w = d.whereView(5);
    expect(w?.outside).toBe(5);
    expect(w?.tunnels).toBe(2);
    const total =
      (w?.departments.reduce((a, x) => a + x.n, 0) ?? 0) + (w?.tunnels ?? 0) + (w?.digging ?? 0);
    expect(total).toBe(2 + roomsOf().reduce((a, _, i) => a + i + 1, 0));
    const tags = w?.departments.map((x) => x.tag) ?? [];
    expect(tags).toEqual([...tags].sort((a, b) => a - b));
  });

  it('forgets the nest when the view returns to the surface', () => {
    const d = new NestDetail();
    d.setNest(0);
    d.setSoil(soil());
    d.applyOccupancy(occupancy(), 0, 100);
    d.setNest(-1);
    expect(d.whereView(0)).toBeNull();
    expect(d.room(roomsOf()[0]?.id ?? -1)).toBeNull();
  });

  it('keeps the history across a nest view and samples once per game hour', () => {
    const d = new NestDetail();
    const panel = fixtureColonyPanel();
    expect(d.offerPanel(0, panel)).toBe(true);
    expect(d.offerPanel(100, panel)).toBe(false);
    expect(d.offerPanel(300, panel)).toBe(true);
    expect(d.chartHistory()).toHaveLength(2);
    expect(d.chartHistory()[1]?.tasks).toEqual(Array.from(panel.taskCount).slice(0, 8));
  });
});
