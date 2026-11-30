import { describe, expect, it } from 'vitest';
import { en } from '../i18n/en.ts';
import { TAG_KEY, worldChoices } from './world-choices.ts';

describe('worldChoices', () => {
  it('lists the toys first and adds the wars only when the sim has them', () => {
    expect(worldChoices(false).map((c) => c.id)).toEqual(['trail-toy', 'two-sources', 'bench-20k']);
    const all = worldChoices(true).map((c) => c.id);
    expect(all.slice(0, 3)).toEqual(['trail-toy', 'two-sources', 'bench-20k']);
    expect(all).toContain('war-duel');
  });
  it('tags the watched wars and the benchmark', () => {
    const by = Object.fromEntries(worldChoices(true).map((c) => [c.id, c.tag]));
    expect(by['war-symmetric']).toBe('war');
    expect(by['war-symmetric-watch']).toBe('watch');
    expect(by['war-duel']).toBe('watch');
    expect(by['bench-20k']).toBe('bench');
  });
  it('only names messages that exist', () => {
    for (const c of worldChoices(true)) {
      expect(en).toHaveProperty(c.title);
      expect(en).toHaveProperty(c.desc);
      expect(en).toHaveProperty(TAG_KEY[c.tag]);
    }
  });
});
