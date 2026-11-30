import { EntityFlag } from '@formicarium/protocol';
import { describe, expect, it } from 'vitest';
import {
  COLONY_STYLES,
  WAR_COLONY_MAX,
  colonyStyle,
  contrastRatio,
  injuredTint,
  mixRgb,
  warAntState,
} from './colony-palette.ts';
import { COLORS } from './tokens.ts';

/** Machado et al. (2009) colour-vision deficiency matrices at severity 1, on linear-ish sRGB. */
const CVD = {
  protan: [
    0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998,
  ],
  deutan: [
    0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881,
  ],
  tritan: [
    1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039,
  ],
} as const;

function lin(v: number): number {
  const s = v / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}
function simulate(rgb: number, m: readonly number[]): [number, number, number] {
  const c = [lin((rgb >> 16) & 255), lin((rgb >> 8) & 255), lin(rgb & 255)];
  const row = (i: number): number =>
    Math.min(
      1,
      Math.max(
        0,
        (m[i * 3] as number) * (c[0] as number) +
          (m[i * 3 + 1] as number) * (c[1] as number) +
          (m[i * 3 + 2] as number) * (c[2] as number),
      ),
    );
  return [row(0), row(1), row(2)];
}
const dist = (a: number[], b: number[]): number =>
  Math.hypot(...a.map((v, i) => v - (b[i] as number)));

describe('colony palette', () => {
  it('has a style for every colony of a war, with distinct tints, marks and letters', () => {
    expect(COLONY_STYLES).toHaveLength(WAR_COLONY_MAX);
    expect(new Set(COLONY_STYLES.map((s) => s.tint)).size).toBe(WAR_COLONY_MAX);
    expect(new Set(COLONY_STYLES.map((s) => s.mark)).size).toBe(WAR_COLONY_MAX);
    expect(COLONY_STYLES.map((s) => s.letter).join('')).toBe('ABCD');
  });

  it('keeps colonies apart by shape: the two first marks differ', () => {
    expect(colonyStyle(0).mark).not.toBe(colonyStyle(1).mark);
  });

  it('clamps an id beyond the table to the last style', () => {
    expect(colonyStyle(9)).toBe(COLONY_STYLES[WAR_COLONY_MAX - 1]);
    expect(colonyStyle(-1)).toBe(COLONY_STYLES[0]);
    expect(colonyStyle(Number.NaN)).toBe(COLONY_STYLES[0]);
  });

  it('every tint reads at 3:1 on the ground, on a white panel and on a black panel', () => {
    for (const s of COLONY_STYLES) {
      expect(contrastRatio(s.tint, COLORS.ground)).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(s.tint, 0xffffff)).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(s.tint, 0x000000)).toBeGreaterThanOrEqual(3);
    }
  });

  it('colonies A and B stay apart under protan, deutan and tritan vision', () => {
    const a = colonyStyle(0).tint;
    const b = colonyStyle(1).tint;
    for (const m of Object.values(CVD)) {
      expect(dist(simulate(a, m), simulate(b, m))).toBeGreaterThan(0.2);
    }
  });

  it('the injured look is the tint dimmed towards the ground, never the ground itself', () => {
    const s = colonyStyle(0);
    const dim = injuredTint(s);
    expect(dim).not.toBe(s.tint);
    expect(dim).not.toBe(COLORS.ground);
    expect(mixRgb(0xff0000, 0x0000ff, 0)).toBe(0xff0000);
    expect(mixRgb(0xff0000, 0x0000ff, 1)).toBe(0x0000ff);
  });

  it('reads the war bits of the entity flags', () => {
    expect(warAntState(EntityFlag.ALIVE)).toEqual({ fighting: false, injured: false });
    expect(warAntState(EntityFlag.ALIVE | EntityFlag.FIGHTING)).toEqual({
      fighting: true,
      injured: false,
    });
    expect(warAntState(EntityFlag.INJURED | EntityFlag.FIGHTING).injured).toBe(true);
  });
});
