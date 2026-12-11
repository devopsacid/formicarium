import { describe, expect, it } from 'vitest';
import { formatBench, runBench, runPair, type BenchRun } from './bench.ts';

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

  it('measures at reduced detail (10x) after a 1x warm-up and says so', () => {
    const r = runBench({
      scenario: 'bench-20k',
      antCounts: [300],
      warmupTicks: 50,
      measureTicks: 30,
      reducedDetail: true,
    });
    expect(r.runs[0]!.reducedDetail).toBe(true);
    expect(formatBench(r)).toMatch(/reduced detail \(10x\)/);
    const plain = runBench({
      scenario: 'bench-20k',
      antCounts: [300],
      warmupTicks: 50,
      measureTicks: 30,
    });
    expect(plain.runs[0]!.reducedDetail).toBe(false);
    expect(formatBench(plain)).not.toMatch(/reduced detail/);
  });

  it('a focus rectangle makes the rest far (fewer ants step)', () => {
    const run = (focus?: [number, number, number, number]) =>
      runBench({
        scenario: 'bench-20k',
        antCounts: [300],
        warmupTicks: 20,
        measureTicks: 10,
        reducedDetail: true,
        ...(focus === undefined ? {} : { focus }),
      }).runs[0]!;
    expect(run([0, 0, 0, 0]).focus).toEqual([0, 0, 0, 0]);
    expect(run().focus).toBeNull();
  });
});

describe('paired bench (ABBA)', () => {
  it('runs the two scenarios alternately and reports the median per-round delta', () => {
    const lines: string[] = [];
    const r = runPair(
      {
        baseline: 'trail-toy',
        variant: 'trail-toy',
        ants: 100,
        rounds: 3,
        warmupTicks: 20,
        measureTicks: 30,
        rain: false,
      },
      (l) => lines.push(l),
      // in process: the child-process default is what `fm bench-pair` uses
      (scenario, rain) =>
        runBench({ scenario, antCounts: [100], warmupTicks: 20, measureTicks: 30, rain })
          .runs[0] as BenchRun,
    );
    expect(r.rounds).toHaveLength(3);
    expect(lines).toHaveLength(3);
    const deltas = r.rounds.map((x) => x.deltaMs).sort((a, b) => a - b);
    expect(r.medianDeltaMs).toBe(deltas[1]);
    expect(r.worstVariantMs).toBeGreaterThan(0);
  });
  it('--rain forces the rain clock on for a scenario with a soil block and refuses one without', () => {
    expect(() =>
      runBench({
        scenario: 'trail-toy',
        antCounts: [50],
        warmupTicks: 1,
        measureTicks: 2,
        rain: true,
      }),
    ).toThrow(/soil block/);
    const r = runBench({
      scenario: 'env-garden',
      antCounts: [0],
      warmupTicks: 30,
      measureTicks: 60,
      rain: true,
    });
    expect(r.runs[0]?.ticks).toBe(60);
  });
});
