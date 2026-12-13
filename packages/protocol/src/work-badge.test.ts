import { describe, expect, it } from 'vitest';
import { BADGE_PLATE_R, BADGE_SHAPES, BadgePart } from './work-badge.ts';

describe('work badge shapes', () => {
  it('has nine distinct shapes that sit inside the plate', () => {
    expect(BADGE_SHAPES).toHaveLength(9);
    expect(new Set(BADGE_SHAPES.map((s) => JSON.stringify(s))).size).toBe(9);
    for (const s of BADGE_SHAPES) {
      for (const [kind, ...n] of s) {
        if (kind === BadgePart.DISC || kind === BadgePart.RING)
          expect(n[0]).toBeLessThan(BADGE_PLATE_R);
        else {
          expect(n.length % 2).toBe(0);
          for (const v of n) expect(Math.abs(v)).toBeLessThan(BADGE_PLATE_R * 0.8);
        }
      }
    }
  });
});
