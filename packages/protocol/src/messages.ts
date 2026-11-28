import type { IntentKind, IntentPayload, PheromoneType } from './intents.ts';
import type { SpeedLevel } from './time.ts';
import type {
  ENTITY_LAYOUT_VERSION,
  PROTOCOL_VERSION,
  SNAPSHOT_LAYOUT_VERSION,
} from './versions.ts';

export type BridgeMode = 'shared' | 'copy';

interface InitBase {
  type: 'init';
  protocolVersion: typeof PROTOCOL_VERSION;
  seed: number;
  scenario: string;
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
  | { type: 'exportLog' };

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
  | { type: 'world'; tick: number; buffer: ArrayBuffer } // world-objects.ts, protocol 2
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
  | { type: 'error'; code: string; message: string };

export type ToWorkerType = ToWorker['type'];
export type FromWorkerType = FromWorker['type'];
