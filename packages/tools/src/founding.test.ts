/** `fm founding`: the founding bands F1 to F6 on a few seeds, and the report. */
import { describe, expect, it } from 'vitest';
import {
  FOUNDING_BANDS,
  buildFoundingReport,
  foundingCommand,
  formatFounding,
  measureFoundingSeed,
} from './founding.ts';
import { main } from './cli.ts';

describe('fm founding', () => {
  it('measures one seed: sealed, first nanitic, open, reserves left', () => {
    const m = measureFoundingSeed('m2-founding', 1, 8);
    expect(m.state).toBe(5);
    expect(m.endedCause).toBeNull();
    const v = m.values;
    expect(v['F1']).toBe(1);
    expect(v['F2']).toBeGreaterThan(0.5);
    expect(v['F2']).toBeLessThan(0.65);
    expect(v['F3']).toBeGreaterThan(2.9);
    expect(v['F4']).toBe(10);
    // the band 10 to 13 of the gate: the CO2 slowdown of a sealed nest (M2-C) moved this seed from 12 to 10
    expect(v['F4a']).toBeGreaterThanOrEqual(10);
    expect(v['F4a']).toBeLessThanOrEqual(13);
    expect(v['F5']).toBeGreaterThan(3);
    expect(v['F6s']).toBeGreaterThan(0.1);
    expect(v['F6p']).toBeGreaterThan(0.1);
    expect(v['F6q']).toBe(0);
  }, 60_000);

  it('judges the bands over seeds and exits 1 with --gate when one fails', () => {
    const o = { scenario: 'm2-founding', seeds: 3, days: 8, gate: true };
    const { code, report } = foundingCommand(o);
    expect(report.rows.map((r) => r.band.id)).toEqual(FOUNDING_BANDS.map((b) => b.id));
    expect(code).toBe(0);
    const text = formatFounding(report);
    expect(text).toContain('F1');
    expect(text).toContain('founding m2-founding: 3 seeds');
    // a seed that never opened breaks F1 (two of three)
    const broken = report.seedMeasures.map((m, k) =>
      k === 0 ? m : { ...m, values: { ...m.values, F1: 0 } },
    );
    expect(buildFoundingReport(o, broken).code).toBe(1);
    expect(buildFoundingReport({ ...o, gate: false }, broken).code).toBe(0);
  }, 120_000);

  it('is a CLI command', async () => {
    const out: string[] = [];
    const code = await main(['founding', 'm2-founding', '--seeds', '1', '--days', '8'], {
      out: (s: string) => out.push(s),
      err: (s: string) => out.push(s),
    });
    expect(code).toBe(0);
    expect(out.join('')).toContain('F5');
  }, 60_000);
});
