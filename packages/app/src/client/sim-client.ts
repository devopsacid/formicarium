import {
  ENTITY_LAYOUT_VERSION,
  PROTOCOL_VERSION,
  SNAPSHOT_LAYOUT_VERSION,
  decodeFieldMessage,
  decodeWorldObjects,
  snapshotByteLength,
  type BridgeMode,
  type FieldChunkEntry,
  type FromWorker,
  type IntentKind,
  type IntentPayload,
  type PheromoneType,
  type SpeedLevel,
  type ToWorker,
  type WorldObjects,
} from '@formicarium/protocol';
import {
  CopySnapshotReader,
  SharedSnapshotReader,
  createSharedSnapshotBuffer,
  type SnapshotReader,
} from '@formicarium/protocol/bridge';
import { currentBridgeEnv, selectBridgeMode, type BridgeEnv } from './bridge-mode.ts';

/** The part of `Worker` the client uses; tests supply a loopback. */
export interface WorkerLike {
  postMessage(message: ToWorker, transfer?: Transferable[]): void;
  onmessage: ((event: { data: FromWorker }) => void) | null;
  onerror: ((event: { message?: string }) => void) | null;
  terminate(): void;
}

export interface SimClientOptions {
  worker: WorkerLike;
  seed?: number;
  scenario?: string;
  /** Initial ants for the real sim (undefined = the scenario's count). */
  antCount?: number;
  capacity?: number;
  data?: ArrayBuffer;
  /** Defaults to the current page. */
  env?: BridgeEnv;
  /** Force a mode regardless of env (tests). */
  mode?: BridgeMode;
}

export type StatusMessage = Extract<FromWorker, { type: 'status' }>;
export type Unsubscribe = () => void;

export const DEFAULT_CAPACITY = 32_768;

class Emitter<T extends unknown[]> {
  private readonly listeners = new Set<(...args: T) => void>();
  on(listener: (...args: T) => void): Unsubscribe {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  emit(...args: T): void {
    for (const l of [...this.listeners]) l(...args);
  }
  get size(): number {
    return this.listeners.size;
  }
}

/**
 * Main-thread side of the bridge. Owns the worker, the snapshot reader and the subscriptions.
 * The renderer pulls frames from `reader` once per animation frame; panels subscribe to
 * `onAggregates` (4 Hz) and `onStatus`.
 */
export class SimClient {
  readonly mode: BridgeMode;
  readonly capacity: number;
  readonly reader: SnapshotReader;

  private readonly statusEmitter = new Emitter<[StatusMessage]>();
  private readonly aggregateEmitter = new Emitter<[Int32Array, number]>();
  private readonly fieldEmitter = new Emitter<[number, FieldChunkEntry[]]>();
  private readonly worldEmitter = new Emitter<[WorldObjects]>();
  private lastWorld: WorldObjects | null = null;
  private readonly snapshotEmitter = new Emitter<[number]>();
  private readonly ackEmitter = new Emitter<[number, number, IntentKind]>();
  private readonly errorEmitter = new Emitter<[string, string]>();
  private logResolvers: ((buffer: ArrayBuffer) => void)[] = [];
  private lastStatus: StatusMessage | null = null;

  private constructor(
    private readonly worker: WorkerLike,
    mode: BridgeMode,
    capacity: number,
    reader: SnapshotReader,
  ) {
    this.mode = mode;
    this.capacity = capacity;
    this.reader = reader;
  }

  /** Start the worker, send `init` and resolve when the worker reports `ready`. */
  static create(options: SimClientOptions): Promise<SimClient> {
    const { worker } = options;
    const capacity = options.capacity ?? DEFAULT_CAPACITY;
    const mode = options.mode ?? selectBridgeMode(options.env ?? currentBridgeEnv());
    const data = options.data ?? new ArrayBuffer(0);
    return new Promise<SimClient>((resolve, reject) => {
      let client: SimClient | null = null;
      let sab: SharedArrayBuffer | null = null;
      worker.onerror = (e): void => {
        const message = e.message ?? 'worker error';
        if (client) client.errorEmitter.emit('worker', message);
        else reject(new Error(message));
      };
      worker.onmessage = (event): void => {
        const msg = event.data;
        if (client) {
          client.onMessage(msg);
          return;
        }
        if (msg.type === 'error') {
          reject(new Error(`${msg.code}: ${msg.message}`));
          return;
        }
        if (msg.type !== 'ready') return;
        if (
          msg.protocolVersion !== PROTOCOL_VERSION ||
          msg.snapshotLayoutVersion !== SNAPSHOT_LAYOUT_VERSION ||
          msg.entityLayoutVersion !== ENTITY_LAYOUT_VERSION
        ) {
          reject(new Error('version mismatch between app and worker'));
          return;
        }
        if (msg.bridge !== mode || msg.capacity !== capacity) {
          reject(new Error('worker answered with a different bridge or capacity'));
          return;
        }
        let reader: SnapshotReader;
        if (msg.bridge === 'shared' && sab) reader = new SharedSnapshotReader(sab);
        else {
          reader = new CopySnapshotReader(capacity, (buffer) =>
            worker.postMessage({ type: 'returnBuffer', buffer }, [buffer]),
          );
        }
        client = new SimClient(worker, mode, capacity, reader);
        resolve(client);
      };
      const base = {
        type: 'init' as const,
        protocolVersion: PROTOCOL_VERSION,
        seed: options.seed ?? 1,
        scenario: options.scenario ?? 'stub:5000',
        ...(options.antCount === undefined ? {} : { antCount: options.antCount }),
        data,
        capacity,
      };
      if (mode === 'shared') {
        sab = createSharedSnapshotBuffer(capacity);
        worker.postMessage({ ...base, bridge: 'shared', sab }, [data]);
      } else {
        worker.postMessage({ ...base, bridge: 'copy' }, [data]);
      }
    });
  }

  /** Byte size of the shared snapshot buffer for this client's capacity. */
  get sharedByteLength(): number {
    return snapshotByteLength(this.capacity);
  }

  // ---------------------------------------------------------------- commands

  /** Send an unstamped intent; the worker stamps, logs and acks it. */
  send(intent: IntentPayload): void {
    this.worker.postMessage({ type: 'intent', intent });
  }

  setSpeed(level: SpeedLevel): void {
    this.send({ kind: 'speed', level });
  }

  setPaused(paused: boolean): void {
    this.send({ kind: 'pause', paused });
  }

  /** Field types to stream for a colony (ADR-004 section 5). */
  setOverlay(colony: number, types: PheromoneType[]): void {
    this.worker.postMessage({ type: 'overlay', colony, types });
  }

  /** Debug: run ticks while paused. */
  step(ticks: number): void {
    this.worker.postMessage({ type: 'step', ticks });
  }

  exportLog(): Promise<ArrayBuffer> {
    return new Promise((resolve) => {
      this.logResolvers.push(resolve);
      this.worker.postMessage({ type: 'exportLog' });
    });
  }

  dispose(): void {
    this.reader.release();
    this.worker.terminate();
  }

  // ---------------------------------------------------------------- subscriptions

  onStatus(listener: (status: StatusMessage) => void): Unsubscribe {
    return this.statusEmitter.on(listener);
  }

  /**
   * Aggregates of the newest snapshot, at the status rate (4 Hz). The array is valid only
   * during the callback.
   */
  onAggregates(listener: (aggregates: Int32Array, tick: number) => void): Unsubscribe {
    return this.aggregateEmitter.on(listener);
  }

  onFields(listener: (tick: number, entries: FieldChunkEntry[]) => void): Unsubscribe {
    return this.fieldEmitter.on(listener);
  }

  /**
   * Called when a snapshot message arrives. Copy mode only: in shared mode there is no
   * message, so draw from `reader` once per animation frame instead.
   */
  onSnapshot(listener: (tick: number) => void): Unsubscribe {
    return this.snapshotEmitter.on(listener);
  }

  onIntentAck(listener: (seq: number, tick: number, kind: IntentKind) => void): Unsubscribe {
    return this.ackEmitter.on(listener);
  }

  onError(listener: (code: string, message: string) => void): Unsubscribe {
    return this.errorEmitter.on(listener);
  }

  /** World size, entrances and food piles; null until the first `world` message. */
  get world(): WorldObjects | null {
    return this.lastWorld;
  }

  /** Called for every `world` message (the first one follows `ready`, then on changes). */
  onWorld(listener: (world: WorldObjects) => void): Unsubscribe {
    return this.worldEmitter.on(listener);
  }

  /** Resolves with the first world message (immediately if it has arrived). */
  whenWorld(): Promise<WorldObjects> {
    const w = this.lastWorld;
    if (w !== null) return Promise.resolve(w);
    return new Promise((resolve) => {
      const off = this.worldEmitter.on((next) => {
        off();
        resolve(next);
      });
    });
  }

  get status(): StatusMessage | null {
    return this.lastStatus;
  }

  // ---------------------------------------------------------------- inbound

  private onMessage(msg: FromWorker): void {
    switch (msg.type) {
      case 'snapshot':
        if (this.reader instanceof CopySnapshotReader) this.reader.push(msg.buffer);
        this.snapshotEmitter.emit(msg.tick);
        break;
      case 'status':
        this.lastStatus = msg;
        this.statusEmitter.emit(msg);
        if (this.aggregateEmitter.size > 0) this.emitAggregates(msg.tick);
        break;
      case 'fields':
        this.fieldEmitter.emit(msg.tick, decodeFieldMessage(msg.buffer));
        break;
      case 'world':
        this.lastWorld = decodeWorldObjects(msg.buffer);
        this.worldEmitter.emit(this.lastWorld);
        break;
      case 'intentAck':
        this.ackEmitter.emit(msg.seq, msg.tick, msg.kind);
        break;
      case 'log':
        this.logResolvers.shift()?.(msg.buffer);
        break;
      case 'error':
        this.errorEmitter.emit(msg.code, msg.message);
        break;
      case 'ready':
        break;
    }
  }

  private emitAggregates(tick: number): void {
    const frame = this.reader.acquire();
    if (frame === null) return;
    try {
      this.aggregateEmitter.emit(frame.latest.aggregates, tick);
    } finally {
      this.reader.release();
    }
  }
}
