/** `fm nest`: the year bands F7 to F16, the conservation identity and the save-continue gate over a year. */
import { describe, expect, it } from 'vitest';
import {
  YEAR_BANDS,
  buildYearReport,
  formatYear,
  measureYearSeed,
  type YearSeed,
} from './nest-year.ts';
import { main } from './cli.ts';

/** A seed in the middle of every band. */
const good = (n: number, o: Partial<YearSeed> = {}): YearSeed => ({
  seed: n,
  days: 28,
  alive: true,
  workers: 1800,
  queens: 1,
  fallen: 0,
  collapses: 0,
  buriedAdults: 0,
  buriedBrood: 0,
  redug: 0,
  cutoffDays: 0,
  cutoffMaxDays: 0,
  values: { F7: 1800, F8: 1500, F9: 45, F10: 0.7, F13: 0, F14: 5, F15: 100, F16: 0 },
  advisory: { A1: 0.9, A2: 0.5 },
  conserved: true,
  saveContinue: true,
  ...o,
});
const run = (f: (n: number) => Partial<YearSeed>, count = 20): YearSeed[] =>
  Array.from({ length: count }, (_, k) => good(k + 1, f(k + 1)));
const withValue = (id: string, v: number): Partial<YearSeed> => ({
  values: { ...good(1).values, [id]: v },
});
const o = { scenario: 'm2-nest', seeds: 20, days: 28, gate: true };

describe('fm nest bands', () => {
  it('has the rows F7 to F16 of the numbers file (F11 is the rain-collapse test)', () => {
    expect(YEAR_BANDS.map((b) => b.id)).toEqual([
      'F7',
      'F8',
      'F9',
      'F10',
      'F13',
      'F14',
      'F15',
      'F16',
    ]);
    const f7 = YEAR_BANDS.find((b) => b.id === 'F7');
    expect([f7?.lo, f7?.hi, f7?.wideLo, f7?.wideHi]).toEqual([1300, 2300, 800, 3000]);
  });

  it('passes a seed set in the middle of every band', () => {
    const { code, report } = buildYearReport(
      o,
      run(() => ({})),
    );
    expect(code).toBe(0);
    expect(report.gates.every((g) => g.pass !== false)).toBe(true);
  });

  it('F7: the median out of the band fails with --gate only', () => {
    const high = run(() => withValue('F7', 2600));
    expect(buildYearReport(o, high).code).toBe(1);
    expect(buildYearReport({ ...o, gate: false }, high).code).toBe(0);
  });

  it('F8: 18 of 20 seeds must be inside the wide band', () => {
    const two = run((n) => (n <= 2 ? withValue('F8', 4000) : {}));
    expect(buildYearReport(o, two).code).toBe(0);
    const three = run((n) => (n <= 3 ? withValue('F8', 4000) : {}));
    expect(buildYearReport(o, three).code).toBe(1);
  });

  it('F10 conservation is exact in every seed', () => {
    const bad = run((n) => (n === 5 ? { conserved: false } : {}));
    const r = buildYearReport(o, bad);
    expect(r.code).toBe(1);
    expect(r.report.gates.find((g) => g.id === 'F10c')?.pass).toBe(false);
  });

  it('judges the rain gates F12 and F12b on the same seeds', () => {
    const r = buildYearReport(
      o,
      run((n) => (n <= 3 ? { buriedAdults: 1 } : {})),
    );
    expect(r.code).toBe(1);
    expect(r.report.gates.find((g) => g.id === 'F12')?.pass).toBe(false);
  });

  it('the save-continue gate fails on one divergent seed and ignores seeds that did not run it', () => {
    const bad = run((n) => (n === 2 ? { saveContinue: false } : {}));
    expect(buildYearReport(o, bad).code).toBe(1);
    const none = run(() => ({ saveContinue: null }));
    const r = buildYearReport(o, none);
    expect(r.code).toBe(0);
    expect(r.report.gates.find((g) => g.id === 'SC')?.pass).toBeNull();
  });

  it('reports collapses and re-digs per seed', () => {
    const text = formatYear(
      buildYearReport(
        o,
        run((n) => ({ fallen: n, redug: n - 1 })),
      ).report,
    );
    expect(text).toContain('re-dug');
    expect(text).toContain('F7');
    expect(text).toContain('A1');
  });
});

describe('fm nest measurement', () => {
  it('measures one seed for two game days', () => {
    const m = measureYearSeed('m2-nest', 1, 2, { saveContinue: true });
    expect(m.days).toBe(2);
    expect(m.conserved).toBe(true);
    expect(m.saveContinue).toBe(true);
    expect(m.values['F8']).toBeGreaterThan(0);
    expect(m.values['F9']).toBeGreaterThan(0);
    expect(m.values['F7']).toBe(m.workers);
  }, 120_000);

  it('is a CLI command', async () => {
    const out: string[] = [];
    const code = await main(
      ['nest', 'm2-nest', '--seeds', '1', '--days', '2', '--save-seeds', '0'],
      {
        out: (s: string) => out.push(s),
        err: (s: string) => out.push(s),
      },
    );
    expect(code).toBe(0);
    expect(out.join('')).toContain('nest m2-nest: 1 seeds, 2 game days');
  }, 120_000);
});
