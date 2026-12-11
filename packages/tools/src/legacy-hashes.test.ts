/**
 * ADR-012 section 6.2: the legacy hashes stay pinned through the whole ENV milestone. The values
 * are written here as literals (not read from the sidecars), so a regenerated sidecar cannot hide
 * a move. Only `env-*` scenarios may move; a change here is a bug of the terrain lane.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { hex16 } from '@formicarium/sim';
import { buildScenario, parseScript, runCommand } from './run.ts';
import { saveCommand } from './save.ts';

vi.setConfig({ testTimeout: 240_000 });

describe('legacy hashes (ADR-012 6.2)', () => {
  it('trail-toy seed 7, 3000 ticks', () => {
    const r = runCommand({
      scenario: 'trail-toy',
      seed: 7,
      ticks: 3000,
      antCount: 300,
      capacity: 1024,
      script: parseScript(
        JSON.parse(
          readFileSync(
            new URL('../fixtures/golden/trail-toy.script.json', import.meta.url),
            'utf8',
          ),
        ),
      ),
    });
    expect(r.lines.at(-1)).toBe('end 3000 cfcf824cd9eee1f0');
  });

  it('war-duel seed 7, 6000 ticks', () => {
    const r = runCommand({
      scenario: 'war-duel',
      seed: 7,
      ticks: 6000,
      antCount: 40,
      capacity: 128,
      script: [],
    });
    expect(r.lines.at(-1)).toBe('end 6000 e7cb84d54d7172a1');
  });

  it('m1-colony seed 3, 3000 ticks', () => {
    const sim = buildScenario({ scenario: 'm1-colony', seed: 3, script: [] });
    sim.run(3000);
    const h = sim.hash();
    expect(hex16(h[0] as number, h[1] as number)).toBe('f04fd50efbf24d3e');
  });

  it('m2-nest save at tick 1200 and the continued hash after 600 more ticks', () => {
    const r = saveCommand({
      scenario: 'm2-nest',
      seed: 7,
      ticks: 1200,
      script: [],
      continueTicks: 600,
    });
    expect(r.sidecar).toMatchObject({ hash: 'f5f58ad588508c68', finalHash: 'eb1d6661ad7a9fc3' });
  });
});
