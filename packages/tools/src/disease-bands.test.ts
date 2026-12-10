import { describe, expect, it, vi } from 'vitest';
import { formatDiseaseBands, runD2, runD3 } from './disease-bands.ts';
import { main } from './cli.ts';

vi.setConfig({ testTimeout: 300_000 });

describe('D3: grooming pulse (numbers file 14.2), a short run of 4 seeds', () => {
  // the full 20-seed band is the CI gate `fm disease-bands --gate`; the order of the arms and the
  // size of the effect already show on a few seeds
  const r = runD3(4);
  it('arm B (no grooming at contacts) loses more of the exposed cohort than arm A, seed by seed', () => {
    expect(r.bGreater).toBe(4);
    expect(r.pooledRatio).toBeGreaterThanOrEqual(2);
  });
  it('prints the table with the band verdicts', () => {
    const text = formatDiseaseBands(r, null);
    expect(text).toContain('D3');
    expect(text).toContain('pooled B/A');
  });
});

describe('fm disease-bands', () => {
  it('is listed in the usage', () => {
    const err: string[] = [];
    const code = main(['bogus'], { out: () => undefined, err: (t) => err.push(t) });
    expect(code).not.toBe(0);
    expect(err.join('')).toContain('fm disease-bands');
  });
});

describe('D2: corpse room, arm A (numbers file 7.3, 15.4)', () => {
  const r = runD2(3);
  it('exposes a tenth of the room occupants and kills in most seeds', () => {
    expect(r.runs).toHaveLength(3);
    expect(r.share).toBeGreaterThanOrEqual(0.1);
    expect(r.withDeath).toBe(3);
    expect(r.pass).toBe(true);
  });
  it('prints the D2 table and the 4-10 expectation of D3b', () => {
    const text = formatDiseaseBands(runD3(1), { a: [1], b: [4], ratio: 4 }, r);
    expect(text).toContain('D2 PASS');
    expect(text).toContain('about 4-10');
  });
});
