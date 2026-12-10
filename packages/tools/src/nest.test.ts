/** `fm nest-rain`: the per-seed measurement and the F12, F12b and A3 judgement. */
import { describe, expect, it } from 'vitest';
import {
  buildNestRainReport,
  formatNestRain,
  measureNestSeed,
  nestRainCommand,
  type NestSeed,
} from './nest.ts';
import { main } from './cli.ts';

const seed = (n: number, o: Partial<NestSeed> = {}): NestSeed => ({
  seed: n,
  days: 28,
  alive: true,
  workers: 500,
  queens: 1,
  fallen: 0,
  collapses: 0,
  buriedAdults: 0,
  buriedBrood: 0,
  redug: 0,
  cutoffDays: 0,
  cutoffMaxDays: 0,
  ...o,
});
const run = (f: (n: number) => Partial<NestSeed>, count = 20): NestSeed[] =>
  Array.from({ length: count }, (_, k) => seed(k + 1, f(k + 1)));
const o = { scenario: 'm2-nest', seeds: 20, days: 28, gate: true };

describe('fm nest-rain gates', () => {
  it('passes a clean run and reports A3 as info', () => {
    const { code, report } = buildNestRainReport(
      o,
      run(() => ({})),
    );
    expect(code).toBe(0);
    expect(report.gates.map((g) => [g.id, g.pass])).toEqual([
      ['F12', true],
      ['F12b', true],
      ['A3', null],
    ]);
  });

  it('F12: 0 buried in 18 of 20 and at most 5 anywhere', () => {
    const two = run((n) => (n <= 2 ? { buriedAdults: 3 } : {}));
    expect(buildNestRainReport(o, two).code).toBe(0);
    const three = run((n) => (n <= 3 ? { buriedAdults: 1 } : {}));
    expect(buildNestRainReport(o, three).code).toBe(1);
    const six = run((n) => (n === 1 ? { buriedAdults: 6 } : {}));
    expect(buildNestRainReport(o, six).code).toBe(1);
  });

  it('F12b: alive in 19 of 20; a gate only with --gate', () => {
    const one = run((n) => (n === 1 ? { alive: false } : {}));
    expect(buildNestRainReport(o, one).code).toBe(0);
    const two = run((n) => (n <= 2 ? { alive: false } : {}));
    expect(buildNestRainReport(o, two).code).toBe(1);
    expect(buildNestRainReport({ ...o, gate: false }, two).code).toBe(0);
  });

  it('A3 never fails the run', () => {
    const cut = run(() => ({ cutoffDays: 2, cutoffMaxDays: 1 }));
    const r = buildNestRainReport(o, cut);
    expect(r.code).toBe(0);
    expect(formatNestRain(r.report)).toContain('longest span 1 gd');
  });
});

describe('fm nest-rain measurement', () => {
  it('measures one seed of m2-nest for a few game days', () => {
    const m = measureNestSeed('m2-nest', 1, 3);
    expect(m.days).toBe(3);
    expect(m.queens).toBe(1);
    expect(m.fallen).toBe(0);
    expect(m.buriedAdults).toBe(0);
    expect(m.cutoffMaxDays).toBeLessThanOrEqual(m.cutoffDays);
  }, 60_000);

  it('is a CLI command and reports the table', async () => {
    const out: string[] = [];
    const code = await main(['nest-rain', 'm2-nest', '--seeds', '1', '--days', '2'], {
      out: (s: string) => out.push(s),
      err: (s: string) => out.push(s),
    });
    expect(code).toBe(0);
    const text = out.join('');
    expect(text).toContain('nest-rain m2-nest: 1 seeds, 2 game days');
    expect(text).toContain('F12b');
    expect(
      nestRainCommand({ scenario: 'm2-nest', seeds: 1, days: 1 }).report.measures,
    ).toHaveLength(1);
  }, 120_000);
});
