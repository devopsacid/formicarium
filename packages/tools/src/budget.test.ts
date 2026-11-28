import { describe, expect, it } from 'vitest';
import { DATA_FILES, type DataFiles, type SpeciesDef, type Tuning } from '@formicarium/data';
import { budgetCommand, computeBudget, formatBudget, livingScenarioIds } from './budget.ts';

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const edit = (f: (t: Tuning, s: SpeciesDef) => void): DataFiles => {
  const tuning = clone(DATA_FILES.tuning);
  const sp = clone(DATA_FILES.species[0] as SpeciesDef);
  f(tuning, sp);
  return { ...DATA_FILES, tuning, species: [sp] };
};
const mg = (ug: number): number => ug / 1000;
/** The numbers file loads (k = 1): the shipped data carries sugar k = 2 and prey k = 3 (M1.9). */
const REF = edit((t) => {
  t.colony.loadMultiplier.sugarRatio = 1;
  t.colony.loadMultiplier.preyRatio = 1;
});
/** `edit` on top of the k = 1 loads, for the tests that break the economy on purpose. */
const editRef = (f: (t: Tuning, s: SpeciesDef) => void): DataFiles =>
  edit((t, sp) => {
    t.colony.loadMultiplier.sugarRatio = 1;
    t.colony.loadMultiplier.preyRatio = 1;
    f(t, sp);
  });

describe('fm budget: demand per game day against docs/design/m1-colony-numbers.md N5.3 and ADR-008 a.4', () => {
  const r = computeBudget(REF, 'm1-colony');
  const row = (n: number) => r.rows.find((x) => x.workers === n)!;

  it('lists the living scenarios only', () => {
    expect(livingScenarioIds(DATA_FILES)).toEqual([
      'm1-colony',
      'm1-colony-lean',
      'm1-sugar-cut',
      'm1-protein-cut',
      'm1-queen-removed',
      'bench-20k-living',
    ]);
  });

  it('checks every living scenario but the bench one by default', () => {
    const out = budgetCommand([]);
    expect(out.lines.join('\n')).toContain('m1-queen-removed');
    expect(out.lines.join('\n')).not.toContain('bench-20k-living');
  });

  it('eggs laid per game day follow the laying rule x 365/Y (N5.3: 65 at 100 workers, 534 at 1,000)', () => {
    expect(row(100).eggsPerGameDay).toBeCloseTo(65.2, 0);
    expect(row(1000).eggsPerGameDay).toBeCloseTo(534.5, 0);
  });

  it('sugar and prey demand are within 10 % of the N5.3 table at 100 and 1,000 workers', () => {
    expect(mg(row(100).sugarUgPerGameDay)).toBeGreaterThan(5.35 * 0.9);
    expect(mg(row(100).sugarUgPerGameDay)).toBeLessThan(5.35 * 1.1);
    expect(mg(row(1000).sugarUgPerGameDay)).toBeGreaterThan(49.2 * 0.9);
    expect(mg(row(1000).sugarUgPerGameDay)).toBeLessThan(49.2 * 1.1);
    expect(mg(row(100).preyUgPerGameDay)).toBeGreaterThan(3.63 * 0.9);
    expect(mg(row(100).preyUgPerGameDay)).toBeLessThan(3.63 * 1.1);
    expect(mg(row(1000).preyUgPerGameDay)).toBeGreaterThan(29.8 * 0.9);
    expect(mg(row(1000).preyUgPerGameDay)).toBeLessThan(29.8 * 1.1);
  });

  it('a trip at the shipped geometry (piles 35-65 cm out, M1.9) is shorter than the 200 s of N5.1', () => {
    expect(r.sugar.tripSeconds).toBeGreaterThan(100);
    expect(r.sugar.tripSeconds).toBeLessThan(200);
    expect(r.sugar.tripsPerForagerPerGameDay).toBeGreaterThan(3.5);
    expect(r.sugar.tripsPerForagerPerGameDay).toBeLessThan(8);
  });

  it('needs fewer foragers than the 23 % of N5.3 at 1,000 workers (nearer piles) and 26 % are available (ADR-008 a.4)', () => {
    expect(row(1000).neededShare).toBeGreaterThan(0.1);
    expect(row(1000).neededShare).toBeLessThan(0.23);
    expect(row(1000).availableShare).toBeGreaterThan(0.24);
    expect(row(1000).availableShare).toBeLessThan(0.28);
  });

  it('reports k = 1 for both nutrients on the reference loads, and k = 2 and 3 on the shipped data', () => {
    expect(r.sugar.k).toBe(1);
    expect(r.prey.k).toBe(1);
    expect(r.sugar.loadUg).toBe(100);
    const shipped = computeBudget(DATA_FILES, 'm1-colony');
    expect(shipped.sugar.k).toBe(2);
    expect(shipped.prey.k).toBe(3);
    expect(shipped.sugar.loadUg).toBe(200);
    expect(shipped.prey.loadUg).toBe(300);
    expect(shipped.ok).toBe(true);
  });

  it('the default living scenarios pass; colonies below 300 workers are reported but not gated', () => {
    expect(r.ok).toBe(true);
    expect(computeBudget(DATA_FILES, 'm1-colony-lean').ok).toBe(true);
    expect(row(10).gated).toBe(false);
    expect(row(10).neededShare).toBeGreaterThan(0.15); // N5.3: 39 % at 200 s trips
    expect(row(100).gated).toBe(false);
    expect(row(300).gated).toBe(true);
  });

  it('the literal x120 on every load needs 120 times fewer trips and breaks the trail (N5.2)', () => {
    const files = edit((t) => {
      for (const k of Object.keys(
        t.colony.loadMultiplier,
      ) as (keyof Tuning['colony']['loadMultiplier'])[])
        t.colony.loadMultiplier[k] = 120;
    });
    const x = computeBudget(files, 'm1-colony');
    expect(x.sugar.k).toBe(120);
    const a = r.rows.find((y) => y.workers === 1000)!;
    const b = x.rows.find((y) => y.workers === 1000)!;
    expect(a.sugarTrips / b.sugarTrips).toBeCloseTo(120, 3);
    expect(b.foragersNeeded).toBeLessThan(10);
  });
});

describe('fm budget fails when the forager share needed exceeds the share available', () => {
  it('slow walkers cannot make the trips', () => {
    const files = editRef((_t, s) => {
      s.castes.worker.speedCmS = 0.5;
    });
    const x = computeBudget(files, 'm1-colony');
    expect(x.ok).toBe(false);
    expect(x.rows.filter((y) => y.gated && !y.ok).length).toBeGreaterThan(0);
  });
  it('a late forager age leaves too few eligible workers', () => {
    const files = editRef((_t, s) => {
      s.castes.worker.forageBiasStartRealDays = 200;
    });
    expect(computeBudget(files, 'm1-colony').ok).toBe(false);
  });
  it('small loads (the real load, k = 1, of a small crop) raise the need', () => {
    const files = editRef((_t, s) => {
      s.castes.worker.sugarLoadUgSugar = 10;
      s.castes.worker.preyLoadUgPrey = 10;
    });
    expect(computeBudget(files, 'm1-colony').ok).toBe(false);
  });
});

describe('fm budget command', () => {
  it('prints a table and exits 0 for the shipped data', () => {
    const out = budgetCommand([]);
    expect(out.code).toBe(0);
    const text = out.lines.join('\n');
    expect(text).toContain('m1-colony');
    expect(text).toContain('k=2');
    expect(text).toContain('workers');
  });
  it('exits 1 when a scenario fails and 2 for an unknown or toy scenario', () => {
    const bad = editRef((_t, s) => {
      s.castes.worker.speedCmS = 0.5;
    });
    expect(budgetCommand([], bad).code).toBe(1);
    expect(budgetCommand(['nope']).code).toBe(2);
    expect(budgetCommand(['trail-toy']).code).toBe(2);
    expect(budgetCommand(['m1-colony']).code).toBe(0);
  });
  it('formatBudget lists the rows', () => {
    const text = formatBudget(computeBudget(DATA_FILES, 'm1-colony'));
    expect(text).toMatch(/1000\s/);
  });
});
