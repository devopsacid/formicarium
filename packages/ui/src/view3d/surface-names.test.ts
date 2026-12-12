import { FEATURE_KIND_COUNT, FeatureKind } from '@formicarium/protocol';
import { describe, expect, it } from 'vitest';
import { en } from '../i18n/en.ts';
import { SURFACE_KEYS, surfaceKey } from './surface-names.ts';

describe('surface names', () => {
  it('has one English name per feature kind, in id order', () => {
    expect(SURFACE_KEYS).toHaveLength(FEATURE_KIND_COUNT);
    for (const [name, id] of Object.entries(FeatureKind)) {
      expect(SURFACE_KEYS[id], name).toBe(`surface.${name.toLowerCase()}`);
      expect(en).toHaveProperty(`surface.${name.toLowerCase()}`);
    }
  });
  it('answers null for an undefined kind', () => {
    expect(surfaceKey(FEATURE_KIND_COUNT)).toBeNull();
    expect(surfaceKey(-1)).toBeNull();
    expect(surfaceKey(FeatureKind.WATER)).toBe('surface.water');
  });
});
