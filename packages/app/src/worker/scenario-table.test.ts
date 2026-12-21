import {
  ALL_SCENARIOS,
  BIOMES,
  ENV_SCENARIOS,
  LIVING_SCENARIOS,
  NEST_SCENARIOS,
  SCENARIOS,
  WAR_SCENARIOS,
} from '@formicarium/data';
import { describe, expect, it } from 'vitest';
import {
  FALLBACK_CAPACITY,
  ENV_SCENARIOS_ENABLED,
  ENV_SCENARIO_TABLE,
  KNOWN_SCENARIOS,
  LIVING_SCENARIOS_ENABLED,
  LIVING_SCENARIO_TABLE,
  MAX_CAPACITY,
  NEST_SCENARIOS_ENABLED,
  NEST_SCENARIO_TABLE,
  SCENARIO_TABLE,
  WAR_SCENARIOS_ENABLED,
  TUTORIAL_SCENARIOS,
  WAR_SCENARIO_TABLE,
  capacityFor,
  predatorsSwitchOf,
} from '../client/scenario-table.ts';

describe('scenario table (main thread copy of data facts)', () => {
  it('matches the data package: same ids in the same order, same capacities', () => {
    expect(SCENARIO_TABLE.map((s) => s.id)).toEqual(SCENARIOS.map((s) => s.id));
    for (const s of SCENARIOS) {
      expect(SCENARIO_TABLE.find((t) => t.id === s.id)?.capacity, s.id).toBe(s.capacityAnts);
    }
    expect(KNOWN_SCENARIOS).toEqual([
      ...SCENARIOS.map((s) => s.id),
      ...(LIVING_SCENARIOS_ENABLED ? LIVING_SCENARIOS.map((s) => s.id) : []),
      ...WAR_SCENARIO_TABLE.filter((s) => s.app).map((s) => s.id),
      ...NEST_SCENARIO_TABLE.filter((s) => s.app).map((s) => s.id),
      ...ENV_SCENARIO_TABLE.filter((s) => s.app).map((s) => s.id),
      ...TUTORIAL_SCENARIOS,
    ]);
  });

  it('knows the living scenarios of the data package and offers them once enabled', () => {
    expect(LIVING_SCENARIO_TABLE.map((s) => s.id)).toEqual(LIVING_SCENARIOS.map((s) => s.id));
    for (const s of LIVING_SCENARIOS) {
      expect(LIVING_SCENARIO_TABLE.find((t) => t.id === s.id)?.capacity, s.id).toBe(s.capacityAnts);
      expect(KNOWN_SCENARIOS.includes(s.id)).toBe(LIVING_SCENARIOS_ENABLED);
      expect(capacityFor(s.id, undefined)).toBe(s.capacityAnts);
    }
    expect([...SCENARIO_TABLE, ...LIVING_SCENARIO_TABLE].map((s) => s.id)).toEqual(
      ALL_SCENARIOS.filter((s) => s.war === undefined).map((s) => s.id),
    );
    // war scenarios have their own table, checked against the data right below
    expect(ALL_SCENARIOS.filter((s) => s.war !== undefined).map((s) => s.id)).toEqual(
      WAR_SCENARIO_TABLE.map((s) => s.id),
    );
  });

  it('matches the war scenarios of the data package: capacity, colonies and who plays', () => {
    expect(WAR_SCENARIO_TABLE.map((s) => s.id)).toEqual(WAR_SCENARIOS.map((s) => s.id));
    for (const s of WAR_SCENARIOS) {
      const row = WAR_SCENARIO_TABLE.find((t) => t.id === s.id);
      expect(row?.capacity, s.id).toBe(s.capacityAnts);
      expect(row?.colonyCount, s.id).toBe(s.colonyCount);
      expect(row?.observer, s.id).toBe(!(s.war?.control ?? []).includes('player'));
    }
  });

  it('offers the app war scenarios and not the tools-only ones', () => {
    for (const s of WAR_SCENARIO_TABLE) {
      expect(capacityFor(s.id, undefined)).toBe(s.capacity);
      expect(KNOWN_SCENARIOS.includes(s.id)).toBe(
        (WAR_SCENARIOS_ENABLED && s.app) || TUTORIAL_SCENARIOS.includes(s.id),
      );
    }
    expect(WAR_SCENARIO_TABLE.filter((s) => s.observer).map((s) => s.id)).toEqual([
      'war-symmetric-watch',
      'war-outnumbered-watch',
      'war-pavement-watch',
      'war-duel',
      'war-arena-2to1',
      'war-bench-10k',
    ]);
    expect(WAR_SCENARIO_TABLE.find((s) => s.id === 'tutorial-duel')?.observer).toBe(false);
  });

  it('matches the nest scenarios of the data package and offers the app ones', () => {
    expect(NEST_SCENARIO_TABLE.map((s) => s.id)).toEqual(NEST_SCENARIOS.map((s) => s.id));
    for (const s of NEST_SCENARIOS) {
      expect(NEST_SCENARIO_TABLE.find((t) => t.id === s.id)?.capacity, s.id).toBe(s.capacityAnts);
      expect(capacityFor(s.id, undefined)).toBe(s.capacityAnts);
    }
    for (const t of NEST_SCENARIO_TABLE)
      expect(KNOWN_SCENARIOS.includes(t.id)).toBe(NEST_SCENARIOS_ENABLED && t.app);
  });

  it('matches the environment scenarios of the data package and offers the four playable ones', () => {
    expect(ENV_SCENARIO_TABLE.map((s) => s.id)).toEqual(ENV_SCENARIOS.map((s) => s.id));
    for (const s of ENV_SCENARIOS) {
      const row = ENV_SCENARIO_TABLE.find((t) => t.id === s.id);
      expect(row?.capacity, s.id).toBe(s.capacityAnts);
      expect(row?.biome, s.id).toBe(s.biome);
      expect(capacityFor(s.id, undefined)).toBe(s.capacityAnts);
      expect(KNOWN_SCENARIOS.includes(s.id)).toBe(ENV_SCENARIOS_ENABLED && row?.app === true);
    }
    expect(ENV_SCENARIO_TABLE.filter((s) => s.app).map((s) => s.id)).toEqual([
      'env-garden',
      'env-forest',
      'env-steppe',
      'env-urban',
    ]);
    for (const b of BIOMES) expect(b.status).toBe('playable');
  });

  it('gives each scenario the switch the data says (predatorsSwitch, absent = hidden)', () => {
    // PRED-S adds the field to the data; until then the data package has no scenario with it
    const withField = ENV_SCENARIOS.some((s) => 'predatorsSwitch' in s);
    for (const s of ALL_SCENARIOS) {
      const dataSwitch = (s as { predatorsSwitch?: string }).predatorsSwitch ?? 'hidden';
      if (!withField && dataSwitch === 'hidden' && predatorsSwitchOf(s.id) !== 'hidden') continue;
      expect(predatorsSwitchOf(s.id), s.id).toBe(dataSwitch);
    }
  });

  it('keeps the owner decision on the switch: on in the four environments, hidden elsewhere', () => {
    for (const id of ['env-garden', 'env-forest', 'env-steppe', 'env-urban'])
      expect(predatorsSwitchOf(id), id).toBe('on');
    for (const id of ['trail-toy', 'tutorial-meadow', 'm1-colony', 'm2-nest', 'war-duel'])
      expect(predatorsSwitchOf(id), id).toBe('hidden');
    for (const s of ENV_SCENARIO_TABLE.filter((x) => !x.app))
      expect(predatorsSwitchOf(s.id)).toBe('hidden');
    expect(predatorsSwitchOf('stub:predators')).toBe('on');
    expect(predatorsSwitchOf('stub:500')).toBe('hidden');
  });

  it('uses the scenario capacity, grows it for more requested ants, and caps it', () => {
    const own = SCENARIOS[0]?.capacityAnts as number;
    const id = SCENARIOS[0]?.id as string;
    expect(capacityFor(id, undefined)).toBe(own);
    expect(capacityFor(id, 10)).toBe(own);
    expect(capacityFor(id, own * 2)).toBe(Math.min(MAX_CAPACITY, own * 2 * 1.25));
    expect(capacityFor(id, 60_000)).toBe(MAX_CAPACITY);
    expect(capacityFor('stub:5000', undefined)).toBe(FALLBACK_CAPACITY);
  });
});
