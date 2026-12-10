/** The real backend streams the soil and rooms of a nest and answers cell inspection (protocol 5). */
import {
  BlueprintOp,
  CELL_INFO_WORDS,
  CellInfoWord,
  Material,
  MarkBit,
  decodeCellInfo,
  readSoil,
  soilCellIndexInChunk,
  soilChunkOf,
} from '@formicarium/protocol';
import { describe, expect, it, vi } from 'vitest';
import { SimBackendReal } from './real-backend.ts';

vi.setConfig({ testTimeout: 60_000 });

/** A founding run with its nest site chosen and the queen digging in (the nest section and its first room exist). */
const make = (scenario: string): SimBackendReal => {
  const b = new SimBackendReal();
  b.init({ seed: 7, scenario, antCount: 0, data: new ArrayBuffer(0), capacity: 8192 });
  for (let i = 0; i < 20; i++) b.step();
  expect(
    b.applyIntent({
      kind: 'nestSite',
      colony: 0,
      x: 140 * 256,
      y: 300 * 256,
      tick: b.nextTick,
      seq: 1,
    }),
  ).toBe(true);
  for (let i = 0; i < 3100; i++) b.step(); // sealed in: the queen chamber is a listed room
  return b;
};

describe('SimBackendReal: soil stream', () => {
  it('a toy scenario has no soil and no cells', () => {
    const b = new SimBackendReal();
    b.init({ seed: 1, scenario: 'trail-toy', data: new ArrayBuffer(0), capacity: 1024 });
    expect(b.readSoil(0, true)).toBeNull();
    expect(b.readCellInfo(0, 3, 3, new Int32Array(CELL_INFO_WORDS))).toBe(false);
  });

  it('m2-founding: a full message carries every chunk and the rooms, then nothing until a change', () => {
    const b = make('m2-founding');
    const full = b.readSoil(0, true) as ArrayBuffer;
    const m = readSoil(full);
    expect(m.nest).toBe(0);
    expect(m.layer).toBe(2);
    expect(m.sectionW).toBeGreaterThan(0);
    expect(m.sectionD).toBeGreaterThan(0);
    expect(m.chunkCount).toBeGreaterThan(0);
    expect(m.roomCount).toBeGreaterThan(0);
    const r = m.room(0);
    expect(r.id).toBe(1);
    expect(r.cells).toBeGreaterThan(0);
    expect(r.x1).toBeGreaterThan(r.x0);
    expect(r.y1).toBeGreaterThan(r.y0);
    // nothing changed since: no delta
    expect(b.readSoil(0, false)).toBeNull();
    // a nest row that does not exist
    expect(b.readSoil(5, true)).toBeNull();
  });

  it('a chunk holds the sim planes, and a dig blueprint makes a delta with the marked cells', () => {
    const b = make('m2-founding');
    const m0 = readSoil(b.readSoil(0, true) as ArrayBuffer);
    // some chunk has solid soil and some has air in the same plane: the section is not blank
    let solid = 0;
    let air = 0;
    for (let i = 0; i < m0.chunkCount; i++) {
      for (const v of m0.chunk(i).soil) {
        if (v >> 4 === Material.AIR) air++;
        else solid++;
      }
    }
    expect(solid).toBeGreaterThan(0);
    expect(air).toBeGreaterThan(0);
    // find a solid, markable cell in the logical section
    const sx = 20;
    const sy = 30;
    expect(
      b.applyIntent({
        kind: 'blueprint',
        nest: 0,
        op: BlueprintOp.MARK_DIG,
        tag: 0,
        x0: sx,
        y0: sy,
        x1: sx + 3,
        y1: sy + 3,
        tick: b.nextTick,
        seq: 2,
      }),
    ).toBe(true);
    b.step();
    const d = b.readSoil(0, false) as ArrayBuffer;
    const dm = readSoil(d);
    expect(dm.chunkCount).toBeGreaterThan(0);
    expect(dm.chunkCount).toBeLessThan(m0.chunkCount + 1);
    const { cx, cy } = soilChunkOf(sx, sy);
    let found = false;
    for (let i = 0; i < dm.chunkCount; i++) {
      const c = dm.chunk(i);
      if (c.cx === cx && c.cy === cy) {
        found = true;
        const idx = soilCellIndexInChunk(sx, sy);
        const dugOrMarked =
          ((c.mark[idx] as number) & MarkBit.DIG_MARK) !== 0 || (c.soil[idx] as number) >> 4 === 0;
        expect(dugOrMarked).toBe(true);
      }
    }
    expect(found).toBe(true);
  });

  it('cell info reports material, room and exit distance of a cell', () => {
    const b = make('m2-founding');
    const m = readSoil(b.readSoil(0, true) as ArrayBuffer);
    const room = m.room(0);
    const out = new Int32Array(CELL_INFO_WORDS);
    const cx = Math.floor((room.x0 + room.x1) / 2);
    const cy = Math.floor((room.y0 + room.y1) / 2);
    expect(b.readCellInfo(0, cx, cy, out)).toBe(true);
    const info = decodeCellInfo(out);
    expect(info.material).toBe(Material.AIR);
    expect(info.roomId).toBeGreaterThan(0);
    expect(info.roomCells).toBeGreaterThan(0);
    expect(out[CellInfoWord.ROOM_ID]).toBe(info.roomId);
    // outside the section: bedrock, no room
    b.readCellInfo(0, 100_000, 100_000, out);
    expect(decodeCellInfo(out).material).toBe(Material.BEDROCK);
    expect(b.readCellInfo(9, 0, 0, out)).toBe(false);
  });
});
