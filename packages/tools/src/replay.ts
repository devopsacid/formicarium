/** `fm replay --base`: replay a log that restarts at a save (ADR-007 section 2.4). */
import { replayLog } from '@formicarium/sim';
import { SaveFormatError } from '@formicarium/protocol';
import { loadSaveFile } from './load.ts';
import type { ReplayOutcome } from './run.ts';

/**
 * Replay `log` from the state in `save`. The log must start at the save's tick with the save's
 * state hash (a log rebased at that save, or any log of the same run that starts there); otherwise
 * the replay fails and says so.
 */
export function replayWithBase(log: Uint8Array, save: Uint8Array): ReplayOutcome {
  try {
    const loaded = loadSaveFile(save);
    const colony = loaded.colony;
    const result = replayLog(log, () => ({
      sim: colony.sim,
      bounds: {
        widthPu: colony.tables.widthPu,
        heightPu: colony.tables.heightPu,
        colonyCount: colony.scenario.colonyCount,
      },
    }));
    if (result.ok)
      return {
        code: 0,
        lines: [
          `replay ok: ${result.checkpointsChecked} checkpoints, ${result.endTick} ticks, final hash ${result.finalHash}`,
        ],
      };
    const detail =
      result.reason ?? `expected ${result.expected ?? '?'}, got ${result.actual ?? '?'}`;
    return {
      code: 1,
      lines: [`replay FAILED at tick ${result.divergedAtTick ?? '?'}: ${detail}`],
    };
  } catch (error) {
    if (error instanceof SaveFormatError)
      return { code: 2, lines: [`cannot read the base save (${error.reason}): ${error.message}`] };
    if (error instanceof Error && error.name === 'InputLogError')
      return { code: 2, lines: [`cannot read log: ${error.message}`] };
    if (error instanceof Error && /startTick|log starts at/.test(error.message))
      return { code: 2, lines: [`cannot replay: ${error.message}`] };
    throw error;
  }
}
