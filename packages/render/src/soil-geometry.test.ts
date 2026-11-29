import { describe, expect, it } from 'vitest';
import {
  Material,
  MarkBit,
  RoomFlag,
  applySoil,
  createSoilMirror,
  fixtureSoilMessage,
  fixtureRooms0,
  packMarkCell,
  packSoilCell,
  PU_PER_CM,
  type Nest,
  ZoneKind,
} from '@formicarium/protocol';
import {
  CLIMATE_RANGE,
  blueprintStats,
  cellAtCm,
  climateColor,
  climateValue,
  climateWord,
  roomAirRuns,
  roomAt,
  roomFlagNames,
  soilNestFrame,
} from './soil-geometry.ts';

const mirror = (): ReturnType<typeof createSoilMirror> => {
  const m = fixtureSoilMessage('full');
  const mi = createSoilMirror(m.nest, m.layer, m.sectionW, m.sectionD);
  applySoil(mi, m);
  return mi;
};

describe('soil frame', () => {
  it('puts the ground line 32 cm below the top of the frame', () => {
    const nest = { portalX: 60 * PU_PER_CM, portalY: 0 } as Nest;
    const f = soilNestFrame(nest, 128, 96);
    expect(f).toMatchObject({
      offX: 0,
      offY: 32,
      worldW: 128,
      worldH: 128,
      surfaceY: 0,
      soil: true,
    });
    expect(f.portalX).toBe(60);
    expect(f.chamber).toEqual({ x0: 0, y0: 0, x1: 128, y1: 96 });
  });

  it('finds the section cell under a point and rejects the outside', () => {
    expect(cellAtCm(128, 96, 10.9, 5.1)).toEqual({ x: 10, y: 5 });
    expect(cellAtCm(128, 96, 3, -32)).toEqual({ x: 3, y: -32 });
    expect(cellAtCm(128, 96, -0.1, 5)).toBeNull();
    expect(cellAtCm(128, 96, 5, 96)).toBeNull();
    expect(cellAtCm(128, 96, 5, -33)).toBeNull();
  });
});

describe('blueprint statistics', () => {
  it('counts diggable, blocked, marked and air cells of a rectangle', () => {
    const m = mirror();
    // x 98..103, y 10..12: topsoil with the root column at x 100 (y < 19)
    const s = blueprintStats(m, { x0: 98, y0: 10, x1: 103, y1: 12 });
    expect(s.cells).toBe(10);
    expect(s.blocked).toBe(2); // root at x 100, two rows
    expect(s.toDig).toBe(8);
    expect(s.air).toBe(0);
  });

  it('does not count marked cells twice and reports what an unmark would clear', () => {
    const m = mirror();
    // the planned pupa chamber 90..100 x 40..48 is DIG_MARKed
    const s = blueprintStats(m, { x0: 88, y0: 40, x1: 102, y1: 42 });
    expect(s.alreadyMarked).toBe(20);
    expect(s.toDig).toBe(8);
    expect(s.marked).toBe(20);
  });

  it('counts the shaft as air', () => {
    const s = blueprintStats(mirror(), { x0: 60, y0: 2, x1: 62, y1: 6 });
    expect(s.air).toBe(8);
    expect(s.toDig).toBe(0);
  });

  it('treats a mirror cell never received as air', () => {
    const mi = createSoilMirror(0, 2, 64, 32);
    expect(blueprintStats(mi, { x0: 0, y0: 0, x1: 2, y1: 2 }).air).toBe(4);
    mi.soil[(0 + 32) * mi.wa] = packSoilCell(Material.CLAY, 8);
    mi.mark[(0 + 32) * mi.wa] = packMarkCell(0, MarkBit.DIG_MARK);
    expect(blueprintStats(mi, { x0: 0, y0: 0, x1: 1, y1: 1 }).alreadyMarked).toBe(1);
  });
});

describe('rooms', () => {
  it('finds the smallest room whose box holds the cell', () => {
    const rooms = fixtureRooms0(0);
    expect(roomAt(rooms, 60, 22)?.tag).toBe(ZoneKind.QUEEN);
    expect(roomAt(rooms, 75, 25)?.tag).toBe(ZoneKind.BROOD);
    expect(roomAt(rooms, 1, 1)).toBeNull();
  });

  it('returns the air runs of a room box, row by row', () => {
    const m = mirror();
    const store = fixtureRooms0(0)[2]!;
    const runs = roomAirRuns(m, store);
    expect(runs.length).toBe(store.y1 - store.y0);
    expect(runs.every((r) => r.w === store.x1 - store.x0)).toBe(true);
    // a box that holds solid cells gives shorter runs than its width
    const odd = { ...store, x0: store.x0 - 3 };
    expect(roomAirRuns(m, odd)[0]).toMatchObject({ w: store.x1 - store.x0 });
  });
});

describe('climate', () => {
  const room = fixtureRooms0(0)[1]!;
  it('reads the word of each mode and converts to display units', () => {
    expect(climateWord('temperature', room)).toBe(room.temperatureCQ8);
    expect(climateWord('humidity', room)).toBe(room.humidityQ8);
    expect(climateWord('co2', room)).toBe(room.co2Q8);
    expect(climateValue('temperature', 25 * 256)).toBe(25);
    expect(climateValue('humidity', 128)).toBe(50);
    expect(climateValue('co2', 64)).toBe(0.25);
  });

  it('maps values onto a lightness-monotone scale, clamped at the ends', () => {
    const lum = (c: number): number =>
      0.3 * ((c >> 16) & 255) + 0.59 * ((c >> 8) & 255) + 0.11 * (c & 255);
    for (const mode of ['humidity', 'co2'] as const) {
      const [lo, hi] = CLIMATE_RANGE[mode];
      const word = (v: number): number => (mode === 'humidity' ? (v / 100) * 256 : v * 256);
      const a = climateColor(mode, word(lo));
      const b = climateColor(mode, word((lo + hi) / 2));
      const c = climateColor(mode, word(hi));
      expect(lum(a)).toBeGreaterThan(lum(b));
      expect(lum(b)).toBeGreaterThan(lum(c));
      expect(climateColor(mode, word(hi + 500))).toBe(c);
    }
    expect(climateColor('temperature', 0)).not.toBe(climateColor('temperature', 40 * 256));
  });

  it('names room flags', () => {
    expect(roomFlagNames(RoomFlag.FLOODED | RoomFlag.PREFERRED_BROOD)).toEqual([
      'flooded',
      'preferredBrood',
    ]);
    expect(roomFlagNames(0)).toEqual([]);
  });
});
