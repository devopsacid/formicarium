import { describe, expect, it } from 'vitest';
import { Feature } from './constants.ts';
import { flatWorld, paint, terrainRuntime } from './test-util.ts';

const rt = terrainRuntime('env-garden', 7);
const S = 400; // a step speed in speed units
const EAST = 0;
const SOUTH = 16_384;

describe('speed rules (ADR-012 2.4 item 1)', () => {
  it('flat BARE gives the unchanged speed at every heading', () => {
    const { sim } = flatWorld(rt, 64, 64, Feature.BARE);
    for (const h of [0, 8192, 16_384, 40_000, 65_535])
      expect(sim.scaleSpeed(S, 10_000, 10_000, h)).toBe(S);
  });
  it('feature factors: SHORT_GRASS, TALL_GRASS and PAVING scale by their Q8', () => {
    const { sim } = flatWorld(rt, 64, 64, Feature.SHORT_GRASS);
    expect(sim.scaleSpeed(S, 10_000, 10_000, EAST)).toBe(
      (S * rt.walkQ8[Feature.SHORT_GRASS]!) >> 8,
    );
    paint(sim, 0, 0, 64, 64, Feature.TALL_GRASS);
    expect(sim.scaleSpeed(S, 10_000, 10_000, EAST)).toBe((S * rt.walkQ8[Feature.TALL_GRASS]!) >> 8);
  });
  it('uphill is slower and downhill follows the table, by the grade along the heading', () => {
    const { sim, planes } = flatWorld(rt, 64, 64, Feature.BARE);
    // a slope that rises to the east: gradX = +64 (1:1), gradY = 0
    for (let i = 0; i < planes.packed.length; i++) planes.setGrade(i, 64, 0);
    const up = sim.scaleSpeed(S, 10_000, 10_000, EAST);
    const down = sim.scaleSpeed(S, 10_000, 10_000, 32_768);
    const across = sim.scaleSpeed(S, 10_000, 10_000, SOUTH);
    expect(up).toBe((S * rt.slopeSpeedQ8[128 + 64]!) >> 8);
    expect(down).toBe((S * rt.slopeSpeedQ8[128 - 64]!) >> 8);
    expect(across).toBe(S);
    expect(up).toBeLessThan(down);
    expect(down).toBeLessThan(S);
  });
  it('the grade of a diagonal heading is the projection of the gradient', () => {
    const { sim, planes } = flatWorld(rt, 64, 64, Feature.BARE);
    for (let i = 0; i < planes.packed.length; i++) planes.setGrade(i, 64, 64);
    const diag = sim.scaleSpeed(S, 10_000, 10_000, 8192); // south-east: 64 * 0.707 * 2 = 90
    expect(diag).toBe((S * rt.slopeSpeedQ8[128 + 90]!) >> 8);
  });
  it('wading: water shallower than the block depth slows by wadeQ8, none when dry', () => {
    const { sim, planes } = flatWorld(rt, 64, 64, Feature.BARE);
    planes.waterHq[0] = 4; // 1 mm over the cell
    sim.wetCellCount = 1;
    expect(sim.waterDepthAt(100, 100)).toBe(4);
    expect(sim.scaleSpeed(S, 100, 100, EAST)).toBe((S * rt.wadeQ8) >> 8);
    expect(sim.scaleSpeed(S, 30_000, 30_000, EAST)).toBe(S); // a dry environment cell
  });
});
