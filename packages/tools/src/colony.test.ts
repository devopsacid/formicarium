import { describe, expect, it, vi } from 'vitest';
import {
  BANDS,
  earlyStarvationSurfaceShare,
  buildColonyReport,
  colonyCommand,
  formatColony,
  judge,
  measureSeed,
  impliedBurn,
  netIntakeRatio,
  PileTakeCounter,
  type Band,
} from './colony.ts';
import { WorldTables } from '@formicarium/sim';
import { main } from './cli.ts';

vi.setConfig({ testTimeout: 240_000 });

describe('judge (median in the band and at least 90 % of seeds in the wide band)', () => {
  const b: Band = { id: 'X', label: 'x', lo: 10, hi: 20, wideLo: 5, wideHi: 25 };
  it('passes with the median inside and 18 of 20 inside the wide band', () => {
    const v = [...Array<number>(18).fill(15), 30, 31];
    expect(judge(b, v).pass).toBe(true);
    expect(judge(b, v).inWide).toBe(18);
  });
  it('fails when the median is outside, or too few seeds are in the wide band', () => {
    expect(judge(b, Array<number>(20).fill(9)).pass).toBe(false);
    expect(judge(b, [...Array<number>(10).fill(15), ...Array<number>(10).fill(30)]).pass).toBe(
      false,
    );
  });
  it('skips seeds without a value and reports n/a when none has one', () => {
    expect(judge(b, [null, null]).pass).toBeNull();
    expect(judge(b, [15, null]).median).toBe(15);
  });
  it('a seed that never reached the milestone in a long enough run counts as a miss', () => {
    const r: Band = { id: 'R', label: 'r', lo: 10, hi: 20, wideLo: 5, wideHi: 25, reachByDays: 28 };
    const reached = Array<number>(14).fill(15);
    const nulls = Array<null>(6).fill(null);
    // 14 of 20 in the wide band: fails once the run is long enough to expect every seed there
    expect(judge(r, [...reached, ...nulls], 40).pass).toBe(false);
    expect(judge(r, [...reached, ...nulls], 40).n).toBe(20);
    // a short run cannot say: the nulls are just not measured
    expect(judge(r, [...reached, ...nulls], 10).pass).toBe(true);
    // 19 of 20 passes
    expect(judge(r, [...Array<number>(19).fill(15), null], 40).pass).toBe(true);
  });
  it('a band without a wide band judges the median only', () => {
    const one: Band = { id: 'Y', label: 'y', lo: 0, hi: 0 };
    expect(judge(one, [0, 0, 3]).pass).toBe(true);
  });
});

describe('the band table', () => {
  it('lists the ADR-008 k ids once each', () => {
    const ids = BANDS.map((x) => x.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ['B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'B10', 'S1', 'S3a', 'P1', 'Q1', 'Q4'])
      expect(ids).toContain(id);
  });
});

describe('the re-derived bands of the D2 revision', () => {
  const band = (id: string): Band => BANDS.find((x) => x.id === id) as Band;
  it('Q2 is at most 4.5 and Q3 is 0.8 to 0.95 of the peak', () => {
    expect(band('Q2').hi).toBe(4.5);
    expect(band('Q3').lo).toBe(0.8);
    expect(band('Q3').hi).toBe(0.95);
  });
  it('S2 reads the foragers or surface ants among the first 2 % of starvation deaths', () => {
    // 1,000 workers at the cut: the first 20 deaths. Cumulative counts per sample, cut at index 1
    const starve = [0, 0, 5, 12, 25, 300];
    const surface = [0, 0, 4, 9, 14, 100];
    // sample 4 is the first with 25 >= 20 deaths since the cut: 14 of 25 on the surface
    expect(earlyStarvationSurfaceShare(starve, surface, 1, 1000)).toBe(0.56);
    expect(earlyStarvationSurfaceShare([0, 0, 5], [0, 0, 5], 1, 1000)).toBeNull();
  });
});

describe('measureSeed on a short run of m1-colony', () => {
  const m = measureSeed('m1-colony', 1, 1);
  it('reads the panel numbers: workers, brood and stores at the end', () => {
    expect(m.workersEnd).toBeGreaterThan(0);
    expect(m.broodEnd).toBeGreaterThan(0);
    expect(m.values['B1']).toBeNull(); // 100 workers are not reached in a game day
  });
  it('is deterministic', () => {
    expect(measureSeed('m1-colony', 1, 1)).toEqual(m);
  });
});

describe('B rows of a cut run', () => {
  const o = { scenario: 'm1-protein-cut', seeds: 8, days: 32, gate: true };
  const measures = Array.from({ length: 8 }, (_, k) => ({
    seed: k + 1,
    workersEnd: 100,
    broodEnd: 100,
    // far outside every growth band: B4 would FAIL if it were judged
    values: { B4: 0.9, B1: 99, B10: 5 } as Record<string, number | null>,
  }));
  it('are information, not judged: a cut run reads them at the event only', () => {
    const { code, report } = buildColonyReport(o, measures);
    for (const id of ['B4', 'B1', 'B10']) {
      const row = report.rows.find((r) => r.band.id === id);
      expect(row?.judgement.pass, id).toBeNull();
    }
    expect(formatColony(report)).not.toMatch(/B4 .*FAIL/);
    expect(
      report.rows.filter((r) => r.band.id.startsWith('B') && r.judgement.pass === false),
    ).toEqual([]);
    void code;
  });
  it('are still judged in a growth run', () => {
    const { report } = buildColonyReport({ ...o, scenario: 'm1-colony' }, measures);
    expect(report.rows.find((r) => r.band.id === 'B4')?.judgement.pass).toBe(false);
  });
});

describe('buildColonyReport (what the parallel runner assembles)', () => {
  it('equals the sequential report whatever order the seeds arrive in', () => {
    const o = { scenario: 'm1-colony', seeds: 2, days: 1 };
    const seq = colonyCommand(o);
    const parts = [measureSeed('m1-colony', 2, 1), measureSeed('m1-colony', 1, 1)];
    expect(buildColonyReport(o, parts)).toEqual(seq);
  });
});

describe('fm colony', () => {
  it('prints one row per measurable band and exits 0', () => {
    const out = colonyCommand({ scenario: 'm1-colony', seeds: 1, days: 1 });
    expect(out.code).toBe(0);
    const text = formatColony(out.report);
    expect(text).toContain('colony m1-colony: 1 seeds, 1 game days');
    expect(text).toContain('B2');
    expect(text).toMatch(/n\/a/);
  });
  it('is wired into the CLI and refuses a toy scenario', () => {
    let out = '';
    let err = '';
    const io = { out: (t: string) => void (out += t), err: (t: string) => void (err += t) };
    expect(main(['colony', 'm1-colony', '--seeds', '1', '--days', '1'], io)).toBe(0);
    expect(out).toContain('colony m1-colony');
    expect(main(['colony', 'trail-toy', '--seeds', '1', '--days', '1'], io)).toBe(2);
    expect(err).toContain('living');
    expect(main(['colony'], io)).toBe(2);
  });
});

describe('B8 by net intake at the piles (D3.1)', () => {
  it('netIntakeRatio subtracts the growth of the holdings (intake alone gives 3.11)', () => {
    // 72 samples per game day; intake 140 / 45 mg per gd (ng cumulative), holdings +50 mg per gd (ug)
    const n = 400;
    const takenS = Array.from({ length: n }, (_, i) => (i * 140_000_000) / 72);
    const takenP = Array.from({ length: n }, (_, i) => (i * 45_000_000) / 72);
    const heldS = Array.from({ length: n }, (_, i) => (i * 50_000) / 72);
    const heldP = Array.from({ length: n }, () => 0);
    expect(netIntakeRatio(takenS, takenP, heldS, heldP, 300, 144)).toBeCloseTo(2.0, 3);
  });
  it('is null when the window starts before the run, or when the net prey is not positive', () => {
    const z = [0, 0, 0];
    expect(netIntakeRatio(z, z, z, z, 2, 144)).toBeNull();
    expect(netIntakeRatio([0, 5000, 9000], [0, 0, 0], z, z, 2, 1)).toBeNull();
  });
  it('B8 band is 1.8-2.8 with the wide band 1.5-3.3, and B8cum is an info row', () => {
    const b = BANDS.find((x) => x.id === 'B8') as Band;
    expect([b.lo, b.hi, b.wideLo, b.wideHi]).toEqual([1.8, 2.8, 1.5, 3.3]);
    const cum = BANDS.find((x) => x.id === 'B8cum') as Band;
    expect(cum.info).toBe(true);
  });
  it('S2 is an info row (report only, owner decision 2026-11-30) and never fails the gate', () => {
    const s2 = BANDS.find((x) => x.id === 'S2') as Band;
    expect(s2.info).toBe(true);
    expect(s2.group).toBe('sugar');
  });
  it('PileTakeCounter counts every ng that leaves a pile, renewal excluded', () => {
    const t = new WorldTables(100_000, 100_000, 2);
    t.addPile(0, 0, 0, 10, 1000, 255, { nutrient: 0, cap: 2000, renewQ8: 2560 }); // +100 per period
    t.addPile(0, 0, 0, 10, 500, 255, { nutrient: 1, cap: 500, renewQ8: 0 });
    t.addPile(0, 0, 0, 10, 2000, 255, { nutrient: 0, cap: 2000, renewQ8: 2560 }); // at the cap
    const c = new PileTakeCounter(t);
    // a renewal tick: the env phase renews, then a forager takes a load and another drinks
    c.before();
    t.renewPiles();
    t.takeFromPile(0, 300);
    t.takeFromPile(1, 120);
    t.takeFromPile(2, 40);
    c.after(10, false);
    expect(c.taken[0]).toBe(340);
    expect(c.taken[1]).toBe(120);
    // a tick that is not a renewal tick
    c.before();
    t.takeFromPile(0, 50);
    c.after(11, false);
    expect(c.taken[0]).toBe(390);
    // a tick on which an event zeroed a pile is skipped
    c.before();
    t.cutNutrient(0);
    c.after(12, true);
    expect(c.taken[0]).toBe(390);
    expect(c.taken[1]).toBe(120);
  });
});

describe('implied burn per worker (D3.1 side finding)', () => {
  it('is the net sugar intake minus the larval and queen shares, per mean worker and game day', () => {
    // 2 gd: net sugar 200,000 ug, 600 eclosions x 59.1 ug, queen 130 ug a day, 1,000 workers
    const burn = impliedBurn(200_000, 600, 1000, 2, 59.1, 130);
    expect(burn).toBeCloseTo((200_000 / 2 - (600 * 59.1) / 2 - 130) / 1000, 6);
    expect(impliedBurn(1, 1, 0, 2, 59.1, 130)).toBeNull();
  });
});
