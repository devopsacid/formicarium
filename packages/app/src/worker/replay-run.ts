import { WorldFlag, type ReplayReport } from '@formicarium/protocol';
import {
  dataHashFor,
  InputLogError,
  createScenarioSim,
  readInputLog,
  replayLog,
} from '@formicarium/sim';

import { MAX_REPLAY_BYTES, MAX_REPLAY_CAPACITY, MAX_REPLAY_TICKS } from '../replay-limits.ts';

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
    if (bytes.byteLength > MAX_REPLAY_BYTES) {
      throw new InputLogError(
        `log is ${bytes.byteLength} bytes; the replay limit is ${MAX_REPLAY_BYTES}`,
      );
    }
    const parsed = readInputLog(bytes);
    const header = parsed.header;
    scenario = header.scenario;
    seed = header.seed;
    if (header.capacity > MAX_REPLAY_CAPACITY || header.antCount > header.capacity) {
      throw new InputLogError(`unreasonable capacity ${header.capacity} or ant count`);
    }
    for (const r of parsed.records) {
      if (r.tick > MAX_REPLAY_TICKS) {
        throw new InputLogError(
          `log runs past tick ${r.tick}; the replay limit is ${MAX_REPLAY_TICKS}`,
        );
      }
    }
    if (scenario === '') throw new InputLogError('the log has no scenario id');
    // the flag of the run is in the log header (ADR-015 section 6.4); a log without it has none
    const predators = ((header.worldFlags ?? 0) & WorldFlag.PREDATORS) !== 0;
    const expected = dataHashFor(scenario, undefined, { predators });
    if (header.dataHash !== expected) {
      throw new InputLogError(
        `data hash mismatch: log has ${hex8(header.dataHash)}, this build has ${hex8(expected)}`,
      );
    }
    const result = replayLog(bytes, (h) => {
      const colony = createScenarioSim({
        seed: h.seed,
        scenario: h.scenario,
        capacity: h.capacity,
        antCount: h.antCount,
        ...(((h.worldFlags ?? 0) & WorldFlag.PREDATORS) !== 0 ? { predators: true } : {}),
      });
      return {
        sim: colony.sim,
        bounds: {
          widthPu: colony.tables.widthPu,
          heightPu: colony.tables.heightPu,
          colonyCount: colony.scenario.colonyCount,
          predators: colony.predators !== null,
        },
      };
    });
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
