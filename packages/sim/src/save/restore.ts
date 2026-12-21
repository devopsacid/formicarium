/**
 * Load a save into a freshly built colony (ADR-007 section 4, steps 4 to 7): read every section in
 * tag order, rebuild what is derived, validate, compare the recomputed state hash with the one in
 * the header, restore the pending intents and continue the log. A failure throws a
 * `SaveFormatError` with the reason code; the colony is then unusable and the caller discards it.
 */
import {
  SaveFormatError,
  SaveTag,
  checkSaveWorldFlags,
  decodeLogHeader,
  parseSaveBody,
  type Intent,
} from '@formicarium/protocol';
import { InputLogError, InputLogWriter, decodeIntentRecords } from '../input-log.ts';
import { validateIntent } from '../validate-intent.ts';
import type { Colony } from '../scenario.ts';
import { validateState } from './validate-state.ts';
import { SaveReader } from './words.ts';

export interface RestoreInput {
  /** The uncompressed body (`SaveCapture.body`, or the inflated file body). */
  body: Uint8Array;
  /** The state hash the save claims for its tick. */
  hashA: number;
  hashB: number;
}

export interface RestoreResult {
  /** The state hash recomputed after loading (equals the input's). */
  hashA: number;
  hashB: number;
  /** The embedded log restarts at the save tick (it needs the save as its base). */
  rebased: boolean;
  /** The log of the loaded run: the saved prefix, to be continued by the host. */
  log: InputLogWriter;
  /** Intents that were still waiting at the save and are queued again. */
  pendingIntents: number;
}

/**
 * Rebuild everything the sections do not hold (ADR-007 section 2.2): the soil topology consumers
 * (tag boxes, and rooms, fields and climate where they exist) and the per-system caches that a
 * running sim would have filled before they are read.
 */
export function restoreDerived(colony: Colony): void {
  colony.nests.soil.restoreDerived();
  colony.tables.rebuildPileGrid();
  const living = colony.living;
  if (living !== null) {
    const w = colony.sim.world;
    const tick = colony.sim.nextTick;
    living.queen.restoreDerived(w, tick);
    colony.allocation?.restoreDerived(w.ants, tick);
  }
}

function corrupt(message: string): SaveFormatError {
  return new SaveFormatError('corrupt', message);
}

export function restoreSave(colony: Colony, input: RestoreInput): RestoreResult {
  const { sim } = colony;
  const sections = sim.stateSections();
  const records = parseSaveBody(input.body, { sections: sections.map((s) => s.tag) });
  const byTag = new Map(records.map((r) => [r.tag, r]));
  for (const s of sections) {
    const rec = byTag.get(s.tag);
    if (rec === undefined) throw corrupt(`section ${s.tag} is missing`);
    if (rec.version !== s.version)
      throw new SaveFormatError('version', `section ${s.tag} has version ${rec.version}`);
    const src = new SaveReader(rec.payload);
    try {
      s.read(src, sim.world);
    } catch (error) {
      throw corrupt(`section ${s.tag}: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (src.wordsLeft !== 0) throw corrupt(`section ${s.tag}: ${src.wordsLeft} words left over`);
  }
  restoreDerived(colony);
  const bad = validateState(colony);
  if (bad !== null) throw corrupt(bad);
  const lanes = sim.hash();
  const hashA = lanes[0] as number;
  const hashB = lanes[1] as number;
  if (hashA !== input.hashA >>> 0 || hashB !== input.hashB >>> 0)
    throw new SaveFormatError('hash_mismatch', 'the loaded state does not hash to the saved hash');

  let pending: Intent[] = [];
  const pendingRec = byTag.get(SaveTag.PENDING);
  try {
    if (pendingRec !== undefined) pending = decodeIntentRecords(pendingRec.payload);
  } catch (error) {
    if (error instanceof InputLogError) throw corrupt(`pending intents: ${error.message}`);
    throw error;
  }
  const bounds = {
    widthPu: colony.tables.widthPu,
    heightPu: colony.tables.heightPu,
    colonyCount: colony.scenario.colonyCount,
    predators: colony.predators !== null,
  };
  let log: InputLogWriter;
  const logPayload = (byTag.get(SaveTag.LOG) as { payload: Uint8Array }).payload;
  let rebased: boolean;
  try {
    log = InputLogWriter.resume(logPayload);
    const logHeader = decodeLogHeader(logPayload).header;
    rebased = logHeader.startTick !== 0;
    // the world flags of the run are fixed at load: a save of the other kind is refused (ADR-015 6.4)
    if (checkSaveWorldFlags(colony.worldFlags, logHeader.worldFlags ?? 0) !== null)
      throw corrupt('the saved world flags differ from this run');
  } catch (error) {
    if (error instanceof InputLogError) throw corrupt(`log: ${error.message}`);
    throw error;
  }
  for (const intent of pending) {
    const why = validateIntent(intent, bounds);
    if (why !== null) throw corrupt(`pending intent seq ${intent.seq}: ${why}`);
    if (!sim.applyIntent(intent)) throw corrupt(`pending intent seq ${intent.seq} is not pending`);
    log.appendIntent(intent);
  }
  return {
    hashA,
    hashB,
    rebased,
    log,
    pendingIntents: pending.length,
  };
}
