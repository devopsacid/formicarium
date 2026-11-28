import { loadavg } from 'node:os';
import { describe, expect, it } from 'vitest';
import { formatTrophBench, runTrophBench } from './troph-bench.ts';

describe('trophallaxis cost harness', () => {
  it('runs a small colony and reports exchanges and a cost', () => {
    const r = runTrophBench({ workers: 1500, brood: 1900, ticks: 40, warmupTicks: 0 });
    expect(r.exchangesPerTick).toBeGreaterThan(0);
    expect(r.meanMs).toBeGreaterThanOrEqual(0);
    expect(formatTrophBench(r, '0')).toMatch(/1500 workers/);
  });

  // The 20,000-adult measurement: TROPH_BENCH=1 pnpm --filter @formicarium/tools exec vitest run troph-bench
  it.skipIf(process.env['TROPH_BENCH'] !== '1')(
    '20,000 living adults, cold and settled',
    () => {
      const load = loadavg()[0]?.toFixed(1) ?? '?';
      for (const warmup of [0, 600]) {
        const r = runTrophBench({
          workers: 20_000,
          brood: 26_000,
          ticks: 100,
          warmupTicks: warmup,
        });
        process.stdout.write(`warmup ${warmup}: ${formatTrophBench(r, load)}\n`);
      }
    },
    600_000,
  );
});
