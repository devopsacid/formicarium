import { getScenario, LIVING_SCENARIOS } from '@formicarium/data';
import { describe, expect, it } from 'vitest';
import { loadDefaultRuntime } from './runtime/index.ts';
import { EventKind } from './runtime/scenario.ts';

/** ADR-008 section k: the exit-test scenarios are `m1-colony` plus one event (or the bench size). */
describe('exit scenarios (ADR-008 k)', () => {
  const base = getScenario('m1-colony');
  const cuts: [string, 'sugar' | 'prey' | 'queen'][] = [
    ['m1-sugar-cut', 'sugar'],
    ['m1-protein-cut', 'prey'],
    ['m1-queen-removed', 'queen'],
  ];

  it('lists them after the two colony scenarios', () => {
    expect(LIVING_SCENARIOS.map((s) => s.id)).toEqual([
      'm1-colony',
      'm1-colony-lean',
      'm1-sugar-cut',
      'm1-protein-cut',
      'm1-queen-removed',
      'bench-20k-living',
    ]);
  });

  for (const [id, what] of cuts) {
    it(`${id}: the m1-colony world with one event at 1,000 workers`, () => {
      const s = getScenario(id);
      const { events, ...rest } = s;
      const { events: _none, ...baseRest } = base;
      void _none;
      expect(rest).toEqual({ ...baseRest, id });
      expect(events).toHaveLength(1);
      const rt = loadDefaultRuntime(id).scenario.events[0]!;
      expect(rt.whenWorkersAtLeast).toBe(1000);
      expect(rt.atTick).toBe(-1);
      if (what === 'queen') expect(rt.kind).toBe(EventKind.REMOVE_QUEEN);
      else {
        expect(rt.kind).toBe(EventKind.CUT_NUTRIENT);
        expect(rt.nutrient).toBe(what === 'sugar' ? 0 : 1);
      }
    });
  }

  it('bench-20k-living: 20,000 adults, brood about 1.3 per worker, capacity 65,536', () => {
    const s = getScenario('bench-20k-living');
    expect(s.colonyModel).toBe('living');
    expect(s.capacityAnts).toBe(65_536);
    const f = s.founders!;
    expect(f.workerCount).toBe(20_000);
    const brood = f.eggCount + f.larvaCount + f.pupaCount;
    expect(brood / f.workerCount).toBeGreaterThan(1.2);
    expect(brood / f.workerCount).toBeLessThan(1.4);
    expect(f.queenCount + f.workerCount + brood).toBeLessThanOrEqual(s.capacityAnts);
    expect(s.events ?? []).toHaveLength(0);
  });
});
