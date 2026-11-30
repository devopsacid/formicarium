/**
 * The war words of the aggregate block (ADR-011 section 5.2, snapshot layout 5): the colony table
 * (words 512..639, 8 rows of 16) and the war header (640..655). Called from `writeAggregates` of a
 * war scenario; every other scenario leaves these words zero (`WAR_STATE` 0). Reads only hashed
 * war words and the colony stats, never an entity.
 */
import { Agg } from '@formicarium/protocol';
import type { ColonyStats } from '../world.ts';
import { WarCol, WarHeader } from './state.ts';
import type { WarHandles } from './install.ts';
import { WarControlCode } from './tasks.ts';

export function writeWarAggregates(
  war: WarHandles,
  stats: ColonyStats,
  out: Int32Array,
  offset: number,
): void {
  if (out.length < offset + Agg.WAR_MAX_TICK + 1) return; // a layout-4 buffer has no room
  for (let k = Agg.COLONY_TABLE_FIRST; k <= 655; k++) out[offset + k] = 0;
  const { state, rt } = war;
  for (let c = 0; c < war.colonyCount; c++) {
    const b = offset + Agg.COLONY_TABLE_FIRST + Agg.COLONY_ROW_WORDS * c;
    out[b] = state.get(c, WarCol.ALIVE);
    out[b + 1] = state.get(c, WarCol.INSIDE);
    out[b + 2] = state.get(c, WarCol.FIGHTING);
    out[b + 3] = state.get(c, WarCol.INJURED);
    out[b + 4] = state.get(c, WarCol.DEATHS);
    out[b + 5] = state.get(c, WarCol.KILLS);
    out[b + 6] = state.foodStore(c, stats);
    out[b + 7] = stats.foodDelivered[c] as number;
    out[b + 8] = state.get(c, WarCol.CORPSES_RETRIEVED);
    out[b + 9] = Math.floor((state.get(c, WarCol.RAID_PRESSURE) * 255) / rt.raid.breach);
    out[b + 10] = state.get(c, WarCol.NEST_STATE);
    out[b + 11] = rt.control[c] === WarControlCode.PLAYER ? 1 : 2;
    out[b + 12] = rt.profileIds[rt.colonyProfile[c] as number] as number;
    out[b + 13] = state.get(c, WarCol.START_ANTS);
  }
  const w = state.words;
  out[offset + Agg.WAR_STATE] = w[WarHeader.STATE] as number;
  out[offset + Agg.WAR_COLONY_COUNT] = war.colonyCount;
  out[offset + Agg.WAR_PLAYER_COLONY] = war.playerColony;
  out[offset + Agg.WAR_WINNER] = w[WarHeader.WINNER] as number;
  out[offset + Agg.WAR_END_REASON] = w[WarHeader.REASON] as number;
  out[offset + Agg.WAR_END_TICK] = w[WarHeader.END_TICK] as number;
  out[offset + Agg.WAR_MAX_TICK] = rt.outcome.maxTicks;
}
