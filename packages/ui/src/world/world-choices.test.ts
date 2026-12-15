import { describe, expect, it } from 'vitest';
import { en } from '../i18n/en.ts';
import { TAG_KEY, startsWithQueen, worldChoices } from './world-choices.ts';

describe('worldChoices', () => {
  it('lists the toys first and adds the wars only when the sim has them', () => {
    expect(worldChoices(false).map((c) => c.id)).toEqual(['trail-toy', 'two-sources', 'bench-20k']);
    const all = worldChoices(true).map((c) => c.id);
    expect(all.slice(0, 3)).toEqual(['trail-toy', 'two-sources', 'bench-20k']);
    expect(all).toContain('war-duel');
  });
  it('adds the living colony only when the living sim is enabled', () => {
    expect(worldChoices(true, false).map((c) => c.id)).not.toContain('m1-colony');
    const on = worldChoices(true, true).map((c) => c.id);
    expect(on).toContain('m1-colony');
    expect(on).not.toContain('m1-sugar-cut');
    expect(on).not.toContain('m1-queen-removed');
    expect(on).not.toContain('bench-20k-living');
    expect(on.indexOf('m1-colony')).toBeLessThan(on.indexOf('war-symmetric'));
  });
  it('adds the founding runs after the living colony only when the nest sim is enabled', () => {
    expect(worldChoices(true, true, false).map((c) => c.id)).not.toContain('m2-founding');
    const on = worldChoices(true, true, true).map((c) => c.id);
    expect(on).toContain('m2-founding');
    expect(on).toContain('m2-nest');
    expect(on).not.toContain('bench-20k-nest');
    expect(on.indexOf('m1-colony')).toBeLessThan(on.indexOf('m2-founding'));
    expect(on.indexOf('m2-nest')).toBeLessThan(on.indexOf('war-symmetric'));
  });
  it('adds the four environments after the founding runs only when the terrain sim is enabled', () => {
    expect(worldChoices(true, true, true, false).map((c) => c.id)).not.toContain('env-garden');
    const on = worldChoices(true, true, true, true);
    const ids = on.map((c) => c.id);
    expect(ids).toEqual(
      expect.arrayContaining(['env-garden', 'env-forest', 'env-steppe', 'env-urban']),
    );
    expect(ids).not.toContain('env-golden');
    expect(ids).not.toContain('bench-20k-terrain');
    expect(ids.indexOf('m2-nest')).toBeLessThan(ids.indexOf('env-garden'));
    expect(ids.indexOf('env-urban')).toBeLessThan(ids.indexOf('war-symmetric'));
    expect(on.filter((c) => c.tag === 'env').map((c) => c.biome)).toEqual([
      'garden',
      'forest_floor',
      'steppe',
      'urban',
    ]);
  });
  it('tags the watched wars and the benchmark', () => {
    const by = Object.fromEntries(worldChoices(true, true).map((c) => [c.id, c.tag]));
    expect(by['war-symmetric']).toBe('war');
    expect(by['war-symmetric-watch']).toBe('watch');
    expect(by['war-duel']).toBe('watch');
    expect(by['bench-20k']).toBe('bench');
    expect(by['m1-colony']).toBe('colony');
  });
  it('only names messages that exist', () => {
    for (const c of worldChoices(true, true, true)) {
      expect(en).toHaveProperty(c.title);
      expect(en).toHaveProperty(c.desc);
      expect(en).toHaveProperty(TAG_KEY[c.tag]);
      if (c.biome !== undefined) expect(en).toHaveProperty(`biome.${c.biome}.name`);
    }
  });
});

describe('startsWithQueen', () => {
  it('is true for the environments and the founding run, false for the toys', () => {
    expect(startsWithQueen('env-garden')).toBe(true);
    expect(startsWithQueen('env-urban')).toBe(true);
    expect(startsWithQueen('m2-founding')).toBe(true);
    expect(startsWithQueen('trail-toy')).toBe(false);
    expect(startsWithQueen('tutorial-meadow')).toBe(false);
  });
  it('the default world is listed by the dialog when environments are on', () => {
    expect(worldChoices(false, false, false, true).map((c) => c.id)).toContain('env-garden');
  });
});
