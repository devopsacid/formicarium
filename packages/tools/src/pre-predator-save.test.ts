/**
 * ADR-015 section 6.5: a save written before the predator bump (protocol 8, input log 5, snapshot
 * layout 5, no world flags) must still load on every later build, continue with predators off and
 * reach the same hash. The file was recorded on main before PRED-P landed; do not regenerate it.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { hex16 } from '@formicarium/sim';
import { loadSaveFile } from './load.ts';

vi.setConfig({ testTimeout: 120_000 });

const dir = new URL('../fixtures/saves/', import.meta.url);
const meta = JSON.parse(
  readFileSync(new URL('env-garden-pre-predators.fmsave.json', dir), 'utf8'),
) as {
  scenario: string;
  seed: number;
  tick: number;
  hash: string;
  continueTicks: number;
  finalHash: string;
};
const file = new Uint8Array(readFileSync(new URL('env-garden-pre-predators.fmsave', dir)));

describe('pre-predator save (env-garden)', () => {
  it('loads and continues to the sidecar hash', () => {
    const loaded = loadSaveFile(file);
    expect(loaded.header).toMatchObject({ id: meta.scenario, seed: meta.seed, tick: meta.tick });
    expect(loaded.header.protocolVersion).toBe(8);
    expect(hex16(loaded.header.hashA, loaded.header.hashB)).toBe(meta.hash);
    loaded.colony.sim.run(meta.continueTicks);
    const l = loaded.colony.sim.hash();
    expect(hex16(l[0] as number, l[1] as number)).toBe(meta.finalHash);
  });
});
