import { describe, expect, it } from 'vitest';
import { NONE_OPEN, openIds, toClose, winner, type OpenSet } from './sheets.ts';

const only = (...ids: (keyof OpenSet)[]): OpenSet => ({
  ...NONE_OPEN,
  ...Object.fromEntries(ids.map((i) => [i, true])),
});

describe('exclusive sheets', () => {
  it('nothing open: no winner, nothing to close', () => {
    expect(winner(NONE_OPEN, NONE_OPEN)).toBeNull();
    expect(toClose(NONE_OPEN, null)).toEqual([]);
  });
  it('opening Colony, then War, leaves War only', () => {
    const a = only('colony');
    expect(winner(NONE_OPEN, a)).toBe('colony');
    const b = only('colony', 'war');
    expect(winner(a, b)).toBe('war');
    expect(toClose(b, 'war')).toEqual(['colony']);
  });
  it('the sheet that was already open stays when a stale one reappears', () => {
    expect(winner(only('menu'), only('menu'))).toBe('menu');
  });
  it('lists open ids in a stable order', () => {
    expect(openIds(only('war', 'menu'))).toEqual(['menu', 'war']);
  });
});
