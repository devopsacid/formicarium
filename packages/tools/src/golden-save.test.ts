/**
 * Golden save (ADR-007 section 7): a committed `.fmsave` of `m2-nest`, and the hash it must reach
 * after 600 more ticks. If the sim, the data, a section or the save format changes on purpose,
 * regenerate with `pnpm golden:update` and review the hash change. The browser legs (load the same
 * file, continue, compare with the sidecar) read the same sidecar.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { hex16 } from '@formicarium/sim';
import { loadSaveFile } from './load.ts';
import { saveCommand } from './save.ts';

vi.setConfig({ testTimeout: 120_000 });

const dir = new URL('../fixtures/golden/', import.meta.url);
const meta = JSON.parse(readFileSync(new URL('m2-nest.fmsave.json', dir), 'utf8')) as {
  scenario: string;
  seed: number;
  tick: number;
  hash: string;
  continueTicks: number;
  finalHash: string;
};
const file = new Uint8Array(readFileSync(new URL('m2-nest.fmsave', dir)));

describe('golden save (m2-nest)', () => {
  it('the committed file loads, continues for the sidecar ticks and reaches the sidecar hash', () => {
    const loaded = loadSaveFile(file);
    expect(loaded.header).toMatchObject({ id: meta.scenario, seed: meta.seed, tick: meta.tick });
    expect(hex16(loaded.header.hashA, loaded.header.hashB)).toBe(meta.hash);
    loaded.colony.sim.run(meta.continueTicks);
    const l = loaded.colony.sim.hash();
    expect(hex16(l[0] as number, l[1] as number)).toBe(meta.finalHash);
  });

  it('saving the same run again gives the same state hash and the same continued hash', () => {
    const r = saveCommand({
      scenario: meta.scenario,
      seed: meta.seed,
      ticks: meta.tick,
      script: [],
      continueTicks: meta.continueTicks,
    });
    expect(r.sidecar).toMatchObject({
      tick: meta.tick,
      hash: meta.hash,
      finalHash: meta.finalHash,
    });
  });
});
