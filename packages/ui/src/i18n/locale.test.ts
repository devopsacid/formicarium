import { afterEach, describe, expect, it } from 'vitest';
import {
  LOCALE_KEY,
  detectLocale,
  formatNumber,
  formatPercent,
  getLocale,
  onLocaleChange,
  plural,
  pluralIndex,
  rememberLocale,
  savedLocale,
  setLocale,
  t,
  tt,
} from './index.ts';

afterEach(() => setLocale('en'));

describe('detectLocale', () => {
  it('prefers the saved choice', () => {
    expect(detectLocale('sk', ['en-US'])).toBe('sk');
    expect(detectLocale('en', ['sk'])).toBe('en');
  });
  it('ignores a saved value that is not a locale', () => {
    expect(detectLocale('xx', ['sk'])).toBe('sk');
    expect(detectLocale('toString', [])).toBe('en');
  });
  it('takes the first browser language that has a catalog, by primary subtag', () => {
    expect(detectLocale(null, ['sk-SK', 'en'])).toBe('sk');
    expect(detectLocale(null, ['de', 'SK'])).toBe('sk');
  });
  it('does not read Czech as Slovak', () => {
    expect(detectLocale(null, ['cs-CZ'])).toBe('en');
    expect(detectLocale(null, ['cs', 'en-GB'])).toBe('en');
  });
  it('falls back to English', () => {
    expect(detectLocale(null, [])).toBe('en');
    expect(detectLocale(null, ['fr', 'de'])).toBe('en');
  });
});

describe('locale storage', () => {
  it('round-trips through a store and tolerates a throwing or missing one', () => {
    const data = new Map<string, string>();
    const store = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
    };
    expect(savedLocale(() => store)).toBeNull();
    rememberLocale(() => store, 'sk');
    expect(data.get(LOCALE_KEY)).toBe('sk');
    expect(savedLocale(() => store)).toBe('sk');
    const boom = (): never => {
      throw new Error('blocked');
    };
    expect(savedLocale(boom)).toBeNull();
    expect(() => rememberLocale(boom, 'sk')).not.toThrow();
    expect(savedLocale(() => null)).toBeNull();
  });
});

describe('plural', () => {
  it('uses 1 / other in English', () => {
    expect([0, 1, 2, 5, 21].map((n) => plural('colony.tabWorkers', n))).toEqual([
      '0 workers',
      '1 worker',
      '2 workers',
      '5 workers',
      '21 workers',
    ]);
  });
  it('uses 1 / 2-4 / 5+ in Slovak', () => {
    setLocale('sk');
    const out = [0, 1, 2, 3, 4, 5, 11, 12, 22, 100].map((n) => plural('colony.tabWorkers', n));
    expect(out).toEqual([
      '0 robotníc',
      '1 robotnica',
      '2 robotnice',
      '3 robotnice',
      '4 robotnice',
      '5 robotníc',
      '11 robotníc',
      '12 robotníc',
      '22 robotníc',
      '100 robotníc',
    ]);
  });
  it('formats a large count with the locale separator', () => {
    setLocale('sk');
    expect(plural('colony.tabWorkers', 1234)).toBe('1 234 robotníc');
  });
  it('treats fractions as the last Slovak form', () => {
    expect(pluralIndex('sk', 1.5)).toBe(2);
    expect(pluralIndex('sk', 2.5)).toBe(2);
  });
});

describe('number formatting', () => {
  it('English uses a comma for thousands and a point for decimals', () => {
    expect(formatNumber(1234.5, 1)).toBe('1,234.5');
  });
  it('Slovak uses a decimal comma and a no-break space for thousands', () => {
    setLocale('sk');
    expect(formatNumber(1234.5, 1)).toBe('1 234,5');
    expect(formatNumber(2.4, 2)).toBe('2,40');
  });
  it('formats numeric template values and the percent spacing', () => {
    setLocale('sk');
    expect(t('colony.mass', { value: formatNumber(1234.5, 1), unit: 'mg' })).toBe('1 234,5 mg');
    expect(t('scale.cm', { n: 1500 })).toBe('1 500 cm');
    expect(formatPercent(50)).toBe('50 %');
  });
});

describe('setLocale', () => {
  it('switches t() and notifies subscribers once per change', () => {
    const seen: string[] = [];
    const off = onLocaleChange((l) => seen.push(l));
    expect(t('time.pause')).toBe('Pause');
    setLocale('sk');
    setLocale('sk');
    expect(getLocale()).toBe('sk');
    expect(t('time.pause')).toBe('Pauza');
    setLocale('en');
    off();
    setLocale('sk');
    expect(seen).toEqual(['sk', 'en']);
  });
});

describe('tt (touch wording)', () => {
  it('picks the .touch twin on a coarse pointer, the plain text otherwise', () => {
    expect(tt('intro.step2', undefined, false)).toBe('Press 10× to speed up.');
    expect(tt('intro.step2', undefined, true)).toBe('Tap 10× to speed up.');
    setLocale('sk');
    expect(tt('intro.step2', undefined, true)).toBe('Ťukni na 10× a zrýchli čas.');
  });
  it('falls back to the plain key when there is no twin', () => {
    expect(tt('intro.step1', undefined, true)).toBe(t('intro.step1'));
  });
});
