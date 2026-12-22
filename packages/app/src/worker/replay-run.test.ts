import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { dataHashFor, InputLogWriter } from '@formicarium/sim';
import { MAX_REPLAY_BYTES, MAX_REPLAY_TICKS } from '../replay-limits.ts';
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

  it('refuses a log over the size limit without parsing it', () => {
    const r = runReplay(new Uint8Array(MAX_REPLAY_BYTES + 1), () => 0);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/replay limit/);
  });

  const logWith = (capacity: number, antCount: number, endTick: number): Uint8Array =>
    new InputLogWriter({
      seed: 1,
      dataHash: dataHashFor('trail-toy'),
      capacity,
      antCount,
      scenario: 'trail-toy',
    }).finishWithEnd(endTick, 0, 0);

  it('refuses a log that asks for an unreasonable capacity or ant count', () => {
    expect(runReplay(logWith(5_000_000, 10, 0), () => 0).error).toMatch(/capacity/);
    expect(runReplay(logWith(100, 200, 0), () => 0).error).toMatch(/capacity/);
  });

  it('refuses a log that runs past the tick limit', () => {
    const r = runReplay(logWith(1024, 10, MAX_REPLAY_TICKS + 1), () => 0);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/tick/);
  });
});

describe('runReplay with predators (ADR-015)', () => {
  const pred = new Uint8Array(readFileSync(new URL('env-predators.flg', dir)));
  const predMeta = JSON.parse(readFileSync(new URL('env-predators.flg.json', dir), 'utf8')) as {
    finalHash: string;
    ticks: number;
  };

  it('rebuilds the run with the flag from the log header and reaches the sidecar hash', () => {
    const r = runReplay(pred, () => 0);
    expect(r.error).toBeUndefined();
    expect(r).toMatchObject({
      ok: true,
      endTick: predMeta.ticks,
      finalHash: predMeta.finalHash,
      scenario: 'env-predators',
    });
  });

  it('a log without the flag in its header keeps replaying as a run without predators', () => {
    const r = runReplay(golden, () => 0);
    expect(r.ok).toBe(true);
    expect(r.finalHash).toBe(meta.finalHash);
  });
});
