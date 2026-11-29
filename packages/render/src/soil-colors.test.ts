import { describe, expect, it } from 'vitest';
import {
  Material,
  MarkBit,
  SOIL_CHUNK_AREA,
  ZoneKind,
  packMarkCell,
  packSoilCell,
} from '@formicarium/protocol';
import {
  DIG_MARK_COLOR,
  SOIL_COLORS,
  SOIL_SKY,
  WET_COLOR,
  buildChunkRgba,
  soilTexelColor,
} from './soil-colors.ts';
import { ZONE_COLORS } from './nest-geometry.ts';

const solid = (m: number, g = 8): number => packSoilCell(m, g);
const lum = (c: number): number =>
  0.2126 * ((c >> 16) & 255) + 0.7152 * ((c >> 8) & 255) + 0.0722 * (c & 255);

describe('soil colours', () => {
  it('has a colour for every material id, all distinct', () => {
    expect(SOIL_COLORS).toHaveLength(9);
    expect(new Set(SOIL_COLORS).size).toBe(9);
  });

  it('keeps the solid materials apart in lightness, not only in hue (colour-blind safe)', () => {
    const solids = [
      Material.TOPSOIL,
      Material.CLAY,
      Material.SAND,
      Material.LOOSE,
      Material.ROOT,
      Material.STONE,
      Material.BEDROCK,
    ];
    const ls = solids.map((m) => lum(SOIL_COLORS[m] as number)).sort((a, b) => a - b);
    for (let i = 1; i < ls.length; i++)
      expect((ls[i] as number) - (ls[i - 1] as number)).toBeGreaterThan(8);
  });

  it('draws each solid material with its own texture: no two materials share a texel row', () => {
    const rows = [
      Material.TOPSOIL,
      Material.CLAY,
      Material.SAND,
      Material.LOOSE,
      Material.ROOT,
      Material.STONE,
    ].map((m) => Array.from({ length: 16 }, (_, x) => soilTexelColor(solid(m), 0, x, 5)).join(','));
    expect(new Set(rows).size).toBe(rows.length);
    // a pattern, not a flat fill: ROOT, LOOSE, STONE show at least two tones in a row
    for (const m of [Material.ROOT, Material.LOOSE, Material.STONE]) {
      const tones = new Set(
        Array.from({ length: 16 }, (_, x) => soilTexelColor(solid(m), 0, x, 5)),
      );
      expect(tones.size).toBeGreaterThan(1);
    }
  });

  it('shows dug air dark below the ground and sky above it', () => {
    expect(soilTexelColor(0, 0, 3, 4)).toBe(SOIL_COLORS[Material.AIR]);
    expect(soilTexelColor(0, 0, 3, -4)).toBe(SOIL_SKY);
  });

  it('fades a partly dug cell toward the dug colour', () => {
    const full = soilTexelColor(solid(Material.CLAY, 8), 0, 1, 1);
    const half = soilTexelColor(solid(Material.CLAY, 3), 0, 1, 1);
    expect(lum(half)).toBeLessThan(lum(full));
  });

  it('tints a tagged air cell with the zone colour', () => {
    const plain = soilTexelColor(0, 0, 2, 2);
    const tagged = soilTexelColor(0, packMarkCell(ZoneKind.BROOD, 0), 2, 2);
    expect(tagged).not.toBe(plain);
    // closer to the brood yellow than the plain dark air
    const r = (c: number): number => (c >> 16) & 255;
    expect(r(tagged)).toBeGreaterThan(r(plain));
    expect(ZONE_COLORS[ZoneKind.BROOD]).toBeDefined();
  });

  it('hatches a DIG_MARK diagonally and uses the tag colour when tagged', () => {
    const m = packMarkCell(0, MarkBit.DIG_MARK);
    const a = soilTexelColor(solid(Material.CLAY), m, 0, 0);
    const b = soilTexelColor(solid(Material.CLAY), m, 2, 0);
    expect(a).not.toBe(b); // stripe period 4
    const plain = soilTexelColor(solid(Material.CLAY), 0, 0, 0);
    expect(a).not.toBe(plain);
    const tagged = soilTexelColor(
      solid(Material.CLAY),
      packMarkCell(ZoneKind.PUPA, MarkBit.DIG_MARK),
      0,
      0,
    );
    expect(tagged).not.toBe(a);
    expect(DIG_MARK_COLOR).toBe(0xf0e442);
  });

  it('marks FILL_MARK as a checker on air and WET as a blue tint', () => {
    const f = packMarkCell(0, MarkBit.FILL_MARK);
    expect(soilTexelColor(0, f, 0, 2)).not.toBe(soilTexelColor(0, f, 1, 2));
    const wet = soilTexelColor(0, packMarkCell(0, MarkBit.WET), 4, 4);
    const dry = soilTexelColor(0, 0, 4, 4);
    expect(wet & 255).toBeGreaterThan(dry & 255);
    expect(WET_COLOR & 255).toBeGreaterThan(0);
  });
});

describe('chunk texture', () => {
  it('writes opaque RGBA for every texel from the two planes', () => {
    const soil = new Uint8Array(SOIL_CHUNK_AREA).fill(solid(Material.TOPSOIL));
    const mark = new Uint8Array(SOIL_CHUNK_AREA);
    soil[0] = 0;
    const out = new Uint8Array(SOIL_CHUNK_AREA * 4);
    buildChunkRgba(soil, mark, 0, 1, out);
    expect(out[3]).toBe(255);
    expect(out[SOIL_CHUNK_AREA * 4 - 1]).toBe(255);
    // chunk row 1 starts at y = 32: air is the dug colour there
    const air = SOIL_COLORS[Material.AIR] as number;
    expect([out[0], out[1], out[2]]).toEqual([(air >> 16) & 255, (air >> 8) & 255, air & 255]);
  });

  it('makes the padding outside the section transparent', () => {
    const soil = new Uint8Array(SOIL_CHUNK_AREA).fill(solid(Material.CLAY));
    const out = new Uint8Array(SOIL_CHUNK_AREA * 4);
    buildChunkRgba(soil, new Uint8Array(SOIL_CHUNK_AREA), 0, 0, out, {
      sectionW: 10,
      sectionD: 20,
    });
    expect(out[3]).toBe(255); // x 0, y -32 (headroom, in the section)
    expect(out[10 * 4 + 3]).toBe(0); // x 10 is outside
    expect(out[(63 * 64 + 5) * 4 + 3]).toBe(0); // y 31 >= 20
  });

  it('rejects planes of the wrong size', () => {
    expect(() =>
      buildChunkRgba(
        new Uint8Array(5),
        new Uint8Array(5),
        0,
        0,
        new Uint8Array(SOIL_CHUNK_AREA * 4),
      ),
    ).toThrow();
  });
});
