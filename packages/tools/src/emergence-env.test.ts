import { describe, expect, it, vi } from 'vitest';
import { envEmergenceScenario, formatEnvEmergence, runEnvEmergence } from './emergence-env.ts';

vi.setConfig({ testTimeout: 120_000 });

describe('emergence on garden terrain (report only)', () => {
  it('the scenario is the garden with two unequal piles and a small colony', () => {
    const s = envEmergenceScenario(600);
    expect(s.biome).toBe('garden');
    expect(s.piles).toHaveLength(2);
    expect(s.founders?.workerCount).toBe(600);
  });

  it('runs a terrain row and a flat control row per seed, deterministically, and reports', () => {
    const o = { seeds: 2, warmupTicks: 200, measureTicks: 200, workers: 300 };
    const a = runEnvEmergence(o);
    const b = runEnvEmergence(o);
    expect(a).toEqual(b);
    expect(a.terrain.seeds).toHaveLength(2);
    expect(a.flat.seeds).toHaveLength(2);
    const text = formatEnvEmergence(a);
    expect(text).toContain('garden terrain');
    expect(text).toContain('flat control');
    expect(text).toContain('REPORTED');
  });
});
