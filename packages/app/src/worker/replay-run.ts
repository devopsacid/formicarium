import type { ReplayReport } from '@formicarium/protocol';
import {
  DATA_HASH,
  InputLogError,
  createScenarioSim,
  readInputLog,
  replayLog,
} from '@formicarium/sim';

const hex8 = (v: number): string => (v >>> 0).toString(16).padStart(8, '0');

/**
 * Headless replay of an FLG1 log (M0 exit gate): rebuild the run from the log header, feed the
 * intents at their ticks as fast as the engine goes and compare every checkpoint and the end
 * hash. Runs in the worker; `now` is a monotonic ms clock (wall time stays out of `sim`).
 */
export function runReplay(bytes: Uint8Array, now: () => number): ReplayReport {
  const t0 = now();
  let scenario = '';
  let seed = 0;
  try {
    const header = readInputLog(bytes).header;
    scenario = header.scenario;
    seed = header.seed;
    if (header.dataHash !== DATA_HASH) {
      throw new InputLogError(
        `data hash mismatch: log has ${hex8(header.dataHash)}, this build has ${hex8(DATA_HASH)}`,
      );
    }
    if (scenario === '') throw new InputLogError('the log has no scenario id');
    const result = replayLog(
      bytes,
      (h) =>
        createScenarioSim({
          seed: h.seed,
          scenario: h.scenario,
          capacity: h.capacity,
          antCount: h.antCount,
        }).sim,
    );
    return {
      ok: result.ok,
      checkpointsChecked: result.checkpointsChecked,
      endTick: result.endTick,
      finalHash: result.finalHash,
      elapsedMs: now() - t0,
      scenario,
      seed,
      ...(result.divergedAtTick === undefined ? {} : { divergedAtTick: result.divergedAtTick }),
    };
  } catch (error) {
    return {
      ok: false,
      checkpointsChecked: 0,
      endTick: 0,
      finalHash: '',
      elapsedMs: now() - t0,
      scenario,
      seed,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
