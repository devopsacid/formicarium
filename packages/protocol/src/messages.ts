import type { IntentKind, IntentPayload, PheromoneType } from './intents.ts';
import type { GameSetup } from './setup.ts';
import type { SpeedLevel } from './time.ts';
import type {
  ENTITY_LAYOUT_VERSION,
  PROTOCOL_VERSION,
  SNAPSHOT_LAYOUT_VERSION,
} from './versions.ts';

/** Outcome of a worker replay (`replay` message). */
export interface ReplayReport {
  /** Every checkpoint and the end record matched. */
  ok: boolean;
  checkpointsChecked: number;
  endTick: number;
  /** Final state hash (16 hex digits) of the sim after the replay. */
  finalHash: string;
  /** Wall time of the replay in ms. */
  elapsedMs: number;
  scenario: string;
  seed: number;
  divergedAtTick?: number;
  /** Set when the log could not be read or rebuilt. */
  error?: string;
}

export type BridgeMode = 'shared' | 'copy';

interface InitBase {
  type: 'init';
  protocolVersion: typeof PROTOCOL_VERSION;
  seed: number;
  /**
   * Named scenario (as before). Exactly one of `scenario` and `setup` selects the world: when
   * `setup` is present `scenario` is "" (decided in MS-P0 so `message.scenario` stays a string
   * for existing callers).
   */
  scenario: string;
  /** Composed setup (ADR-009 section 6.3); protocol 4. */
  setup?: GameSetup;
  /** Initial ant count (real sim only; undefined = the scenario's own count). */
  antCount?: number;
  /** Data bundle bytes (transferred). */
  data: ArrayBuffer;
  capacity: number;
}
export interface InitShared extends InitBase {
  bridge: 'shared';
  sab: SharedArrayBuffer;
}
export interface InitCopy extends InitBase {
  bridge: 'copy';
}

/** Main thread to worker (ADR-004 section 2). */
export type ToWorker =
  | InitShared
  | InitCopy
  | { type: 'intent'; intent: IntentPayload }
  | { type: 'overlay'; colony: number; types: PheromoneType[] }
  | { type: 'returnBuffer'; buffer: ArrayBuffer }
  | { type: 'step'; ticks: number }
  | { type: 'exportLog' }
  /** Read-only entity inspection, not logged, not an intent; `id` 0 stops it (ADR-008 i.5). */
  | { type: 'inspect'; id: number }
  /** Headless replay of an FLG1 log; needs no `init`. Answered with `replayResult`. */
  | { type: 'replay'; log: ArrayBuffer };

/** Worker to main thread (ADR-004 section 2). */
export type FromWorker =
  | {
      type: 'ready';
      protocolVersion: typeof PROTOCOL_VERSION;
      snapshotLayoutVersion: typeof SNAPSHOT_LAYOUT_VERSION;
      entityLayoutVersion: typeof ENTITY_LAYOUT_VERSION;
      capacity: number;
      bridge: BridgeMode;
    }
  | { type: 'snapshot'; tick: number; buffer: ArrayBuffer }
  | { type: 'fields'; tick: number; buffer: ArrayBuffer }
  | { type: 'world'; tick: number; buffer: ArrayBuffer } // world-objects.ts
  /** Inspect words (`inspect.ts`), 4 Hz while an inspect id is set. */
  | { type: 'inspect'; tick: number; id: number; alive: boolean; words: Int32Array }
  | { type: 'intentAck'; seq: number; tick: number; kind: IntentKind }
  | {
      type: 'status';
      tick: number;
      speed: SpeedLevel;
      paused: boolean;
      lagTicks: number;
      tickMsAvg: number;
    }
  | { type: 'log'; buffer: ArrayBuffer }
  | { type: 'replayResult'; result: ReplayReport }
  | { type: 'error'; code: string; message: string };

export type ToWorkerType = ToWorker['type'];
export type FromWorkerType = FromWorker['type'];
