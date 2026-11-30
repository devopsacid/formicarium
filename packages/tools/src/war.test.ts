import { describe, expect, it } from 'vitest';
import { getScenario } from '@formicarium/data';
import { main } from './cli.ts';
import {
  finishWar,
  gateFor,
  gatesFor,
  mirrorScenario,
  quantile,
  runWarSeed,
  summariseWar,
  wilson,
  type WarSeedResult,
} from './war.ts';

const row = (seed: number, winner: number, alive: number[], start = [20, 20]): WarSeedResult => ({
  seed,
  winner,
  reason: winner === 255 ? 3 : 1,
  endTick: 1000 + seed,
  firstContactTick: 100,
  start,
  alive,
  deaths: [1, 2],
  kills: [2, 1],
  corpses: [0, 1],
});

const ended = (seed: number, reason: number, winner = 0): WarSeedResult => ({
  ...row(seed, winner, [5, 5]),
  reason,
  endTick: 3000,
  firstContactTick: 1000,
});

describe('fm war end reasons and decisive gates', () => {
  it('counts the end reasons and the decisive share', () => {
    const rows = [ended(1, 1), ended(2, 2), ended(3, 2, 1), ended(4, 3)];
    const s = summariseWar('war-symmetric-watch', rows);
    expect(s.reasons).toEqual({ elimination: 1, raidedOut: 2, timeout: 1 });
    expect(s.decisiveShare).toBeCloseTo(0.75, 5);
  });

  it('gates the decisive share, the battle length and the raid mix of a symmetric scenario', () => {
    const fair = (k: number, reason: number): WarSeedResult => ended(k + 1, reason, k % 2);
    const good = Array.from({ length: 10 }, (_, k) => fair(k, k < 7 ? (k % 2 ? 1 : 2) : 3));
    const gates = gatesFor(summariseWar('war-symmetric-watch', good));
    expect(gates.map((g) => g.ok)).toEqual([true, true, true, true]);
    const slow = Array.from({ length: 10 }, (_, k) => fair(k, 3));
    const bad = gatesFor(summariseWar('war-symmetric-watch', slow));
    expect(bad.filter((g) => !g.ok).length).toBeGreaterThanOrEqual(2);
    expect(gatesFor(summariseWar('war-duel', good))).toEqual([]);
    expect(finishWar({ scenario: 'war-symmetric-watch', seeds: 10, gate: true }, slow).code).toBe(
      1,
    );
  });
});

describe('fm war --mirror', () => {
  it('swaps the places of the nests and runs the same map', () => {
    const base = getScenario('war-symmetric-watch');
    const m = mirrorScenario(base);
    expect(base.entrances.map((e) => e.colony)).toEqual([0, 1]);
    expect(m.entrances.map((e) => e.colony)).toEqual([0, 1]);
    expect(m.entrances.map((e) => e.xCm)).toEqual(base.entrances.map((e) => e.xCm).reverse());
    const a = runWarSeed('war-duel', 4, 300, undefined, true);
    expect(runWarSeed('war-duel', 4, 300, undefined, true)).toEqual(a);
    expect(a.start).toEqual([20, 20]);
  });
});

describe('fm war statistics', () => {
  it('wilson interval and quantile', () => {
    const [lo, hi] = wilson(5, 10);
    expect(lo).toBeCloseTo(0.237, 2);
    expect(hi).toBeCloseTo(0.763, 2);
    expect(wilson(0, 0)).toEqual([0, 1]);
    expect(quantile([5, 1, 3], 0.5)).toBe(3);
  });

  it('summarises win rates, draws and the square-law ratio', () => {
    const rows = [
      row(1, 0, [14, 0], [20, 10]),
      row(2, 0, [17, 0], [20, 10]),
      row(3, 255, [5, 5], [20, 10]),
    ];
    const s = summariseWar('war-arena-2to1', rows);
    expect(s.wins).toEqual([2, 0, 1]);
    expect(s.draws).toBe(1);
    expect(s.decisive).toBe(2);
    expect(s.squareLaw?.larger).toBe(0);
    expect(s.squareLaw?.predicted).toBeCloseTo(Math.sqrt(300), 5);
    expect(s.squareLaw?.medianSurvivors).toBe(14);
  });

  it('gates fairness on decisive win share and the number of decisive seeds', () => {
    const fair = Array.from({ length: 10 }, (_, k) => row(k + 1, k % 2, [5, 5]));
    expect(gateFor(summariseWar('war-symmetric-watch', fair))?.ok).toBe(true);
    const biased = Array.from({ length: 10 }, (_, k) => row(k + 1, 0, [5, 5]));
    expect(gateFor(summariseWar('war-symmetric-watch', biased))?.ok).toBe(false);
    const draws = Array.from({ length: 10 }, (_, k) => row(k + 1, 255, [5, 5]));
    expect(gateFor(summariseWar('war-symmetric-watch', draws))?.ok).toBe(false);
    expect(gateFor(summariseWar('war-duel', fair))).toBeNull();
  });
});

describe('fm war run', () => {
  it('a seed is reproducible and refuses a scenario with a player colony', () => {
    const a = runWarSeed('war-duel', 3, 1500);
    expect(runWarSeed('war-duel', 3, 1500)).toEqual(a);
    expect(() => runWarSeed('war-symmetric', 1)).toThrow(/player/);
  }, 60_000);

  it('the CLI prints the table for one seed and exits 0 without --gate', async () => {
    let out = '';
    const code = await main(['war', 'war-duel', '--seeds', '1'], {
      out: (t) => void (out += t),
      err: () => {},
    });
    expect(code).toBe(0);
    expect(out).toContain('fm war war-duel: 1 seeds');
  }, 120_000);
});
