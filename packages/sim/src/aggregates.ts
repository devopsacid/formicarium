/**
 * Aggregates for the host (ADR-004 section 6, words 0..199 are sim-owned). Layout version 1,
 * the same indices as protocol `Agg`:
 *
 *   0 ants alive          1 ants carrying        2 food delivered (cumulative, all colonies)
 *   3 food remaining      4 active field chunks  5 field deposits dropped (cumulative)
 *   6 spawns rejected     7 pile count           8..23 amount per pile (first 16 piles)
 *   24, 25 last checkpoint hash A and B          26 checkpoint tick (-1 = none yet)
 *
 * All Int32; instantaneous or cumulative, never per-tick deltas. Per-phase tick time is measured
 * by the host, not the sim. Words 27..199 are written as 0 (reserved).
 */
import { Agg } from '@formicarium/protocol';
import type { Colony } from './scenario.ts';
import { Carried } from './tasks.ts';
import { Flag } from './store.ts';

export function writeAggregates(c: Colony, out: Int32Array, offset = 0): void {
  const ants = c.sim.world.ants;
  const { flags, carriedType } = ants.cols;
  let carrying = 0;
  for (let i = 0, n = ants.hwm; i < n; i++) {
    if (((flags[i] as number) & Flag.ALIVE) !== 0 && carriedType[i] === Carried.FOOD) carrying++;
  }
  for (let k = 0; k < 200; k++) out[offset + k] = 0;
  out[offset + Agg.ANTS_ALIVE] = ants.liveCount;
  out[offset + Agg.ANTS_CARRYING] = carrying;
  out[offset + Agg.FOOD_DELIVERED] = c.stats.totalDelivered();
  out[offset + Agg.FOOD_REMAINING] = c.tables.foodRemaining();
  out[offset + Agg.ACTIVE_FIELD_CHUNKS] = c.fields.chunkCount;
  out[offset + Agg.FIELD_DEPOSITS_DROPPED] = c.fields.droppedDeposits;
  out[offset + Agg.SPAWNS_REJECTED] = ants.spawnsRejected;
  out[offset + Agg.PILE_COUNT] = c.tables.pileCount;
  const piles = Math.min(c.tables.pileCount, Agg.PILE_AMOUNT_LAST - Agg.PILE_AMOUNT_FIRST + 1);
  for (let p = 0; p < piles; p++)
    out[offset + Agg.PILE_AMOUNT_FIRST + p] = c.tables.pileAmount[p] as number;
  const last = c.sim.lastCheckpoint;
  out[offset + Agg.CHECKPOINT_HASH_A] = last.hashA | 0;
  out[offset + Agg.CHECKPOINT_HASH_B] = last.hashB | 0;
  out[offset + Agg.CHECKPOINT_TICK] = last.tick;
}
