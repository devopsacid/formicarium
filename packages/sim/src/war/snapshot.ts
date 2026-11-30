/**
 * Entity bits of a war (ADR-011 section 5.4): called by the worker after the toy snapshot loop
 * with the slot's `flags`, `visual` and `carried` columns. It only uses existing visual codes and
 * ORs the layout 5 flag bits; ants of a toy scenario are untouched (`c.war` is null).
 */
import {
  CarriedType,
  CorpseVisual,
  EntityFlag,
  KindCode,
  WorkerVisual,
  packVisual,
} from '@formicarium/protocol';
import { Flag, Kind } from '../store.ts';
import { Carried } from '../tasks.ts';
import type { Colony } from '../scenario.ts';
import { WarTask } from './tasks.ts';

const GUARD = packVisual(KindCode.WORKER, WorkerVisual.GUARD);
const CORPSE_FRESH = packVisual(KindCode.CORPSE, CorpseVisual.FRESH);
const CARRY_PREY = packVisual(KindCode.WORKER, WorkerVisual.CARRYING_PREY);
const CARRY_SUGAR = packVisual(KindCode.WORKER, WorkerVisual.CARRYING_SUGAR);

export function writeWarEntityBits(
  c: Colony,
  flags: Uint8Array,
  visual: Uint8Array,
  carried: Uint8Array,
  n: number,
): void {
  const war = c.war;
  if (war === null) return;
  const cols = c.sim.world.ants.cols;
  const holders = war.combat.core.holders;
  for (let i = 0; i < n; i++) {
    if (((cols.flags[i] as number) & Flag.ALIVE) === 0) continue;
    let f = flags[i] as number;
    carried[i] = 0;
    if (cols.kind[i] === Kind.CORPSE) {
      visual[i] = CORPSE_FRESH;
    } else {
      const t = cols.task[i];
      if (t === WarTask.RESPOND || t === WarTask.RAID) visual[i] = GUARD;
      else if (t === WarTask.CARRY) {
        if (cols.carriedType[i] === Carried.CORPSE) {
          visual[i] = CARRY_PREY;
          carried[i] = CarriedType.CORPSE;
        } else {
          visual[i] = CARRY_SUGAR;
          carried[i] = CarriedType.SUGAR_LOAD;
          f |= EntityFlag.CARRYING;
        }
      }
      if (t === WarTask.FIGHT || (holders[i] as number) > 0) f |= EntityFlag.FIGHTING;
      if (cols.injury[i] !== 0) f |= EntityFlag.INJURED;
    }
    flags[i] = f;
  }
}
