import { describe, expect, it } from 'vitest';
import { formatBench, runBench } from './bench.ts';

describe('bench', () => {
  it('reports mean, p95 and a per-phase breakdown per ant count', () => {
    const r = runBench({
      scenario: 'bench-20k',
      antCounts: [300, 600],
      warmupTicks: 100,
      measureTicks: 60,
    });
    expect(r.runs).toHaveLength(2);
    for (const run of r.runs) {
      expect(run.ticks).toBe(60);
      expect(run.meanMs).toBeGreaterThan(0);
      expect(run.p95Ms).toBeGreaterThanOrEqual(run.meanMs * 0.5);
      expect(run.maxMs).toBeGreaterThanOrEqual(run.p95Ms);
      const names = run.phases.map((p) => p.phase);
      expect(names).toEqual([
        'intents',
        'env',
        'fields',
        'sensing',
        'decision',
        'movement',
        'interactions',
        'physiology',
        'colony',
        'population',
        'commit',
        'publish',
      ]);
      const sum = run.phases.reduce((a, p) => a + p.meanMs, 0);
      expect(sum).toBeLessThanOrEqual(run.meanMs * 1.05);
      expect(run.phases.find((p) => p.phase === 'decision')!.meanMs).toBeGreaterThan(0);
    }
    const text = formatBench(r);
    expect(text).toMatch(/300 ants/);
    expect(text).toMatch(/decision/);
    expect(text).toMatch(/threshold/);
  });
});
