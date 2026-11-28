import { describe, expect, it } from 'vitest';
import { fixtureWorld, ZoneKind, type Nest } from '@formicarium/protocol';
import {
  nestFrame,
  nestLayerOf,
  storeGauges,
  storeLevel,
  zoneRects,
  ZONE_COLORS,
} from './nest-geometry.ts';

const nest = (fixtureWorld().nests as Nest[])[0] as Nest;

describe('nestFrame', () => {
  it('puts the chamber inside a world with a margin and a surface strip above it', () => {
    const f = nestFrame(nest);
    expect(f.chamber).toEqual({ x0: 0, y0: 0, x1: 60, y1: 48 });
    expect(f.offX).toBeGreaterThanOrEqual(6);
    expect(f.worldW).toBeCloseTo(60 + 2 * f.offX);
    expect(f.worldH).toBeCloseTo(f.offY + 48 + f.offX);
    expect(f.surfaceY).toBeLessThan(0);
    expect(-f.surfaceY).toBeLessThan(f.offY);
    expect([f.portalX, f.portalY]).toEqual([6, 4]);
  });
  it('keeps the margin at its minimum for a tiny chamber', () => {
    const f = nestFrame({ ...nest, widthPu: 256 * 10, heightPu: 256 * 8 });
    expect(f.offX).toBe(6);
    expect(f.offY).toBe(7);
  });
});

describe('zoneRects', () => {
  it('converts the four fixture zones to cm with distinct tints', () => {
    const z = zoneRects(nest);
    expect(z.map((r) => r.kind)).toEqual([
      ZoneKind.ENTRY,
      ZoneKind.QUEEN,
      ZoneKind.BROOD,
      ZoneKind.STORE,
    ]);
    expect(z[1]).toMatchObject({ x: 32, y: 12, w: 16, h: 16 });
    expect(new Set(z.map((r) => r.color)).size).toBe(4);
  });
  it('skips general space and empty slots', () => {
    const z = zoneRects({
      ...nest,
      zones: [
        { kind: ZoneKind.GENERAL, x0: 0, y0: 0, x1: 256, y1: 256 },
        { kind: ZoneKind.QUEEN, x0: 0, y0: 0, x1: 0, y1: 256 },
        { kind: ZoneKind.STORE, x0: 0, y0: 0, x1: 256, y1: 256 },
      ],
    });
    expect(z.map((r) => r.kind)).toEqual([ZoneKind.STORE]);
  });
  it('gives every zone kind its own colour', () => {
    const colors = Object.values(ZONE_COLORS);
    expect(new Set(colors).size).toBe(colors.length);
  });
});

describe('store gauges', () => {
  it('scales by twice the target, so the target tick sits at half height', () => {
    expect(storeLevel(1000, 1000)).toEqual({ fill: 0.5, target: 0.5 });
    expect(storeLevel(0, 1000)).toEqual({ fill: 0, target: 0.5 });
  });
  it('lets a stock above twice the target fill the gauge', () => {
    expect(storeLevel(5000, 1000)).toEqual({ fill: 1, target: 0.2 });
  });
  it('survives zero target and negative stock', () => {
    expect(storeLevel(-5, 0)).toEqual({ fill: 0, target: 0 });
    expect(storeLevel(0, 0).fill).toBe(0);
  });
  it('lays two gauges side by side inside the zone, filled from the bottom', () => {
    const zone = { kind: ZoneKind.STORE, color: 0, x: 36, y: 32, w: 20, h: 12 };
    const [s, p] = storeGauges(zone, { fill: 0.25, target: 0.5 }, { fill: 1, target: 0.5 });
    for (const g of [s, p]) {
      expect(g.x).toBeGreaterThanOrEqual(zone.x);
      expect(g.x + g.w).toBeLessThanOrEqual(zone.x + zone.w);
      expect(g.y + g.h).toBeLessThanOrEqual(zone.y + zone.h);
    }
    expect(s.x + s.w).toBeLessThan(p.x);
    expect(s.fillH).toBeCloseTo(s.h * 0.25);
    expect(s.fillY + s.fillH).toBeCloseTo(s.y + s.h);
    expect(p.fillH).toBeCloseTo(p.h);
    expect(s.targetY).toBeCloseTo(s.y + s.h / 2);
  });
});

describe('nestLayerOf', () => {
  it('finds the colony nest layer, and null without a nest', () => {
    expect(nestLayerOf(fixtureWorld(), 0)).toBe(2);
    expect(nestLayerOf(fixtureWorld(), 1)).toBeNull();
    expect(nestLayerOf({ ...fixtureWorld(), nests: [] }, 0)).toBeNull();
    expect(nestLayerOf(null, 0)).toBeNull();
  });
});
