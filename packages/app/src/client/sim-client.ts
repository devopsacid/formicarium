import {
  ENTITY_LAYOUT_VERSION,
  PROTOCOL_VERSION,
  SNAPSHOT_LAYOUT_VERSION,
  SOIL_NO_NEST,
  decodeCellInfo,
  decodeFieldMessage,
  decodeInspectWords,
  decodeWorldObjects,
  readSoil,
  readTerrain,
  readWater,
  snapshotByteLength,
  type BridgeMode,
  type CellInfo,
  type FieldChunkEntry,
  type FromWorker,
  type InspectInfo,
  type IntentKind,
  type IntentPayload,
  type LoadRefusal,
  type PheromoneType,
  type PolicyKey,
  type SoilReader,
  type OccupancyReader,
  readOccupancy,
  type SkipEvent,
  type SpeedLevel,
  type TerrainReader,
  type ToWorker,
  type WaterMessage,
  type WorldObjects,
} from '@formicarium/protocol';
import {
  CopySnapshotReader,
  SharedSnapshotReader,
  createSharedSnapshotBuffer,
  type SnapshotReader,
} from '@formicarium/protocol/bridge';
import { buildColonyPanelData, type ColonyPanelData } from './colony-panel.ts';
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
  /** The run's predators flag (ADR-015 section 6.4); omitted from `init` when false. */
  predators?: boolean;
  /** A `.fmsave` to load instead of a scenario (transferred; `capacity` must equal its header's). */
  load?: ArrayBuffer;
}

/** The worker refused `init.load`; `reason` says why (ADR-007 section 8.1). */
export class LoadRefusedError extends Error {
  readonly reason: LoadRefusal | undefined;
  constructor(message: string, reason: LoadRefusal | undefined) {
    super(message);
    this.name = 'LoadRefusedError';
    this.reason = reason;
  }
}

export type StatusMessage = Extract<FromWorker, { type: 'status' }>;

/** One inspect answer: the entity under inspection, decoded (ADR-008 i.5). */
export interface InspectResult {
  tick: number;
  /** The entity id the request named. */
  id: number;
  /** False when the id is not a live entity (died, or a stale generation): `info` is all zero. */
  alive: boolean;
  info: InspectInfo;
}
/** One `cellInfo` answer (protocol 5), decoded. */
export interface CellInfoResult {
  tick: number;
  nest: number;
  x: number;
  y: number;
  info: CellInfo;
}
/** A finished save: the `.fmsave` bytes (ADR-007). */
export interface SaveResult {
  tick: number;
  file: ArrayBuffer;
}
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
  private readonly terrainEmitter = new Emitter<[TerrainReader]>();
  private readonly waterEmitter = new Emitter<[WaterMessage]>();
  /** The parts of the newest `terrain` send, in order (a part 0 starts a new send). */
  private heldTerrain: TerrainReader[] = [];
  private lastWater: WaterMessage | null = null;
  private readonly panelEmitter = new Emitter<[ColonyPanelData]>();
  private lastPanel: ColonyPanelData | null = null;
  private readonly inspectEmitter = new Emitter<[InspectResult]>();
  private lastInspect: InspectResult | null = null;
  private inspectWaiters: { id: number; resolve: (r: InspectResult) => void }[] = [];
  private readonly soilEmitter = new Emitter<[SoilReader, number]>();
  private readonly occupancyEmitter = new Emitter<[OccupancyReader, number]>();
  private readonly cellInfoEmitter = new Emitter<[CellInfoResult]>();
  private readonly loadedEmitter = new Emitter<[number, boolean]>();
  private lastLoaded: { tick: number; rebased: boolean } | null = null;
  private saveRequestId = 0;
  private saveWaiters = new Map<
    number,
    { resolve: (r: SaveResult) => void; reject: (e: Error) => void }
  >();
  private readonly snapshotEmitter = new Emitter<[number]>();
  private readonly skipEndEmitter = new Emitter<[number, SkipEvent, number]>();
  private readonly ackEmitter = new Emitter<[number, number, IntentKind]>();
  private readonly errorEmitter = new Emitter<[string, string]>();
  private logResolvers: ((buffer: ArrayBuffer) => void)[] = [];
  private lastStatus: StatusMessage | null = null;

  private constructor(
    private readonly worker: WorkerLike,
    mode: BridgeMode,
    capacity: number,
    reader: SnapshotReader,
    readonly canSave: boolean = true,
    /** The run has predators (`ready.predators`; absent from an older worker means none). */
    readonly predators: boolean = false,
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
          reject(
            msg.code === 'load_refused'
              ? new LoadRefusedError(`${msg.code}: ${msg.message}`, msg.reason)
              : new Error(`${msg.code}: ${msg.message}`),
          );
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
        client = new SimClient(
          worker,
          mode,
          capacity,
          reader,
          msg.canSave === true,
          msg.predators === true,
        );
        resolve(client);
      };
      const base = {
        type: 'init' as const,
        protocolVersion: PROTOCOL_VERSION,
        seed: options.seed ?? 1,
        scenario: options.load === undefined ? (options.scenario ?? 'stub:5000') : '',
        ...(options.antCount === undefined ? {} : { antCount: options.antCount }),
        ...(options.load === undefined ? {} : { load: options.load }),
        ...(options.predators === true && options.load === undefined ? { predators: true } : {}),
        data,
        capacity,
      };
      const transfer: Transferable[] = options.load === undefined ? [data] : [data, options.load];
      if (mode === 'shared') {
        sab = createSharedSnapshotBuffer(capacity);
        worker.postMessage({ ...base, bridge: 'shared', sab }, transfer);
      } else {
        worker.postMessage({ ...base, bridge: 'copy' }, transfer);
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

  /**
   * Start or cancel "skip to the next event" (protocol 8): the worker runs ticks unthrottled until
   * an event and answers with `skipEnd`. Not an intent: nothing is logged.
   */
  skip(on: boolean): void {
    this.worker.postMessage({ type: 'skip', on });
  }

  /** Set a colony policy slider (ADR-008 g.1): `value` is an integer inside the key's range. */
  setPolicy(key: PolicyKey, value: number, colony = 0): void {
    this.send({ kind: 'policy', colony, key, value });
  }

  /** Field types to stream for a colony (ADR-004 section 5). */
  setOverlay(colony: number, types: PheromoneType[]): void {
    this.worker.postMessage({ type: 'overlay', colony, types });
  }

  /** Debug: run ticks while paused. */
  step(ticks: number): void {
    this.worker.postMessage({ type: 'step', ticks });
  }

  /**
   * Ask the worker to describe one entity (read-only, not logged). Resolves with the first
   * answer for `id`; the worker then repeats it at 4 Hz, delivered to `onInspect`, until
   * `stopInspect()` or another id. The inspect card (`packages/ui/src/inspect`) uses it.
   */
  inspect(id: number): Promise<InspectResult> {
    return new Promise((resolve) => {
      this.inspectWaiters.push({ id, resolve });
      this.worker.postMessage({ type: 'inspect', id });
    });
  }

  /** Stop the inspect stream (entity id 0 means none). */
  stopInspect(): void {
    this.inspectWaiters = [];
    this.lastInspect = null;
    this.worker.postMessage({ type: 'inspect', id: 0 });
  }

  /**
   * Stream the soil chunks and rooms of a nest row (protocol 5): one full `soil` message now,
   * then the changed chunks at 4 Hz, delivered to `onSoil`. Call when the nest view opens.
   */
  subscribeSoil(nest: number): void {
    this.worker.postMessage({ type: 'soilSubscribe', nest });
  }

  stopSoil(): void {
    this.worker.postMessage({ type: 'soilSubscribe', nest: SOIL_NO_NEST });
  }

  /** Read-only inspection of one nest cell, answered now and then at 4 Hz to `onCellInfo`. */
  inspectCell(nest: number, x: number, y: number): void {
    this.worker.postMessage({ type: 'inspectCell', nest, x, y });
  }

  stopInspectCell(): void {
    this.worker.postMessage({ type: 'inspectCell', nest: SOIL_NO_NEST, x: 0, y: 0 });
  }

  /**
   * Ask the worker for a save file (ADR-007). Resolves with the file, rejects when the worker
   * answers `save_failed`. A backend without a save writer rejects at once.
   */
  save(): Promise<SaveResult> {
    const requestId = ++this.saveRequestId;
    return new Promise((resolve, reject) => {
      this.saveWaiters.set(requestId, { resolve, reject });
      this.worker.postMessage({ type: 'save', requestId });
    });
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

  /**
   * Colony panel data (aggregates layout 2 and world objects format 2, decoded) at the status
   * rate (4 Hz). Each call gets a fresh object that the listener may keep. Toy scenarios also
   * deliver it, with `living: false` and zeroed panel words.
   */
  onColonyPanel(listener: (data: ColonyPanelData) => void): Unsubscribe {
    return this.panelEmitter.on(listener);
  }

  /** Newest panel data delivered to a `onColonyPanel` subscriber (null before the first). */
  get colonyPanel(): ColonyPanelData | null {
    return this.lastPanel;
  }

  /** Every `soil` message of the subscribed nest; the reader is valid for that message only. */
  onSoil(listener: (soil: SoilReader, tick: number) => void): Unsubscribe {
    return this.soilEmitter.on(listener);
  }

  /**
   * Every `occupancy` message of the subscribed nest (ADR-014 section 3, protocol 7): per-room
   * counts, sent right after the `soil` message whose room list it follows. The reader is valid
   * for that message only.
   */
  onOccupancy(listener: (occupancy: OccupancyReader, tick: number) => void): Unsubscribe {
    return this.occupancyEmitter.on(listener);
  }

  /**
   * Every `terrain` part (ADR-012 section 5), as the view's `setTerrain` takes it. The readers are
   * views into their messages and stay valid, so a view created later can be given the parts
   * from `terrainParts`.
   */
  onTerrain(listener: (part: TerrainReader) => void): Unsubscribe {
    return this.terrainEmitter.on(listener);
  }

  /** Every `water` message (at most 2 per second while water exists). */
  onWater(listener: (water: WaterMessage) => void): Unsubscribe {
    return this.waterEmitter.on(listener);
  }

  /** The parts of the newest terrain send received so far, in order (empty without a biome). */
  get terrainParts(): readonly TerrainReader[] {
    return this.heldTerrain;
  }

  /** The newest `water` message, or null. */
  get water(): WaterMessage | null {
    return this.lastWater;
  }

  /** Every `cellInfo` answer. */
  onCellInfo(listener: (result: CellInfoResult) => void): Unsubscribe {
    return this.cellInfoEmitter.on(listener);
  }

  /** What the worker reported when the run came from a save (null for a fresh run). */
  get loaded(): { tick: number; rebased: boolean } | null {
    return this.lastLoaded;
  }

  /** After a load (`init.load`): tick, and whether the embedded log was rebased. */
  onLoaded(listener: (tick: number, rebased: boolean) => void): Unsubscribe {
    return this.loadedEmitter.on(listener);
  }

  /** Every inspect answer (4 Hz while an id is set). */
  onInspect(listener: (result: InspectResult) => void): Unsubscribe {
    return this.inspectEmitter.on(listener);
  }

  /** Newest inspect answer, or null (none yet, or stopped). */
  get inspected(): InspectResult | null {
    return this.lastInspect;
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

  /** A skip to the next event ended or was refused: `(tick, event, detail)` (protocol 8). */
  onSkipEnd(listener: (tick: number, event: SkipEvent, detail: number) => void): Unsubscribe {
    return this.skipEndEmitter.on(listener);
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
        if (this.aggregateEmitter.size > 0 || this.panelEmitter.size > 0)
          this.emitAggregates(msg.tick);
        break;
      case 'fields':
        this.fieldEmitter.emit(msg.tick, decodeFieldMessage(msg.buffer));
        break;
      case 'terrain':
        try {
          const part = readTerrain(msg.buffer);
          if (part.partIndex === 0) this.heldTerrain = [];
          this.heldTerrain.push(part);
          this.terrainEmitter.emit(part);
        } catch (e) {
          this.errorEmitter.emit('bad_terrain', e instanceof Error ? e.message : String(e));
        }
        break;
      case 'water':
        try {
          this.lastWater = readWater(msg.buffer);
          this.waterEmitter.emit(this.lastWater);
        } catch (e) {
          this.errorEmitter.emit('bad_water', e instanceof Error ? e.message : String(e));
        }
        break;
      case 'world':
        this.lastWorld = decodeWorldObjects(msg.buffer);
        this.worldEmitter.emit(this.lastWorld);
        break;
      case 'inspect':
        this.onInspectMessage(msg);
        break;
      case 'soil':
        try {
          this.soilEmitter.emit(readSoil(msg.buffer), msg.tick);
        } catch (e) {
          this.errorEmitter.emit('bad_soil', e instanceof Error ? e.message : String(e));
        }
        break;
      case 'occupancy':
        try {
          this.occupancyEmitter.emit(readOccupancy(msg.buffer), msg.tick);
        } catch (e) {
          this.errorEmitter.emit('bad_occupancy', e instanceof Error ? e.message : String(e));
        }
        break;
      case 'cellInfo':
        this.cellInfoEmitter.emit({
          tick: msg.tick,
          nest: msg.nest,
          x: msg.x,
          y: msg.y,
          info: decodeCellInfo(msg.words),
        });
        break;
      case 'saved': {
        const w = this.saveWaiters.get(msg.requestId);
        this.saveWaiters.delete(msg.requestId);
        w?.resolve({ tick: msg.tick, file: msg.file });
        break;
      }
      case 'loaded':
        this.lastLoaded = { tick: msg.tick, rebased: msg.rebased };
        this.loadedEmitter.emit(msg.tick, msg.rebased);
        break;
      case 'skipEnd':
        this.skipEndEmitter.emit(msg.tick, msg.event, msg.detail);
        break;
      case 'intentAck':
        this.ackEmitter.emit(msg.seq, msg.tick, msg.kind);
        break;
      case 'log':
        this.logResolvers.shift()?.(msg.buffer);
        break;
      case 'error':
        if (msg.code === 'save_failed') {
          const first = this.saveWaiters.entries().next();
          if (first.done !== true) {
            this.saveWaiters.delete(first.value[0]);
            first.value[1].reject(new Error(msg.message));
          }
        }
        this.errorEmitter.emit(msg.code, msg.message);
        break;
      case 'ready':
        break;
    }
  }

  private onInspectMessage(msg: Extract<FromWorker, { type: 'inspect' }>): void {
    const result: InspectResult = {
      tick: msg.tick,
      id: msg.id,
      alive: msg.alive,
      info: decodeInspectWords(msg.words),
    };
    this.lastInspect = result;
    const waiting = this.inspectWaiters.filter((w) => w.id === msg.id);
    this.inspectWaiters = this.inspectWaiters.filter((w) => w.id !== msg.id);
    for (const w of waiting) w.resolve(result);
    this.inspectEmitter.emit(result);
  }

  private emitAggregates(tick: number): void {
    const frame = this.reader.acquire();
    if (frame === null) return;
    try {
      const agg = frame.latest.aggregates;
      this.aggregateEmitter.emit(agg, tick);
      if (this.panelEmitter.size > 0) {
        this.lastPanel = buildColonyPanelData(agg, tick, this.lastWorld);
        this.panelEmitter.emit(this.lastPanel);
      }
    } finally {
      this.reader.release();
    }
  }
}
