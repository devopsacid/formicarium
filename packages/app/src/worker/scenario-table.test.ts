import { ALL_SCENARIOS, LIVING_SCENARIOS, SCENARIOS } from '@formicarium/data';
import { describe, expect, it } from 'vitest';
import {
  FALLBACK_CAPACITY,
  KNOWN_SCENARIOS,
  LIVING_SCENARIOS_ENABLED,
  LIVING_SCENARIO_TABLE,
  MAX_CAPACITY,
  SCENARIO_TABLE,
  capacityFor,
} from '../client/scenario-table.ts';

describe('scenario table (main thread copy of data facts)', () => {
  it('matches the data package: same ids in the same order, same capacities', () => {
    expect(SCENARIO_TABLE.map((s) => s.id)).toEqual(SCENARIOS.map((s) => s.id));
    for (const s of SCENARIOS) {
      expect(SCENARIO_TABLE.find((t) => t.id === s.id)?.capacity, s.id).toBe(s.capacityAnts);
    }
    expect(KNOWN_SCENARIOS).toEqual(SCENARIOS.map((s) => s.id));
  });

  it('knows the living scenarios of the data package, but does not offer them yet', () => {
    expect(LIVING_SCENARIO_TABLE.map((s) => s.id)).toEqual(LIVING_SCENARIOS.map((s) => s.id));
    for (const s of LIVING_SCENARIOS) {
      expect(LIVING_SCENARIO_TABLE.find((t) => t.id === s.id)?.capacity, s.id).toBe(s.capacityAnts);
      expect(KNOWN_SCENARIOS.includes(s.id)).toBe(LIVING_SCENARIOS_ENABLED);
      expect(capacityFor(s.id, undefined)).toBe(s.capacityAnts);
    }
    expect([...SCENARIO_TABLE, ...LIVING_SCENARIO_TABLE].map((s) => s.id)).toEqual(
      // war scenarios get their own table (ADR-011 section 6, lane WAR-C2)
      ALL_SCENARIOS.filter((s) => s.war === undefined).map((s) => s.id),
    );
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
