import { describe, expect, it } from 'vitest';
import { PheromoneType } from '@formicarium/protocol';
import { PHEROMONE_COLORS, fieldBytesToRgba, overlayKeyType } from './field-colors.ts';

describe('field colours', () => {
  it('converts bytes to premultiplied RGBA scaled by max alpha', () => {
    const bytes = new Uint8Array(4096);
    bytes[0] = 255;
    bytes[1] = 128;
    const out = new Uint8Array(4096 * 4);
    fieldBytesToRgba(bytes, 0xff8000, 0.5, out);
    expect(out[3]).toBe(128); // 255 * 0.5
    expect(out[0]).toBe(128); // red 255 * 0.5
    expect(out[1]).toBe(Math.round(128 * 0.5)); // green 128 * 0.5
    expect(out[2]).toBe(0);
    expect(out[7]).toBe(Math.round(128 * 0.5));
    expect(out[11]).toBe(0);
  });
  it('has distinct palette colours for the four overlay types', () => {
    const c = [
      PHEROMONE_COLORS[PheromoneType.FoodTrail],
      PHEROMONE_COLORS[PheromoneType.Home],
      PHEROMONE_COLORS[PheromoneType.NoEntry],
      PHEROMONE_COLORS[PheromoneType.Alarm],
    ];
    expect(new Set(c).size).toBe(4);
  });
  it('reads the type out of a chunk key', () => {
    expect(overlayKeyType(((0 * 256 + 0) * 16 + 4) * 4096 * 4096 + 7)).toBe(PheromoneType.NoEntry);
  });
});
