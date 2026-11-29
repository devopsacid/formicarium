import { describe, expect, it } from 'vitest';
import { AutosaveClock } from './autosave-clock.ts';
import { loadParamRejected, loadSearch, parseLoadParam, withoutLoad } from './load-param.ts';

describe('load parameter', () => {
  it('accepts slot ids and the hand-over key only', () => {
    expect(parseLoadParam('?load=quick')).toBe('quick');
    expect(parseLoadParam('?load=slot-8')).toBe('slot-8');
    expect(parseLoadParam('?load=pending-load')).toBe('pending-load');
    expect(parseLoadParam('?load=slot-9')).toBeNull();
    expect(parseLoadParam('?load=../x')).toBeNull();
    expect(parseLoadParam('')).toBeNull();
    expect(loadParamRejected('?load=evil')).toBe(true);
    expect(loadParamRejected('?load=quick')).toBe(false);
    expect(loadParamRejected('')).toBe(false);
  });

  it('builds the load URL keeping the bridge mode and dropping world parameters', () => {
    expect(loadSearch('?scenario=stub:5&seed=3&bridge=copy', 'slot-1')).toBe(
      '?bridge=copy&load=slot-1',
    );
  });

  it('strips load so that a new world is not shadowed', () => {
    expect(withoutLoad('?load=quick&seed=2')).toBe('?seed=2');
    expect(withoutLoad('?load=quick')).toBe('');
  });
});

describe('AutosaveClock', () => {
  it('fires after the interval of unpaused time and not while paused', () => {
    const c = new AutosaveClock(5 * 60_000, 60_000);
    for (let i = 0; i < 299; i++) expect(c.advance(1000, true)).toBe(false);
    expect(c.advance(1000, false)).toBe(false); // paused: nothing counts
    expect(c.sinceSaveMs).toBe(299_000);
    expect(c.advance(1000, true)).toBe(true);
    c.reset();
    expect(c.sinceSaveMs).toBe(0);
    expect(c.advance(1000, true)).toBe(false);
  });

  it('counts a sleeping tab for at most one step', () => {
    const c = new AutosaveClock(10_000, 2000);
    expect(c.advance(3_600_000, true)).toBe(false);
    expect(c.sinceSaveMs).toBe(2000);
  });
});
