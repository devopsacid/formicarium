import { describe, expect, it } from 'vitest';
import { getLocale, setLocale, t } from '../i18n/index.ts';

describe('the predator chunk', () => {
  it('is not part of the main modules: its texts are unknown until the chunk registers them', async () => {
    setLocale('sk');
    // before the chunk is imported a lazily added key answers with the key itself
    expect(t('predator.kind.bird')).toBe('predator.kind.bird');
    // core keys stay in the main catalog
    expect(t('tools.predator')).not.toBe('tools.predator');
    await import('./predators-ui.ts');
    expect(t('predator.kind.bird')).toBe('Vták');
    setLocale('en');
    expect(t('predator.kind.bird')).toBe('Bird');
    expect(getLocale()).toBe('en');
  });
});
