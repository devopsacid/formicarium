/** `fm load`: open a `.fmsave`, rebuild its run, restore the state and continue it (ADR-007 section 4). */
import { SaveFormatError, WorldFlag, type SaveHeader } from '@formicarium/protocol';
import { restoreSave, type Colony, type RestoreResult } from '@formicarium/sim';
import { buildColony } from './run.ts';
import { hex, unpackSave } from './save.ts';

export interface LoadedSave {
  header: SaveHeader;
  colony: Colony;
  result: RestoreResult;
}

/** Build an empty run for the file's scenario and capacity (step 3), then read the state into it. */
export function loadSaveFile(file: Uint8Array): LoadedSave {
  const { header, body } = unpackSave(file);
  if (header.setupKind !== 0)
    throw new SaveFormatError('version', 'composed setups are not loadable by this build');
  let colony: Colony;
  try {
    colony = buildColony({
      seed: header.seed,
      scenario: header.id,
      capacity: header.capacity,
      antCount: header.antCount,
      predators: ((header.worldFlags ?? 0) & WorldFlag.PREDATORS) !== 0,
    });
  } catch (error) {
    throw new SaveFormatError(
      'corrupt',
      `cannot build scenario ${header.id}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (colony.sim.world.dataHash !== header.dataHash)
    throw new SaveFormatError('data_hash', 'saved by another data bundle');
  const result = restoreSave(colony, { body, hashA: header.hashA, hashB: header.hashB });
  return { header, colony, result };
}

export interface ContinueResult {
  /** 0 ok, 2 refused. */
  code: 0 | 2;
  lines: string[];
  /** The log of the loaded run continued through the extra ticks (FLG1), when it loaded. */
  log: Uint8Array | null;
}

/**
 * `fm load <file> --continue N`: load, run N more ticks and print each checkpoint hash and the
 * end hash (`tick <t> <hash16>` / `end <ticks> <hash16>`, the `fm run` format), so the output of an
 * uninterrupted run can be compared line by line from the save tick on.
 */
export function continueCommand(file: Uint8Array, ticks: number): ContinueResult {
  try {
    const { colony, header, result } = loadSaveFile(file);
    const lines = [
      `loaded ${header.id} seed ${header.seed} tick ${header.tick} hash ${hex(header.hashA)}${hex(header.hashB)}`,
    ];
    colony.sim.onCheckpoint = (t, a, b) => {
      lines.push(`tick ${t} ${hex(a)}${hex(b)}`);
      result.log.appendCheckpoint(t, a, b);
    };
    colony.sim.run(ticks);
    colony.sim.onCheckpoint = null;
    const lanes = colony.sim.hash();
    lines.push(`end ${colony.sim.nextTick} ${hex(lanes[0] as number)}${hex(lanes[1] as number)}`);
    const log = result.log.finishWithEnd(
      colony.sim.nextTick,
      lanes[0] as number,
      lanes[1] as number,
    );
    return { code: 0, lines, log };
  } catch (error) {
    if (error instanceof SaveFormatError)
      return { code: 2, lines: [`load refused (${error.reason}): ${error.message}`], log: null };
    throw error;
  }
}
