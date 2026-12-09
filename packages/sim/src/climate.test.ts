import { describe, expect, it } from 'vitest';
import { DEPTH_CURVE_Q16 } from './generated/tables.ts';
import { ZoneKind } from '@formicarium/protocol';
import { Field } from './flowfield.ts';
import { Material, Mark, markByte, soilByte } from './soil.ts';
import { RoomFlag } from './climate.ts';
import { gridOf, harness, NEST_TUNING } from './nav-test-util.ts';

const C = NEST_TUNING.climate;
const T0 = 25 * 256;

/** A column of two rooms: a shallow one near rows 4..7 and a deep one near rows 30..33. */
function twoRooms(tagA = '2', tagB = '2'): string[] {
  const lines: string[] = [];
  for (let y = 0; y < 40; y++) {
    if (y < 4) lines.push('#.########');
    else if (y < 8) lines.push(`#${tagA.repeat(8)}#`);
    else if (y < 30) lines.push('#.########');
    else if (y < 34) lines.push(`#${tagB.repeat(8)}#`);
    else lines.push('##########');
  }
  return lines;
}

describe('depth curve table (ADR-006 section 10.2, design 5.1)', () => {
  it('is 65536 * (1 - exp(-z / 12)) by whole cm, 0..200', () => {
    expect(DEPTH_CURVE_Q16).toHaveLength(201);
    expect(DEPTH_CURVE_Q16[0]).toBe(0);
    const anchors: [number, number][] = [
      [1, 5240],
      [2, 10061],
      [3, 14497],
      [5, 22332],
      [8, 31889],
      [10, 37054],
      [12, 41427],
      [15, 46760],
      [20, 53158],
      [25, 57376],
      [30, 60156],
      [40, 63198],
      [50, 64520],
      [60, 65094],
      [80, 65453],
    ];
    for (const [z, v] of anchors) expect(DEPTH_CURVE_Q16[z], `z ${z}`).toBe(v);
    expect(DEPTH_CURVE_Q16[200]).toBeGreaterThanOrEqual(65_535);
    for (let z = 1; z <= 200; z++)
      expect(DEPTH_CURVE_Q16[z]).toBeGreaterThanOrEqual(DEPTH_CURVE_Q16[z - 1] as number);
  });

  it('is built for the data damping depth', () => {
    expect(C.dailyDampingDepthCm).toBe(12);
  });
});

describe('climate per room (ADR-006 section 10.2)', () => {
  it('temperature falls with depth along the damped curve', () => {
    const h = harness(gridOf(twoRooms()), [1]);
    const k = h.nav.climate;
    const a = h.nav.rooms.roomAt(0, 3, 5);
    const b = h.nav.rooms.roomAt(0, 3, 31);
    expect([a, b]).toEqual([1, 2]);
    const dA = k.depthCm(0, a);
    const dB = k.depthCm(0, b);
    expect([dA, dB]).toEqual([6, 32]);
    const want = (d: number): number =>
      T0 - Math.floor((C.deepCoolingCQ8 * (DEPTH_CURVE_Q16[d] as number)) / 65_536);
    expect(k.temperatureCQ8(0, a)).toBe(want(6));
    expect(k.temperatureCQ8(0, b)).toBe(want(32));
    expect(k.temperatureCQ8(0, a)).toBeGreaterThan(k.temperatureCQ8(0, b));
  });

  it('a mound above the room warms it, scaled by the cells above up to the reference', () => {
    const g = gridOf(twoRooms());
    const h = harness(g, [1]);
    const a = h.nav.rooms.roomAt(0, 3, 5);
    const cold = h.nav.climate.temperatureCQ8(0, a);
    const cx = h.nav.rooms.centroidX(0, a);
    for (let k = 1; k <= 4; k++) g.setSoil(0, cx, -k, soilByte(Material.LOOSE, 8));
    g.commitTopology();
    expect(h.nav.climate.temperatureCQ8(0, a)).toBe(
      cold + Math.floor((C.moundBonusCQ8 * 4) / C.moundRefCells),
    );
    for (let k = 5; k <= 20; k++) g.setSoil(0, cx, -(k > 32 ? 32 : k), soilByte(Material.LOOSE, 8));
    g.commitTopology();
    expect(h.nav.climate.temperatureCQ8(0, a)).toBe(cold + C.moundBonusCQ8); // capped at 1x
  });

  it('a stone just above the ceiling that reaches the surface warms the room', () => {
    const g = gridOf(twoRooms());
    const h = harness(g, [1]);
    const a = h.nav.rooms.roomAt(0, 3, 5);
    const base = h.nav.climate.temperatureCQ8(0, a);
    for (let y = 0; y <= 3; y++)
      for (let x = 3; x <= 5; x++) g.setSoil(0, x, y, soilByte(Material.STONE, 8));
    g.commitTopology();
    expect(h.nav.climate.temperatureCQ8(0, a)).toBe(base + C.stoneBonusCQ8);
    // a stone that does not reach within 5 cm of the surface does not
    const deep = h.nav.rooms.roomAt(0, 3, 31);
    const baseDeep = h.nav.climate.temperatureCQ8(0, deep);
    for (let y = 28; y <= 29; y++)
      for (let x = 3; x <= 5; x++) g.setSoil(0, x, y, soilByte(Material.STONE, 8));
    g.commitTopology();
    expect(h.nav.climate.temperatureCQ8(0, deep)).toBe(baseDeep);
  });

  it('humidity grows with depth, clamps at 255, and the surface rooms near an entrance are drier', () => {
    const h = harness(gridOf(twoRooms()), [1]);
    const k = h.nav.climate;
    const a = h.nav.rooms.roomAt(0, 3, 5);
    const b = h.nav.rooms.roomAt(0, 3, 31);
    expect(k.humidityQ8(0, b)).toBeGreaterThan(k.humidityQ8(0, a));
    expect(k.humidityQ8(0, b)).toBeLessThanOrEqual(255);
    const moist = C.humidityBaseQ8[1];
    // room A is 6 cm deep, 5 cells from the entrance shaft: base + depth gain, drying within 10 field units
    const gain = (6 * C.humidityDepthGainQ8) >> 8;
    const dist = h.nav.rooms.exitDistance(0, a);
    const dry = dist <= 10 ? C.humidityEntranceDryingQ8 : 0;
    expect(k.humidityQ8(0, a)).toBe(Math.min(255, moist + gain - dry));
  });

  it('CO2 rises with the air per open entrance and with the path to it; no entrance is 255', () => {
    const h1 = harness(gridOf(twoRooms()), [1]);
    const a = h1.nav.rooms.roomAt(0, 3, 5);
    const b = h1.nav.rooms.roomAt(0, 3, 31);
    expect(h1.nav.climate.co2Q8(0, b)).toBeGreaterThan(h1.nav.climate.co2Q8(0, a));
    // exact for room A: load term + exit term
    const air = h1.nests.airCells(0);
    const loadQ8 = Math.floor((air * 256) / (1 * C.airCellsPerEntranceCm2));
    const loadIdx = Math.floor((loadQ8 * C.co2LoadGainQ8) / 65_536);
    const exitIdx = Math.floor((h1.nav.rooms.exitDistance(0, a) * C.co2ExitGainQ8) / 512);
    expect(h1.nav.climate.co2Q8(0, a)).toBe(Math.min(255, loadIdx + exitIdx));
    const none = harness(gridOf(twoRooms()), []);
    expect(none.nav.climate.co2Q8(0, none.nav.rooms.roomAt(0, 3, 5))).toBe(255);
  });

  describe('preferred rooms (section 10.3)', () => {
    it('BROOD: the BROOD room closest to the optimum, which is the warm shallow one here', () => {
      const h = harness(gridOf(twoRooms('2', '2')), [1]);
      const a = h.nav.rooms.roomAt(0, 3, 5);
      const b = h.nav.rooms.roomAt(0, 3, 31);
      expect(h.nav.climate.preferredBrood(0)).toBe(a);
      expect(h.nav.climate.roomFlags(0, a) & RoomFlag.PREFERRED_BROOD).not.toBe(0);
      expect(h.nav.climate.roomFlags(0, b) & RoomFlag.PREFERRED_BROOD).toBe(0);
      // the BROOD field seeds the BROOD cells of that room only
      const f = h.nav.fields.data(0, Field.BROOD);
      expect(f[h.grid.index(3, 5)]).toBe(0);
      expect(f[h.grid.index(3, 31)]).toBeGreaterThan(0);
    });

    it('no BROOD room: none preferred and the BROOD field follows the fallback', () => {
      const h = harness(gridOf(twoRooms('1', '3')), [1]);
      expect(h.nav.climate.preferredBrood(0)).toBe(0);
      expect(h.nav.climate.preferredPupa(0)).toBe(0);
      const f = h.nav.fields.data(0, Field.BROOD); // QUEEN tag is the shallow room
      expect(f[h.grid.index(3, 5)]).toBe(0);
    });

    it('a flooded room is out (WET cells), and a drier-than-minimum room loses to a humid one', () => {
      const g = gridOf(twoRooms('2', '2'));
      const h = harness(g, [1]);
      const a = h.nav.rooms.roomAt(0, 3, 5);
      const b = h.nav.rooms.roomAt(0, 3, 31);
      for (let y = 4; y < 8; y++)
        for (let x = 1; x <= 8; x++) g.setMark(0, x, y, markByte(ZoneKind.BROOD, Mark.WET));
      g.commitTopology();
      expect(h.nav.climate.roomFlags(0, a) & RoomFlag.FLOODED).not.toBe(0);
      expect(h.nav.climate.preferredBrood(0)).toBe(b);
    });

    it('PUPA: the warmest PUPA room, else the preferred BROOD room', () => {
      const h = harness(gridOf(twoRooms('6', '6')), [1]);
      const a = h.nav.rooms.roomAt(0, 3, 5);
      expect(h.nav.climate.preferredPupa(0)).toBe(a);
      const h2 = harness(gridOf(twoRooms('2', '3')), [1]);
      expect(h2.nav.climate.preferredPupa(0)).toBe(h2.nav.climate.preferredBrood(0));
      const f = h2.nav.fields.data(0, Field.PUPA);
      expect(f[h2.grid.index(3, 5)]).toBe(0);
    });

    it('groundwater rising over a room floods it at the environment update', () => {
      const g = gridOf(twoRooms('2', '2'));
      const h = harness(g, [1]);
      const b = h.nav.rooms.roomAt(0, 3, 31);
      h.nests.groundwaterY[0] = 100 * 256; // below the section: nothing flooded
      h.nav.environment(0);
      expect(h.nav.climate.roomFlags(0, b) & RoomFlag.FLOODED).toBe(0);
      h.nests.groundwaterY[0] = 29 * 256; // above the deep room
      h.nav.environment(0);
      expect(h.nav.climate.roomFlags(0, b) & RoomFlag.FLOODED).not.toBe(0);
      expect(h.nav.climate.roomFlags(0, h.nav.rooms.roomAt(0, 3, 5)) & RoomFlag.FLOODED).toBe(0);
      expect(h.nav.climate.preferredBrood(0)).toBe(h.nav.rooms.roomAt(0, 3, 5));
    });

    it('a change of the preferred room moves the BROOD field at the environment update', () => {
      const g = gridOf(twoRooms('2', '2'));
      const h = harness(g, [1]);
      const f = h.nav.fields.data(0, Field.BROOD);
      expect(f[g.index(3, 5)]).toBe(0);
      h.nests.groundwaterY[0] = 3 * 256; // floods both rooms: no room is eligible by flood, fallback
      h.nav.environment(0);
      expect(h.nav.climate.preferredBrood(0)).toBe(0);
    });
  });
});
