/** Headless `run` and `replay` over the sim kernel (library part of the `fm` CLI). */
import {
  LOG_RECORD_HEADER_BYTES,
  alignRecord,
  decodeLogHeader,
  WorldFlag,
  isSpeedLevel,
} from '@formicarium/protocol';
import type { InputLogHeader, Intent } from '@formicarium/protocol';
import {
  InputLogError,
  createScenarioSim,
  hex16,
  recordRun,
  replayLog,
  type Colony,
  type Sim,
} from '@formicarium/sim';

/** What a run needs to build its world; the FLG1 header (version 2) stores all of it. */
export interface ScenarioOptions {
  seed: number;
  /** Scenario id from the data package. */
  scenario: string;
  /** Entity slots; defaults to the scenario's `capacityAnts`. */
  capacity?: number;
  /** Initial ants; defaults to the scenario's `antCount`. */
  antCount?: number;
  /** The run's predators flag (ADR-015); needs a biome scenario. Default off. */
  predators?: boolean;
}

export interface RunOptions extends ScenarioOptions {
  ticks: number;
  script: readonly Intent[];
}

export function buildColony(options: ScenarioOptions): Colony {
  return createScenarioSim({
    seed: options.seed,
    scenario: options.scenario,
    ...(options.capacity === undefined ? {} : { capacity: options.capacity }),
    ...(options.antCount === undefined ? {} : { antCount: options.antCount }),
    ...(options.predators === true ? { predators: true } : {}),
  });
}

export function buildScenario(options: ScenarioOptions): Sim {
  return buildColony(options).sim;
}

const hex8 = (v: number): string => (v >>> 0).toString(16).padStart(8, '0');

function fail(message: string): never {
  throw new Error(message);
}

/**
 * Parse a script: a JSON array of intents without `seq`, e.g.
 * `[{"tick": 20, "kind": "speed", "level": 10}]`. `seq` is assigned in array order from 1.
 */
export function parseScript(json: unknown): Intent[] {
  if (!Array.isArray(json)) fail('script must be a JSON array of intents');
  const out: Intent[] = [];
  json.forEach((raw: unknown, index) => {
    const o = raw as Record<string, unknown>;
    const tick = o['tick'];
    if (typeof tick !== 'number' || !Number.isInteger(tick) || tick < 0)
      fail(`script[${index}]: bad tick`);
    const seq = index + 1;
    switch (o['kind']) {
      case 'speed':
        if (!isSpeedLevel(o['level'])) fail(`script[${index}]: bad speed level`);
        out.push({ kind: 'speed', level: o['level'], tick, seq });
        break;
      case 'pause':
        out.push({ kind: 'pause', paused: o['paused'] === true, tick, seq });
        break;
      case 'focus':
        out.push({
          kind: 'focus',
          layer: Number(o['layer']),
          cx0: Number(o['cx0']),
          cy0: Number(o['cy0']),
          cx1: Number(o['cx1']),
          cy1: Number(o['cy1']),
          tick,
          seq,
        });
        break;
      case 'brush':
        out.push({
          kind: 'brush',
          pheromone: Number(o['pheromone']) as 0,
          colony: Number(o['colony']),
          layer: Number(o['layer']),
          strength: Number(o['strength']),
          radiusCells: Number(o['radiusCells']),
          points: Int32Array.from(o['points'] as number[]),
          tick,
          seq,
        });
        break;
      case 'placePredator':
        out.push({
          kind: 'placePredator',
          animal: Number(o['animal']),
          x: Number(o['x']),
          y: Number(o['y']),
          tick,
          seq,
        });
        break;
      default:
        fail(`script[${index}]: unknown kind ${String(o['kind'])}`);
    }
  });
  return out;
}

export interface RunResult {
  /** `tick <t> <hash16>` per checkpoint, then `end <ticks> <hash16>`. */
  lines: string[];
  /** The FLG1 input log of the run. */
  log: Uint8Array;
}

export function runCommand(options: RunOptions): RunResult {
  const colony = buildColony(options);
  const log = recordRun(colony.sim, {
    ticks: options.ticks,
    intents: options.script,
    scenario: colony.scenario.id,
    antCount: options.antCount ?? colony.scenario.antCount,
    worldFlags: colony.worldFlags,
  });
  return { lines: describeLog(log), log };
}

function describeLog(log: Uint8Array): string[] {
  const lines: string[] = [];
  // Re-read the recording so that printed hashes are exactly the logged ones.
  const view = new DataView(log.buffer, log.byteOffset, log.byteLength);
  let at = decodeLogHeader(log).length;
  while (at < log.length) {
    const tick = view.getUint32(at, true);
    const kind = log[at + 8] as number;
    const payload = view.getUint16(at + 10, true);
    if (kind === 0x70 || kind === 0x7f) {
      const hash = hex16(
        view.getUint32(at + LOG_RECORD_HEADER_BYTES, true),
        view.getUint32(at + LOG_RECORD_HEADER_BYTES + 4, true),
      );
      lines.push(`${kind === 0x70 ? 'tick' : 'end'} ${tick} ${hash}`);
    }
    at += LOG_RECORD_HEADER_BYTES + alignRecord(payload);
  }
  return lines;
}

export interface ReplayOutcome {
  /** 0 ok, 1 hash mismatch, 2 unreadable or unsupported log. */
  code: 0 | 1 | 2;
  lines: string[];
}

/** Replay a log: the header names the scenario, seed, capacity and ant count. */
export function replayCommand(bytes: Uint8Array): ReplayOutcome {
  try {
    const result = replayLog(bytes, (header: InputLogHeader) => {
      if (header.scenario === '')
        throw new InputLogError(
          'the log has no scenario id, so it cannot be rebuilt from the file',
        );
      const colony = buildColony({
        seed: header.seed,
        scenario: header.scenario,
        capacity: header.capacity,
        antCount: header.antCount,
        predators: ((header.worldFlags ?? 0) & WorldFlag.PREDATORS) !== 0,
      });
      // the data hash is per run (ADR-005 section 8): this build's hash of the log's scenario
      const have = colony.sim.world.dataHash;
      if (header.dataHash !== have)
        throw new InputLogError(
          `data hash mismatch: log has ${hex8(header.dataHash)}, this build has ${hex8(have)}`,
        );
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
    if (result.ok) {
      return {
        code: 0,
        lines: [
          `replay ok: ${result.checkpointsChecked} checkpoints, ${result.endTick} ticks, final hash ${result.finalHash}`,
        ],
      };
    }
    const detail =
      result.reason ?? `expected ${result.expected ?? '?'}, got ${result.actual ?? '?'}`;
    return {
      code: 1,
      lines: [`replay FAILED at tick ${result.divergedAtTick ?? '?'}: ${detail}`],
    };
  } catch (error) {
    if (error instanceof InputLogError)
      return { code: 2, lines: [`cannot read log: ${error.message}`] };
    throw error;
  }
}
