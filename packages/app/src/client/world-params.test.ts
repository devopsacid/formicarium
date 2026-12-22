import { describe, expect, it } from 'vitest';
import {
  MAX_ANTS,
  DEFAULT_SCENARIO,
  debugRequested,
  parseWorldParams,
  worldSearch,
} from './world-params.ts';

import { KNOWN_SCENARIOS } from './scenario-table.ts';
describe('parseWorldParams', () => {
  it('defaults to the env-garden world with seed 1 and the scenario ant count', () => {
    expect(parseWorldParams('')).toEqual({
      scenario: DEFAULT_SCENARIO,
      seed: 1,
      antCount: undefined,
      replay: null,
      replayRejected: false,
      tutorial: null,
      unknownScenario: null,
      predators: true,
    });
    expect(DEFAULT_SCENARIO).toBe('env-garden');
    expect(KNOWN_SCENARIOS).toContain(DEFAULT_SCENARIO);
  });

  it('trail-toy stays selectable by its own parameter', () => {
    const p = parseWorldParams('?scenario=trail-toy');
    expect(p.scenario).toBe('trail-toy');
    expect(p.unknownScenario).toBeNull();
    expect(parseWorldParams('?scenario=env-forest').scenario).toBe('env-forest');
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
  it('accepts the living scenarios, and allows stub:v2 in stub builds', () => {
    expect(parseWorldParams('?scenario=m1-colony').unknownScenario).toBeNull();
    expect(parseWorldParams('?scenario=m1-colony').scenario).toBe('m1-colony');
    expect(parseWorldParams('?scenario=stub:v2', true).scenario).toBe('stub:v2');
    expect(parseWorldParams('?scenario=stub:v2', false).unknownScenario).toBe('stub:v2');
  });
  it('allows the scripted war stubs in stub builds only', () => {
    for (const id of ['stub:war', 'stub:war-watch', 'stub:war-draw']) {
      expect(parseWorldParams(`?scenario=${id}`, true).scenario).toBe(id);
      expect(parseWorldParams(`?scenario=${id}`, false).unknownScenario).toBe(id);
    }
  });
  it('allows the bench-20k-nest budget scenario in e2e builds only', () => {
    expect(parseWorldParams('?scenario=bench-20k-nest', true).scenario).toBe('bench-20k-nest');
    expect(parseWorldParams('?scenario=bench-20k-nest', false).unknownScenario).toBe(
      'bench-20k-nest',
    );
  });
  it('keeps stub:N selectable, also through ?dots=N', () => {
    expect(parseWorldParams('?scenario=stub:300').scenario).toBe('stub:300');
    expect(parseWorldParams('?dots=20000').scenario).toBe('stub:20000');
    expect(parseWorldParams('?dots=0').scenario).toBe(DEFAULT_SCENARIO);
  });
  it('treats ?ants=0 as the scenario default, like the form', () => {
    expect(parseWorldParams('?ants=0').antCount).toBeUndefined();
    expect(parseWorldParams('?ants=1').antCount).toBe(1);
  });
  it('reports an unknown scenario instead of silently starting the default', () => {
    expect(parseWorldParams('?scenario=nope').unknownScenario).toBe('nope');
    expect(parseWorldParams('?scenario=a b$').unknownScenario).toBe('a b$');
    expect(parseWorldParams('?scenario=' + 'x'.repeat(500)).unknownScenario).toHaveLength(60);
    expect(parseWorldParams('?scenario=two-sources').unknownScenario).toBeNull();
    expect(parseWorldParams('').unknownScenario).toBeNull();
    expect(parseWorldParams('?scenario=').unknownScenario).toBeNull();
  });
  it('knows stub scenarios only when the build has the stub', () => {
    expect(parseWorldParams('?scenario=stub:5', true).unknownScenario).toBeNull();
    expect(parseWorldParams('?scenario=stub:5', false).unknownScenario).toBe('stub:5');
    expect(parseWorldParams('?dots=50', false).scenario).toBe(DEFAULT_SCENARIO);
  });
  it('accepts only plain same-origin replay paths', () => {
    for (const bad of [
      '/a/../b.flg',
      '/..',
      '/a//b',
      '/./x',
      '/x?y',
      '/x%2e%2e/y',
      '/a\\b',
      'x.flg',
      '/',
    ]) {
      const r = parseWorldParams(`?replay=${encodeURIComponent(bad)}`);
      expect(r.replay, bad).toBeNull();
      expect(r.replayRejected, bad).toBe(true);
    }
    expect(parseWorldParams('?replay=/fixtures/golden.flg').replayRejected).toBe(false);
    expect(parseWorldParams('').replayRejected).toBe(false);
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

describe('debugRequested', () => {
  it('is true only for debug=1, and a new world keeps it', () => {
    expect(debugRequested('?debug=1')).toBe(true);
    expect(debugRequested('?scenario=trail-toy&debug=1')).toBe(true);
    expect(debugRequested('')).toBe(false);
    expect(debugRequested('?debug=0')).toBe(false);
    expect(debugRequested('?debug=true')).toBe(false);
    expect(worldSearch('?debug=1', { scenario: 'two-sources', seed: 3 })).toContain('debug=1');
  });
});

describe('tutorial parameter', () => {
  it('is accepted only with the chapter scenario', () => {
    expect(parseWorldParams('?scenario=tutorial-meadow&tutorial=meadow').tutorial).toEqual({
      chapter: 'meadow',
      step: null,
    });
    expect(parseWorldParams('?scenario=tutorial-meadow&tutorial=meadow&step=m3').tutorial).toEqual({
      chapter: 'meadow',
      step: 'm3',
    });
    expect(parseWorldParams('?scenario=tutorial-duel&tutorial=duel&step=d2&seed=4')).toMatchObject({
      tutorial: { chapter: 'duel', step: 'd2' },
      seed: 4,
    });
  });
  it('ignores other combinations and unknown values', () => {
    expect(parseWorldParams('?scenario=trail-toy&tutorial=meadow').tutorial).toBeNull();
    expect(parseWorldParams('?scenario=tutorial-duel&tutorial=meadow').tutorial).toBeNull();
    expect(parseWorldParams('?scenario=tutorial-meadow&tutorial=nope').tutorial).toBeNull();
    expect(parseWorldParams('?scenario=tutorial-meadow&tutorial=meadow&step=d1').tutorial).toEqual({
      chapter: 'meadow',
      step: null,
    });
    expect(parseWorldParams('?scenario=tutorial-meadow').tutorial).toBeNull();
  });
  it('accepts the tutorial scenarios in ?scenario=', () => {
    expect(parseWorldParams('?scenario=tutorial-duel').unknownScenario).toBeNull();
    expect(parseWorldParams('?scenario=tutorial-meadow').unknownScenario).toBeNull();
  });
  it('worldSearch drops tutorial and step, and adds them only for a tutorial choice', () => {
    const cur = '?scenario=tutorial-meadow&tutorial=meadow&step=m3&seed=1';
    expect(worldSearch(cur, { scenario: 'trail-toy', seed: 2 })).toBe('?scenario=trail-toy&seed=2');
    expect(
      worldSearch('?x=1', {
        scenario: 'tutorial-duel',
        seed: 3,
        tutorial: { chapter: 'duel', step: 'd1' },
      }),
    ).toBe('?x=1&scenario=tutorial-duel&seed=3&tutorial=duel&step=d1');
  });
});

describe('predators parameter (ADR-015 section 6.4)', () => {
  it('is on by default in the four environments and off elsewhere', () => {
    for (const id of ['env-garden', 'env-forest', 'env-steppe', 'env-urban'])
      expect(parseWorldParams(`?scenario=${id}`, true).predators, id).toBe(true);
    for (const id of ['trail-toy', 'two-sources', 'm1-colony', 'm2-nest', 'war-duel'])
      expect(parseWorldParams(`?scenario=${id}`, true).predators, id).toBe(false);
  });
  it('reads ?predators=0|1 for a world with the switch and drops it for the others', () => {
    expect(parseWorldParams('?scenario=env-forest&predators=0', true).predators).toBe(false);
    expect(parseWorldParams('?scenario=env-forest&predators=1', true).predators).toBe(true);
    expect(parseWorldParams('?scenario=env-forest&predators=yes', true).predators).toBe(true);
    expect(parseWorldParams('?scenario=trail-toy&predators=1', true).predators).toBe(false);
    expect(parseWorldParams('?scenario=m1-colony&predators=1', true).predators).toBe(false);
  });
  it('the paused predator stub is a known stub with the switch on', () => {
    const p = parseWorldParams('?scenario=stub:predators-paused', true);
    expect(p.scenario).toBe('stub:predators-paused');
    expect(p.predators).toBe(true);
  });
  it('the predator stub has the switch on', () => {
    expect(parseWorldParams('?scenario=stub:predators', true).scenario).toBe('stub:predators');
    expect(parseWorldParams('?scenario=stub:predators', true).predators).toBe(true);
    expect(parseWorldParams('?scenario=stub:predators', false).unknownScenario).toBe(
      'stub:predators',
    );
  });
  it('is forced off while no backend of this build has predators', () => {
    expect(parseWorldParams('?scenario=env-garden', false).predators).toBe(false);
    expect(parseWorldParams('?scenario=env-garden&predators=1', false).predators).toBe(false);
  });
  it('worldSearch writes predators for a world with the switch only', () => {
    const on = worldSearch('', { scenario: 'env-steppe', seed: 3, predators: true }, true);
    expect(new URLSearchParams(on).get('predators')).toBe('1');
    const off = worldSearch('', { scenario: 'env-steppe', seed: 3, predators: false }, true);
    expect(new URLSearchParams(off).get('predators')).toBe('0');
    const unset = worldSearch('', { scenario: 'env-steppe', seed: 3 }, true);
    expect(new URLSearchParams(unset).get('predators')).toBe('1');
    const toy = worldSearch(
      '?predators=1',
      { scenario: 'trail-toy', seed: 3, predators: true },
      true,
    );
    expect(new URLSearchParams(toy).has('predators')).toBe(false);
    const hidden = worldSearch('', { scenario: 'env-steppe', seed: 3, predators: true }, false);
    expect(new URLSearchParams(hidden).has('predators')).toBe(false);
  });
});
