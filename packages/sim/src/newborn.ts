/**
 * Adult worker initialisation shared by the founder loader (scenario.ts) and eclosion in place
 * (brood.ts, ADR-008 c.4): lifespan jitter, size, crop, reserve and the individual thresholds,
 * all from the `SPAWN` draws keyed by the birth tick and the entity id.
 */
import { rand, systemKey, SystemId } from './rng.ts';
import type { RuntimeColonyTuning } from './runtime/colony-tuning.ts';
import type { RuntimeSpecies } from './runtime/species.ts';
import { sizeTenthMm, type AntColumns } from './store.ts';

/**
 * Set the adult worker columns of slot `i`. `cols.birthTick[i]` must already hold the birth tick
 * (a founder's modular `-age`, or the eclosion tick); `cropNg` is the starting crop. The reserve
 * starts full.
 */
export function initAdultWorker(
  cols: AntColumns,
  i: number,
  sp: RuntimeSpecies,
  ct: Pick<RuntimeColonyTuning, 'thresholdBaseQ8' | 'thresholdIndividualSpreadQ8'>,
  seed: number,
  id: number,
  cropNg: number,
): void {
  const spawnKey = systemKey(SystemId.SPAWN, 0);
  const birth = cols.birthTick[i] as number;
  const j = sp.worker.lifespanJitterQ8;
  const off = (rand(seed, spawnKey, birth, id, 0) % (2 * j + 1)) - j;
  cols.lifespanTicks[i] = Math.floor((sp.worker.lifespanPotentialTicks * (256 + off)) / 256);
  cols.size[i] = sizeTenthMm(sp.worker.size005Mm);
  cols.crop[i] = cropNg;
  cols.reserve[i] = sp.worker.reserveCapNg;
  const spread = ct.thresholdIndividualSpreadQ8;
  for (let t = 0; t < 8; t++) {
    const o = (rand(seed, spawnKey, birth, id, 8 + t) % (2 * spread + 1)) - spread;
    const th = ct.thresholdBaseQ8 + o;
    cols.thresholds[i * 8 + t] = th < 1 ? 1 : th > 255 ? 255 : th;
  }
}

/**
 * `spawnArgs[q * 4]` role of an egg laid by a queen (ADR-008 c.3). The founder roles 1-5 are
 * private to the loader; `spawnArgs[q * 4 + 1]` carries the laying tick.
 */
export const SPAWN_ROLE_LAID_EGG = 6;
