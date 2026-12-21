import { describe, expect, it } from 'vitest';
import { PREDATOR_COLORS, predatorColors } from './predator-colors.ts';
import { PALETTES, type CanvasTheme } from './tokens.ts';

const lin = (c: number): number => {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const lum = (h: number): number =>
  0.2126 * lin((h >> 16) & 255) + 0.7152 * lin((h >> 8) & 255) + 0.0722 * lin(h & 255);
const contrast = (a: number, b: number): number => {
  const [hi, lo] = lum(a) > lum(b) ? [lum(a), lum(b)] : [lum(b), lum(a)];
  return (hi + 0.05) / (lo + 0.05);
};
function hue(h: number): number {
  const r = ((h >> 16) & 255) / 255;
  const g = ((h >> 8) & 255) / 255;
  const b = (h & 255) / 255;
  const mx = Math.max(r, g, b);
  const d = mx - Math.min(r, g, b);
  if (d === 0) return 0;
  const k = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return k * 60;
}
const hueGap = (a: number, b: number): number => {
  const d = Math.abs(hue(a) - hue(b)) % 360;
  return d > 180 ? 360 - d : d;
};

describe.each(['dark', 'light'] as CanvasTheme[])('predator colours, %s theme', (theme) => {
  const c = predatorColors(theme);
  const p = PALETTES[theme];

  it('the body or its halo stands out from the ground (3:1)', () => {
    expect(Math.max(contrast(c.body, p.ground), contrast(c.halo, p.ground))).toBeGreaterThan(3);
    expect(contrast(c.body, c.halo)).toBeGreaterThan(3);
  });

  it('the hue is no ant, food, prey, queen or colony colour', () => {
    for (const other of [
      p.ant,
      p.food,
      p.prey,
      p.queenBody,
      p.colonyA,
      p.colonyB,
      p.colonyD,
      p.phFood,
      p.phHome,
      p.zoneEntry,
    ])
      expect(hueGap(c.body, other)).toBeGreaterThan(30);
  });

  it('the shadow ink and its rim read on the ground', () => {
    expect(contrast(c.rim, p.ground)).toBeGreaterThan(3);
    expect(contrast(c.ink, p.ground)).toBeGreaterThan(1.2);
  });
});

it('an unknown theme falls back to dark', () => {
  expect(predatorColors('x' as CanvasTheme)).toBe(PREDATOR_COLORS.dark);
});
