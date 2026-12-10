import { describe, expect, it, vi } from 'vitest';
import { formatDiseaseBands, runD3 } from './disease-bands.ts';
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
