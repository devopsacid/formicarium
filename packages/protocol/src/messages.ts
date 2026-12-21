import type { IntentKind, IntentPayload, PheromoneType } from './intents.ts';
import type { GameSetup } from './setup.ts';
import type { LoadRefusal } from './save-format.ts';
import type { SkipEvent } from './skip.ts';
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
  /**
   * A save file (`.fmsave`, ADR-007 section 8.1), transferred; protocol 5. Exactly one of
   * `scenario`, `setup` and `load` selects the world: with `load` the `scenario` is "" and
   * `capacity` equals the file header's.
   */
  load?: ArrayBuffer;
  /**
   * Protocol 9 (ADR-015 section 6.4): the run's predators flag (`WorldFlag.PREDATORS`). Absent
   * means false (old callers, replays). With `load` the file decides, with `replay` the log
   * header decides. `true` on a scenario without a biome is a fatal `init` error.
   */
  predators?: boolean;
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
  /**
   * Stream the soil chunks and rooms of a nest row, in full once and then as deltas (protocol 5);
   * sent when the nest view opens. `nest` `SOIL_NO_NEST` (255) stops the stream.
   */
  | { type: 'soilSubscribe'; nest: number }
  /**
   * Read-only cell inspection (protocol 5), answered with `cellInfo` (`cell-info.ts`); `nest`
   * `SOIL_NO_NEST` stops it. Not logged, not an intent.
   */
  | { type: 'inspectCell'; nest: number; x: number; y: number }
  /** Take a save at the next tick boundary (protocol 5); answered with `saved` or an error. */
  | { type: 'save'; requestId: number }
  /** Headless replay of an FLG1 log; needs no `init`. Answered with `replayResult`. */
  | { type: 'replay'; log: ArrayBuffer }
  /**
   * Start (`on`) or cancel a skip to the next event (protocol 8, `skip.ts`). Not an intent and not
   * logged: the worker only runs ticks faster. Answered with `skipEnd` when it stops or is refused.
   */
  | { type: 'skip'; on: boolean };

/** Worker to main thread (ADR-004 section 2). */
export type FromWorker =
  | {
      type: 'ready';
      protocolVersion: typeof PROTOCOL_VERSION;
      snapshotLayoutVersion: typeof SNAPSHOT_LAYOUT_VERSION;
      entityLayoutVersion: typeof ENTITY_LAYOUT_VERSION;
      capacity: number;
      bridge: BridgeMode;
      /** Additive and optional: the backend has a save writer. Absent means it has not. */
      canSave?: boolean;
      /** Protocol 6: the run has a biome, so `terrain` and `water` follow `world`. Absent means no. */
      terrain?: boolean;
      /**
       * Protocol 9: the run's predators flag after `init`, `load` or `replay`, so the UI shows the
       * tool and the panel lines also after a load. Absent means false.
       */
      predators?: boolean;
    }
  | { type: 'snapshot'; tick: number; buffer: ArrayBuffer }
  | { type: 'fields'; tick: number; buffer: ArrayBuffer }
  | { type: 'world'; tick: number; buffer: ArrayBuffer } // world-objects.ts
  /** Static terrain, format 1, one part of a send (`terrain.ts`: `encodeTerrain`/`readTerrain`, protocol 6). */
  | { type: 'terrain'; buffer: ArrayBuffer }
  /** Water plane `waterHq`, format 1 (`terrain.ts`: `encodeWater`/`readWater`, protocol 6). */
  | { type: 'water'; tick: number; buffer: ArrayBuffer }
  /** Inspect words (`inspect.ts`), 4 Hz while an inspect id is set. */
  | { type: 'inspect'; tick: number; id: number; alive: boolean; words: Int32Array }
  /** Soil chunks and rooms of one nest (`soil.ts`, protocol 5). */
  | { type: 'soil'; tick: number; buffer: ArrayBuffer }
  /** Per-room counts of the subscribed nest, posted after `soil` (`occupancy.ts`, protocol 7). */
  | { type: 'occupancy'; tick: number; buffer: ArrayBuffer }
  /** Cell words (`cell-info.ts`), 4 Hz while an `inspectCell` is set (protocol 5). */
  | { type: 'cellInfo'; tick: number; nest: number; x: number; y: number; words: Int32Array }
  /** A save file, transferred (ADR-007 section 8.1). */
  | { type: 'saved'; requestId: number; tick: number; file: ArrayBuffer }
  /** After `ready`, when `init.load` was used; the run starts paused. */
  | { type: 'loaded'; tick: number; hashA: number; hashB: number; rebased: boolean }
  | { type: 'intentAck'; seq: number; tick: number; kind: IntentKind }
  | {
      type: 'status';
      tick: number;
      speed: SpeedLevel;
      paused: boolean;
      lagTicks: number;
      tickMsAvg: number;
      /** Protocol 8: a skip to the next event is running. Absent means no. */
      skipping?: boolean;
    }
  /** A skip ended or was refused (protocol 8). `detail` goes with the event (`SkipWatch.detail`). */
  | { type: 'skipEnd'; tick: number; event: SkipEvent; detail: number }
  | { type: 'log'; buffer: ArrayBuffer }
  | { type: 'replayResult'; result: ReplayReport }
  /**
   * `code` stays a string for older callers; `save_failed` and `load_refused` (`SaveErrorCode`)
   * are the protocol 5 codes, and `reason` accompanies `load_refused`.
   */
  | { type: 'error'; code: string; message: string; reason?: LoadRefusal };

export type ToWorkerType = ToWorker['type'];
export type FromWorkerType = FromWorker['type'];
