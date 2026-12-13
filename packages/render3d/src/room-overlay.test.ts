import { describe, expect, it } from 'vitest';
import { SOIL_HEADROOM_CELLS, ZoneKind, createSoilMirror } from '@formicarium/protocol';
import { paintRoomOverlay } from './room-overlay.ts';

function mirror(tag: number) {
  const m = createSoilMirror(0, 2, 64, 64);
  m.rooms.push({
    id: 1,
    tag,
    cells: 100,
    x0: 4,
    y0: 4,
    x1: 14,
    y1: 14,
    depthCm: 10,
    temperatureCQ8: 25 * 256,
    humidityQ8: 128,
    co2Q8: 0,
    flags: 0,
  });
  return m;
}
const at = (out: Uint8Array, wa: number, x: number, y: number): number[] => {
  const o = ((y + SOIL_HEADROOM_CELLS) * wa + x) * 4;
  return [out[o]!, out[o + 1]!, out[o + 2]!, out[o + 3]!];
};

describe('paintRoomOverlay', () => {
  it('outlines a granary in its blue and leaves the inside clear in departments mode', () => {
    const m = mirror(ZoneKind.GRANARY);
    const out = new Uint8Array(m.wa * m.ha * 4);
    paintRoomOverlay(m, 'departments', out);
    expect(at(out, m.wa, 4, 4)).toEqual([0x00, 0x72, 0xb2, 242]);
    expect(at(out, m.wa, 13, 13)[3]).toBe(242);
    expect(at(out, m.wa, 5, 5)[3]).toBe(0);
    expect(at(out, m.wa, 3, 4)[3]).toBe(0);
  });

  it('fills the air of a room with the climate colour in a climate mode', () => {
    const m = mirror(ZoneKind.BROOD);
    const out = new Uint8Array(m.wa * m.ha * 4);
    paintRoomOverlay(m, 'temperature', out);
    expect(at(out, m.wa, 5, 5)[3]).toBe(153);
    paintRoomOverlay(m, 'none', out);
    expect(at(out, m.wa, 5, 5)[3]).toBe(0);
    expect(at(out, m.wa, 4, 5)[3]).toBe(242);
  });

  it('dashes the outline of a room without a department', () => {
    const m = mirror(ZoneKind.GENERAL);
    const out = new Uint8Array(m.wa * m.ha * 4);
    paintRoomOverlay(m, 'departments', out);
    expect(at(out, m.wa, 4, 4)).toEqual([0xe8, 0xd9, 0xb5, 179]);
    expect(at(out, m.wa, 7, 4)[3]).toBe(0); // the fourth cell is a gap
  });
});
