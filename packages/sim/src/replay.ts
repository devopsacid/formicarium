/** Record and replay input logs (ADR-004 section 8): no wall clock, checkpoints compared. */
import type { Intent } from '@formicarium/protocol';
import { LogKind } from '@formicarium/protocol';
import type { InputLogHeader } from '@formicarium/protocol';
import { hex16 } from './hash.ts';
import { InputLogError, InputLogWriter, readInputLog } from './input-log.ts';
import type { Sim } from './sim.ts';
import { GENERIC_BOUNDS, validateIntent, type WorldBounds } from './validate-intent.ts';

/**
 * Validate `intent` against the world, then append it to the log and queue it, as one step: an
 * invalid or too-late intent changes neither the log nor the sim. Returns null when applied,
 * else the reason. The host calls this for every user intent after stamping it. `log` may be
 * null when nothing records.
 */
export function applyAndLogIntent(
  sim: Sim,
  log: InputLogWriter | null,
  intent: Intent,
  bounds: WorldBounds,
): string | null {
  const why = validateIntent(intent, bounds);
  if (why !== null) {
    sim.stats.intentsRejected++;
    return why;
  }
  if (intent.tick < sim.nextTick) {
    sim.applyIntent(intent); // counts the rejection
    return `intent stamped for tick ${intent.tick} but tick ${sim.nextTick} is next: already ran`;
  }
  log?.appendIntent(intent);
  sim.applyIntent(intent);
  return null;
}

export interface RecordOptions {
  /** Ticks to run. */
  ticks: number;
  /** Stamped intents; those stamped `>= ticks` are not applied or recorded. */
  intents?: readonly Intent[];
  /** Scenario id and initial ant count, stored in the log header so the log can rebuild the run. */
  scenario?: string;
  antCount?: number;
  /** `WorldFlag` bits of the run, stored in the log header (ADR-015 section 6.4). */
  worldFlags?: number;
}

/**
 * Run a fresh sim (nextTick 0) for `ticks` ticks, applying `intents` at their ticks, and return
 * the FLG1 log: for each tick the intents first, then the checkpoint after every 100th tick,
 * and an end record with the final hash.
 */
export function recordRun(sim: Sim, options: RecordOptions): Uint8Array {
  if (sim.nextTick !== 0) throw new Error('recordRun needs a fresh sim (nextTick 0)');
  const sorted = [...(options.intents ?? [])].sort((a, b) => a.tick - b.tick || a.seq - b.seq);
  const writer = new InputLogWriter({
    seed: sim.world.seed,
    dataHash: sim.world.dataHash,
    capacity: sim.world.ants.capacity,
    antCount: options.antCount ?? 0,
    scenario: options.scenario ?? '',
    worldFlags: options.worldFlags ?? 0,
  });
  const previous = sim.onCheckpoint;
  sim.onCheckpoint = (tick, a, b) => writer.appendCheckpoint(tick, a, b);
  let next = 0;
  for (let t = 0; t < options.ticks; t++) {
    for (let i = sorted[next]; i !== undefined && i.tick === t; i = sorted[next]) {
      writer.appendIntent(i);
      sim.applyIntent(i);
      next++;
    }
    sim.step();
  }
  sim.onCheckpoint = previous;
  const lanes = sim.hash();
  writer.appendEnd(sim.nextTick, lanes[0] as number, lanes[1] as number);
  return writer.finish();
}

export interface ReplayResult {
  ok: boolean;
  checkpointsChecked: number;
  /** Ticks executed when the replay stopped. */
  endTick: number;
  /** Tick of the first checkpoint (or end record) whose hash differs. */
  divergedAtTick?: number;
  expected?: string;
  actual?: string;
  reason?: string;
  /** State hash (16 hex digits) of the sim when the replay stopped. */
  finalHash: string;
}

/**
 * Feed a log into a sim made by `make` from the log header (seed, capacity, scenario and ant
 * count, which must register the same systems as the recording) and compare every checkpoint and the end hash. Stops at the first mismatch.
 */
export function replayLog(
  bytes: Uint8Array,
  make: (header: InputLogHeader) => Sim | { sim: Sim; bounds: WorldBounds },
): ReplayResult {
  const log = readInputLog(bytes);
  const made = make(log.header);
  const sim = 'sim' in made ? made.sim : made;
  const bounds = 'sim' in made ? made.bounds : GENERIC_BOUNDS;
  // A log with `startTick != 0` was rebased at a save (ADR-007 section 2.4): `make` must return the
  // sim loaded from that save, at the log's start tick.
  if (sim.nextTick !== log.header.startTick)
    throw new Error(
      log.header.startTick !== 0 && sim.nextTick === 0
        ? 'replay of a log with startTick != 0 needs a saved state (ADR-007)'
        : `the sim is at tick ${sim.nextTick} but the log starts at tick ${log.header.startTick}`,
    );
  let checked = 0;
  const finalHash = (): string => {
    const lanes = sim.hash();
    return hex16(lanes[0] as number, lanes[1] as number);
  };
  const fail = (tick: number, expected: string, actual: string, reason?: string): ReplayResult => ({
    ok: false,
    finalHash: finalHash(),
    checkpointsChecked: checked,
    endTick: sim.nextTick,
    divergedAtTick: tick,
    expected,
    actual,
    ...(reason === undefined ? {} : { reason }),
  });
  if (log.header.startTick !== 0) {
    const lanes = sim.hash();
    const expected = hex16(log.header.startHashA, log.header.startHashB);
    const actual = hex16(lanes[0] as number, lanes[1] as number);
    if (expected !== actual)
      return fail(log.header.startTick, expected, actual, 'the base state is not the log start');
  }
  for (const r of log.records) {
    if (r.kind === LogKind.Checkpoint || r.kind === LogKind.End) {
      // Checkpoint for tick t: state after executing tick t. End: state after `tick` ticks.
      const target = r.kind === LogKind.Checkpoint ? r.tick + 1 : r.tick;
      while (sim.nextTick < target) sim.step();
      const lanes = sim.hash();
      const expected = hex16(r.hashA, r.hashB);
      const actual = hex16(lanes[0] as number, lanes[1] as number);
      if (sim.nextTick !== target || expected !== actual) return fail(r.tick, expected, actual);
      checked++;
    } else if (validateIntent(r, bounds) !== null) {
      throw new InputLogError(`intent seq ${r.seq}: ${validateIntent(r, bounds)}`);
    } else if (!sim.applyIntent(r)) {
      return fail(r.tick, '', '', `intent seq ${r.seq} is stamped for a tick that already ran`);
    }
  }
  return { ok: true, checkpointsChecked: checked, endTick: sim.nextTick, finalHash: finalHash() };
}
