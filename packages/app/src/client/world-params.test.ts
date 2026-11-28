import { describe, expect, it } from 'vitest';
import { MAX_ANTS, DEFAULT_SCENARIO, parseWorldParams, worldSearch } from './world-params.ts';

describe('parseWorldParams', () => {
  it('defaults to the trail-toy scenario with seed 1 and the scenario ant count', () => {
    expect(parseWorldParams('')).toEqual({
      scenario: DEFAULT_SCENARIO,
      seed: 1,
      antCount: undefined,
      replay: null,
    });
    expect(DEFAULT_SCENARIO).toBe('trail-toy');
  });
  it('reads scenario, seed and ants', () => {
    expect(parseWorldParams('?scenario=two-sources&seed=42&ants=1500')).toMatchObject({
      scenario: 'two-sources',
      seed: 42,
      antCount: 1500,
    });
  });
  it('clamps and ignores garbage', () => {
    expect(parseWorldParams('?ants=99999').antCount).toBe(MAX_ANTS);
    expect(parseWorldParams('?ants=-5').antCount).toBeUndefined();
    expect(parseWorldParams('?ants=abc&seed=x').antCount).toBeUndefined();
    expect(parseWorldParams('?seed=-1').seed).toBe(1);
    expect(parseWorldParams('?seed=4294967296').seed).toBe(1);
    expect(parseWorldParams('?scenario=').scenario).toBe(DEFAULT_SCENARIO);
    expect(parseWorldParams('?scenario=a b$').scenario).toBe(DEFAULT_SCENARIO);
  });
  it('keeps stub:N selectable, also through ?dots=N', () => {
    expect(parseWorldParams('?scenario=stub:300').scenario).toBe('stub:300');
    expect(parseWorldParams('?dots=20000').scenario).toBe('stub:20000');
    expect(parseWorldParams('?dots=0').scenario).toBe(DEFAULT_SCENARIO);
  });
  it('reads a same-origin replay URL', () => {
    expect(parseWorldParams('?replay=/fixtures/golden.flg').replay).toBe('/fixtures/golden.flg');
    expect(parseWorldParams('?replay=https://evil.example/x.flg').replay).toBeNull();
    expect(parseWorldParams('?replay=//evil.example/x.flg').replay).toBeNull();
  });
});

describe('worldSearch', () => {
  it('builds a query string that parses back, keeping other parameters', () => {
    const search = worldSearch('?bridge=copy', { scenario: 'bench-20k', seed: 9, antCount: 20000 });
    const p = new URLSearchParams(search);
    expect(p.get('bridge')).toBe('copy');
    expect(parseWorldParams(search)).toMatchObject({
      scenario: 'bench-20k',
      seed: 9,
      antCount: 20000,
    });
  });
  it('drops the ant count when it is not set and removes stale dots and replay', () => {
    const search = worldSearch('?dots=5&ants=3&replay=/x', { scenario: 'trail-toy', seed: 1 });
    expect(new URLSearchParams(search).has('ants')).toBe(false);
    expect(new URLSearchParams(search).has('dots')).toBe(false);
    expect(new URLSearchParams(search).has('replay')).toBe(false);
  });
});
