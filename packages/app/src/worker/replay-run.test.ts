import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { runReplay } from './replay-run.ts';

vi.setConfig({ testTimeout: 120_000 });

const dir = new URL('../../../tools/fixtures/golden/', import.meta.url);
const golden = new Uint8Array(readFileSync(new URL('trail-toy.flg', dir)));
const meta = JSON.parse(readFileSync(new URL('trail-toy.flg.json', dir), 'utf8')) as {
  finalHash: string;
  ticks: number;
};

describe('runReplay', () => {
  it('replays the committed golden log from its header alone to the committed hash', () => {
    let t = 0;
    const r = runReplay(golden, () => (t += 5));
    expect(r).toMatchObject({
      ok: true,
      checkpointsChecked: meta.ticks / 100 + 1,
      endTick: meta.ticks,
      finalHash: meta.finalHash,
      scenario: 'trail-toy',
      seed: 7,
    });
    expect(r.elapsedMs).toBeGreaterThan(0);
  });

  it('reports the first diverging tick of a tampered log', () => {
    const bad = golden.slice();
    bad[bad.length - 3] = (bad[bad.length - 3] ?? 0) ^ 0xff; // end record hash
    const r = runReplay(bad, () => 0);
    expect(r.ok).toBe(false);
    expect(r.divergedAtTick).toBe(meta.ticks);
  });

  it('reports an unreadable log instead of throwing', () => {
    const r = runReplay(new Uint8Array(64), () => 0);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/magic/);
  });
});
