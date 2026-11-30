import { PheromoneType } from '@formicarium/protocol';
import { afterEach, describe, expect, it } from 'vitest';
import { applyCanvasTheme, currentCanvasTheme } from './canvas-theme.ts';
import { COLONY_STYLES, contrastRatio } from './colony-palette.ts';
import { PHEROMONE_COLORS, fieldBytesToRgba, retintRgba } from './field-colors.ts';
import { COLORS, PALETTES, type CanvasTheme } from './tokens.ts';

const THEMES: CanvasTheme[] = ['dark', 'light'];
/** CIELAB distance (CIE76) of two colours as a person with `cvd` sees them (Machado 2009). */
const CVD: Record<string, readonly number[] | null> = {
  normal: null,
  protan: [
    0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998,
  ],
  deutan: [
    0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881,
  ],
  tritan: [
    1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039,
  ],
};
const lin = (v: number): number => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
function lab(rgb: number, m: readonly number[] | null): [number, number, number] {
  let c = [(rgb >> 16) & 255, (rgb >> 8) & 255, rgb & 255].map((v) => lin(v / 255)) as number[];
  if (m !== null) {
    c = [0, 1, 2].map((i) =>
      Math.min(1, Math.max(0, m[i * 3]! * c[0]! + m[i * 3 + 1]! * c[1]! + m[i * 3 + 2]! * c[2]!)),
    );
  }
  const [r, g, b] = c as [number, number, number];
  const f = (t: number): number => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
function minDistance(colors: number[]): number {
  let min = Infinity;
  for (const m of Object.values(CVD))
    for (let i = 0; i < colors.length; i++)
      for (let j = i + 1; j < colors.length; j++) {
        const a = lab(colors[i]!, m);
        const b = lab(colors[j]!, m);
        min = Math.min(min, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]));
      }
  return min;
}

afterEach(() => applyCanvasTheme('dark'));

describe('canvas palettes (palette P2)', () => {
  it.each(THEMES)('%s: every meaning has its own colour (one colour, one meaning)', (theme) => {
    const p = PALETTES[theme];
    const meanings = [
      p.food,
      p.prey,
      p.phFood,
      p.phHome,
      p.phNoEntry,
      p.phAlarm,
      p.colonyA,
      p.colonyB,
    ];
    expect(new Set(meanings).size).toBe(meanings.length);
  });

  it.each(THEMES)(
    '%s: meanings of one kind stay apart for normal and colour-blind vision',
    (theme) => {
      const p = PALETTES[theme];
      // within a kind the shape is the same, so colour must carry it (CIE76 distance >= 12)
      expect(minDistance([p.phFood, p.phHome, p.phNoEntry, p.phAlarm])).toBeGreaterThanOrEqual(12);
      expect(minDistance([p.food, p.prey])).toBeGreaterThanOrEqual(12);
      expect(minDistance([p.colonyA, p.colonyB])).toBeGreaterThanOrEqual(12);
    },
  );

  it.each(THEMES)('%s: colony tints and pile edges read at 3:1 on the ground', (theme) => {
    const p = PALETTES[theme];
    for (const c of [p.colonyA, p.colonyB, p.colonyC, p.colonyD])
      expect(contrastRatio(c, p.ground)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(p.foodEdge, p.ground)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(p.preyEdge, p.ground)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(p.ant, p.ground)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(p.labelFill, p.labelStroke)).toBeGreaterThanOrEqual(7);
  });

  it('sugar stays sky blue in both themes (owner decision)', () => {
    expect(PALETTES.dark.food).toBe(0x56b4e9);
    expect(PALETTES.light.food).toBe(0x56b4e9);
  });

  it('applyCanvasTheme rewrites the live palette, pheromones and colony tints in place', () => {
    applyCanvasTheme('light');
    expect(currentCanvasTheme()).toBe('light');
    expect(COLORS.ground).toBe(PALETTES.light.ground);
    expect(PHEROMONE_COLORS[PheromoneType.Home]).toBe(PALETTES.light.phHome);
    expect(PHEROMONE_COLORS[PheromoneType.Alarm]).toBe(PALETTES.light.phAlarm);
    expect(COLONY_STYLES[1]!.tint).toBe(PALETTES.light.colonyB);
    applyCanvasTheme('dark');
    expect(COLORS.ground).toBe(PALETTES.dark.ground);
    expect(COLONY_STYLES[0]!.tint).toBe(PALETTES.dark.colonyA);
  });

  it('an unknown theme falls back to dark', () => {
    applyCanvasTheme('neon' as CanvasTheme);
    expect(currentCanvasTheme()).toBe('dark');
    expect(COLORS.ground).toBe(PALETTES.dark.ground);
  });
});

describe('retintRgba', () => {
  it('re-colours a chunk from its alpha, the same as converting the bytes again', () => {
    const bytes = new Uint8Array([0, 40, 128, 255]);
    const a = new Uint8Array(16);
    const b = new Uint8Array(16);
    fieldBytesToRgba(bytes, 0xf0e442, 0.85, a);
    retintRgba(a, 0x123456);
    fieldBytesToRgba(bytes, 0x123456, 0.85, b);
    for (let i = 0; i < 16; i++)
      expect(Math.abs((a[i] as number) - (b[i] as number))).toBeLessThanOrEqual(1);
  });
});
