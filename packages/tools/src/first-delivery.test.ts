import { describe, expect, it, vi } from 'vitest';
import { deliveryTimes, formatDelivery, median } from './first-delivery.ts';

vi.setConfig({ testTimeout: 120_000 });

describe('first impression of the default scenario (1x, no speed-up of the ants)', () => {
  it('trail-toy: the median first delivery comes within 90 s and the 100th within 200 s', () => {
    const rows = [1, 2, 3, 4, 5, 6, 7].map((seed) => deliveryTimes('trail-toy', seed, 400));
    expect(median(rows.map((r) => r.firstS))).toBeLessThanOrEqual(90);
    expect(median(rows.map((r) => r.hundredthS))).toBeLessThanOrEqual(200);
    for (const r of rows) expect(r.firstS).toBeGreaterThan(0); // every seed delivers
    expect(formatDelivery('trail-toy', rows)).toMatch(/median first delivery/);
  });

  it('reports -1 for a run that does not deliver in time', () => {
    expect(deliveryTimes('trail-toy', 1, 5)).toEqual({ seed: 1, firstS: -1, hundredthS: -1 });
    expect(median([-1, -1])).toBe(-1);
  });
});
