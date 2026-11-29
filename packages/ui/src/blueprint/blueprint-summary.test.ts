import { afterEach, describe, expect, it } from 'vitest';
import { setLocale } from '../i18n/index.ts';
import { previewKind, previewLabel, summaryLines } from './blueprint-summary.ts';

afterEach(() => setLocale('en'));

describe('blueprint summary', () => {
  it('counts the cells to dig with the right plural and mentions blocked cells', () => {
    expect(summaryLines('dig', { toDig: 1, blocked: 0, marked: 0 })).toEqual(['1 cell to dig']);
    expect(summaryLines('dig', { toDig: 24, blocked: 2, marked: 0 })).toEqual([
      '24 cells to dig',
      '2 cells cannot be dug (root or stone)',
    ]);
  });
  it('says there is nothing to do instead of "0 cells"', () => {
    expect(summaryLines('dig', { toDig: 0, blocked: 0, marked: 0 })).toEqual([
      'Nothing here to do',
    ]);
    expect(summaryLines('unmark', { toDig: 0, blocked: 0, marked: 0 })).toEqual([
      'Nothing here to do',
    ]);
    expect(summaryLines('unmark', { toDig: 0, blocked: 0, marked: 3 })).toEqual([
      '3 marks to clear',
    ]);
  });
  it('has fixed texts for tagging a room and sealing', () => {
    expect(summaryLines('room', null)).toEqual(['Tag this room']);
    expect(summaryLines('seal', null)).toEqual(['Seal this entrance']);
    expect(summaryLines('dig', null)).toEqual([]);
  });
  it('uses the three Slovak plural forms', () => {
    setLocale('sk');
    expect(previewLabel('dig', { toDig: 1, blocked: 0, marked: 0 })).toBe('Vykopať 1 bunku');
    expect(previewLabel('dig', { toDig: 3, blocked: 0, marked: 0 })).toBe('Vykopať 3 bunky');
    expect(previewLabel('dig', { toDig: 12, blocked: 0, marked: 0 })).toBe('Vykopať 12 buniek');
  });
  it('draws cancel as unmark', () => {
    expect(previewKind('cancel')).toBe('unmark');
    expect(previewKind('seal')).toBe('seal');
  });
});
