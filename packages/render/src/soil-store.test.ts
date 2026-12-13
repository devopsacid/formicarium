import { describe, expect, it } from 'vitest';
import {
  Material,
  encodeSoil,
  fixtureSoilMessage,
  packSoilCell,
  readSoil,
  soilMirrorCell,
  type SoilMessage,
} from '@formicarium/protocol';
import { SoilStore } from './soil-store.ts';
import { SOIL_COLORS } from './soil-colors.ts';

const read = (m: SoilMessage): ReturnType<typeof readSoil> => readSoil(encodeSoil(m));

describe('soil store', () => {
  it('builds one texture per chunk of a full message and fills the room table', () => {
    const s = new SoilStore();
    const up = s.apply(read(fixtureSoilMessage('full')));
    // 128 x 96 cm: 2 chunk columns x 2 chunk rows (96 + 32 headroom)
    expect(up).toHaveLength(4);
    expect(s.chunkCount(2)).toBe(4);
    expect(s.has(2)).toBe(true);
    expect(s.rooms(2)).toHaveLength(3);
    expect(up.every((u) => u.rgba.length === 4096 * 4 && u.layer === 2)).toBe(true);
    expect(s.revision).toBe(1);
  });

  it('updates only the chunk a delta carries, and replaces the rooms', () => {
    const s = new SoilStore();
    s.apply(read(fixtureSoilMessage('full')));
    const m = s.mirror(2)!;
    const before = soilMirrorCell(m, 86, 25); // x 86 becomes brood air at step 1
    expect(before.soil).toBe(packSoilCell(Material.CLAY, 8));
    const rooms0 = s.rooms(2)[1]!;
    const up = s.apply(read(fixtureSoilMessage('delta')));
    expect(up).toHaveLength(1);
    expect(up[0]).toMatchObject({ layer: 2, cx: 1, cy: 0 });
    expect(soilMirrorCell(m, 86, 25).soil).toBe(packSoilCell(Material.AIR, 0));
    expect(s.rooms(2)[1]!.x1).toBe(rooms0.x1 + 1);
    expect(s.revision).toBe(2);
  });

  it('rebuilds the texel of the changed cell', () => {
    const s = new SoilStore();
    const first = s.apply(read(fixtureSoilMessage('full')));
    const buf = first.find((u) => u.cx === 1 && u.cy === 0)!.rgba;
    // cell (86, 25): chunk (1, 0) holds x 64..127 and y -32..31; local (22, 57)
    const i = (57 * 64 + 22) * 4;
    const clay = [buf[i], buf[i + 1], buf[i + 2]];
    const up = s.apply(read(fixtureSoilMessage('delta')));
    const air = SOIL_COLORS[Material.AIR] as number;
    const after = up[0]!.rgba;
    expect(after).toBe(buf); // rebuilt in place, the same buffer
    expect([after[i], after[i + 1], after[i + 2]]).not.toEqual(clay);
    // tinted by the brood tag, but dark like dug air
    expect(after[i + 2] as number).toBeLessThan(((air & 255) as number) + 120);
  });

  it('keeps layers apart and restarts a nest whose section changed', () => {
    const s = new SoilStore();
    s.apply(read(fixtureSoilMessage('full')));
    s.apply(read(fixtureSoilMessage('founding')));
    expect(s.has(2)).toBe(true);
    expect(s.has(3)).toBe(true);
    expect(s.chunkCount(3)).toBe(1);
    expect(s.rooms(3)).toHaveLength(1);
    const resized: SoilMessage = { ...fixtureSoilMessage('founding'), sectionW: 128, chunks: [] };
    s.apply(read(resized));
    expect(s.chunkCount(3)).toBe(0);
    expect(s.mirror(3)!.sectionW).toBe(128);
  });

  it('drops the department tint of dug air and brings it back, rebuilding every chunk', () => {
    const s = new SoilStore();
    s.apply(read(fixtureSoilMessage('full')));
    const brood = s.rooms(2).find((r) => r.tag === 2)!;
    const cx = Math.floor((brood.x0 + 2) / 64);
    const texel = (rgba: Uint8Array): number[] => {
      const lx = (brood.x0 + 2) % 64;
      const ly = (brood.y0 + 2 + 32) % 64;
      const i = (ly * 64 + lx) * 4;
      return [rgba[i]!, rgba[i + 1]!, rgba[i + 2]!];
    };
    const tinted = s.setTint(true);
    expect(tinted).toEqual([]); // already on
    const off = s.setTint(false);
    expect(off).toHaveLength(4);
    expect(s.tinted).toBe(false);
    const plain = texel(
      off.find((u) => u.cx === cx && u.cy === Math.floor((brood.y0 + 34) / 64))!.rgba,
    );
    expect(plain).toEqual([
      (SOIL_COLORS[Material.AIR]! >> 16) & 255,
      (SOIL_COLORS[Material.AIR]! >> 8) & 255,
      SOIL_COLORS[Material.AIR]! & 255,
    ]);
    const on = s.setTint(true);
    expect(
      texel(on.find((u) => u.cx === cx && u.cy === Math.floor((brood.y0 + 34) / 64))!.rgba),
    ).not.toEqual(plain);
  });
});
