import { describe, expect, it } from 'vitest';
import { PHONE_QUERY, bandOf, matchesQuery } from './band.ts';

describe('bandOf (ux-mobile 2.1)', () => {
  it('phones in portrait are band P', () => {
    expect(bandOf(320, 640)).toBe('P');
    expect(bandOf(390, 844)).toBe('P');
    expect(bandOf(430, 932)).toBe('P');
  });
  it('anything 500 px high or less is band L, including wide short phones', () => {
    expect(bandOf(568, 320)).toBe('L');
    expect(bandOf(844, 390)).toBe('L');
    expect(bandOf(599, 320)).toBe('L');
    expect(bandOf(932, 430)).toBe('L');
  });
  it('tablets and desktops are band D (the drawers stay drawers)', () => {
    expect(bandOf(600, 700)).toBe('D');
    expect(bandOf(768, 1024)).toBe('D');
    expect(bandOf(1024, 600)).toBe('D');
    expect(bandOf(1366, 768)).toBe('D');
  });
  it('a narrow window at the boundary heights', () => {
    expect(bandOf(599, 501)).toBe('P');
    expect(bandOf(600, 500)).toBe('L');
  });
});

describe('matchesQuery', () => {
  it('is false where matchMedia does not exist (node, old browsers)', () => {
    expect(matchesQuery(PHONE_QUERY)).toBe(false);
  });
});
