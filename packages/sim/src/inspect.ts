/**
 * Inspect words (ADR-008 section i.5): the sim side of the `inspect` message. `readInspect`
 * fills the `InspectWord` vector of one entity, read-only, no allocation. Units are those of the
 * columns: crop, reserve, carried and protein in ng, positions in pu, ages in ticks.
 *
 * - Workers and the queen report their crop and reserve with the capacities of the species data;
 *   a larva reports its sugar crop against `larvaSugarPerWorkerNg`.
 * - Brood fields are `broodStage`, `broodProgress` (Q16), `broodFed` and the protein need of a
 *   larva (`proteinPerWorkerNg`; 0 for the other stages, and the queen's field is her buffer).
 * - `thetaInd` is the individual thresholds column; `thetaEff` is the allocation's effective
 *   threshold once `book.allocation` is wired, else the same as `thetaInd`.
 */
import { INSPECT_WORDS, InspectWord } from '@formicarium/protocol';
import type { Colony } from './scenario.ts';
import { Flag, Kind, idIndex } from './store.ts';

const ALIVE_MASK = Flag.ALIVE;

export function readInspect(c: Colony, id: number, out: Int32Array): boolean {
  const ants = c.sim.world.ants;
  if (id === 0 || !ants.isAlive(id)) return false;
  const i = idIndex(id);
  if (i >= ants.hwm || ((ants.cols.flags[i] as number) & ALIVE_MASK) === 0) return false;
  const cols = ants.cols;
  for (let k = 0; k < INSPECT_WORDS; k++) out[k] = 0;
  const kind = cols.kind[i] as number;
  const tick = c.sim.nextTick;
  out[InspectWord.KIND] = kind;
  out[InspectWord.CASTE] = cols.caste[i] as number;
  out[InspectWord.COLONY] = cols.colony[i] as number;
  out[InspectWord.LAYER] = cols.layer[i] as number;
  out[InspectWord.POS_X] = cols.posX[i] as number;
  out[InspectWord.POS_Y] = cols.posY[i] as number;
  out[InspectWord.TASK] = cols.task[i] as number;
  out[InspectWord.TASK_STATE] = cols.taskState[i] as number;
  out[InspectWord.AGE_TICKS] = (tick - (cols.birthTick[i] as number)) >>> 0;
  out[InspectWord.LIFESPAN_TICKS] = cols.lifespanTicks[i] as number;
  out[InspectWord.CROP] = cols.crop[i] as number;
  out[InspectWord.RESERVE] = cols.reserve[i] as number;
  out[InspectWord.CARRIED_TYPE] = cols.carriedType[i] as number;
  out[InspectWord.CARRIED_AMOUNT] = cols.carriedAmount[i] as number;
  out[InspectWord.DESTINED_CASTE] = cols.destinedCaste[i] as number;
  out[InspectWord.DEATH_CAUSE] = cols.deathCause[i] as number;
  const rt = c.runtime;
  const sp = rt?.species[rt.scenario.speciesIndex];
  if (rt !== null && sp !== undefined) {
    if (kind === Kind.WORKER) {
      out[InspectWord.CROP_CAP] = sp.worker.cropCapNg;
      out[InspectWord.RESERVE_CAP] = sp.worker.reserveCapNg;
    } else if (kind === Kind.QUEEN) {
      out[InspectWord.CROP_CAP] = rt.tuning.colony.queenCropCapNg;
      out[InspectWord.RESERVE_CAP] = rt.tuning.colony.queenReserveCapNg;
    } else if (kind === Kind.BROOD) {
      out[InspectWord.CROP_CAP] = sp.brood.larvaSugarPerWorkerNg;
    }
  }
  if (kind === Kind.BROOD || kind === Kind.QUEEN) {
    out[InspectWord.BROOD_FED] = cols.broodFed[i] as number;
    if (kind === Kind.BROOD) {
      out[InspectWord.BROOD_STAGE] = cols.broodStage[i] as number;
      out[InspectWord.BROOD_PROGRESS_Q16] = cols.broodProgress[i] as number;
      if (cols.broodStage[i] === 1 && sp !== undefined)
        out[InspectWord.BROOD_NEED] = sp.brood.proteinPerWorkerNg;
    }
  }
  const alloc = c.living?.book.allocation ?? null;
  for (let t = 0; t < 8; t++) {
    const th = cols.thresholds[i * 8 + t] as number;
    out[InspectWord.THETA_IND_FIRST + t] = th;
    out[InspectWord.THETA_EFF_FIRST + t] =
      alloc !== null && kind === Kind.WORKER ? alloc.theta(i, t, tick) : th;
  }
  return true;
}
