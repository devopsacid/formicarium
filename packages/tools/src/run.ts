/** Headless `run` and `replay` over the sim kernel (library part of the `fm` CLI). */
import { isSpeedLevel } from '@formicarium/protocol';
import type { InputLogHeader, Intent } from '@formicarium/protocol';
import {
  DATA_HASH,
  InputLogError,
  createScenarioSim,
  hex16,
  recordRun,
  replayLog,
  type Colony,
  type Sim,
} from '@formicarium/sim';

/**
 * What the FLG1 header does not store (it has seed and data hash only): the scenario id, the
 * entity capacity and the initial ant count. The CLI carries them as flags or a sidecar JSON.
 */
export interface ScenarioOptions {
  seed: number;
  /** Scenario id from the data package. */
  scenario: string;
  /** Entity slots; defaults to the scenario's `capacityAnts`. */
  capacity?: number;
  /** Initial ants; defaults to the scenario's `antCount`. */
  antCount?: number;
}

export interface RunOptions extends ScenarioOptions {
  ticks: number;
  script: readonly Intent[];
}

/** The scenario is not stored in the FLG1 header, so `run` and `replay` must be given the same options. */
export function buildColony(options: ScenarioOptions): Colony {
  return createScenarioSim({
    seed: options.seed,
    scenario: options.scenario,
    ...(options.capacity === undefined ? {} : { capacity: options.capacity }),
    ...(options.antCount === undefined ? {} : { antCount: options.antCount }),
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
  const log = recordRun(buildScenario(options), { ticks: options.ticks, intents: options.script });
  return { lines: describeLog(log), log };
}

function describeLog(log: Uint8Array): string[] {
  const lines: string[] = [];
  // Re-read the recording so that printed hashes are exactly the logged ones.
  const view = new DataView(log.buffer, log.byteOffset, log.byteLength);
  let at = 32;
  while (at < log.length) {
    const tick = view.getUint32(at, true);
    const kind = log[at + 8] as number;
    const payload = view.getUint16(at + 10, true);
    if (kind === 0x70 || kind === 0x7f) {
      const hash = hex16(view.getUint32(at + 12, true), view.getUint32(at + 16, true));
      lines.push(`${kind === 0x70 ? 'tick' : 'end'} ${tick} ${hash}`);
    }
    at += 12 + ((payload + 3) & ~3);
  }
  return lines;
}

export interface ReplayOutcome {
  /** 0 ok, 1 hash mismatch, 2 unreadable or unsupported log. */
  code: 0 | 1 | 2;
  lines: string[];
}

export function replayCommand(
  bytes: Uint8Array,
  scenario: Omit<ScenarioOptions, 'seed'>,
): ReplayOutcome {
  try {
    const result = replayLog(bytes, (header: InputLogHeader) => {
      const sim = buildScenario({ ...scenario, seed: header.seed });
      if (header.dataHash !== DATA_HASH)
        throw new InputLogError(
          `data hash mismatch: log has ${hex8(header.dataHash)}, this build has ${hex8(DATA_HASH)}`,
        );
      return sim;
    });
    if (result.ok) {
      return {
        code: 0,
        lines: [`replay ok: ${result.checkpointsChecked} checkpoints, ${result.endTick} ticks`],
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
