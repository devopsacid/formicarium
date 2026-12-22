import {
  AGGREGATE_BYTES,
  Agg,
  ColonyFlag,
  ENTITY_LAYOUT_VERSION,
  FoundingState,
  CELL_INFO_WORDS,
  HDR_FLAG_PAUSED,
  Hdr,
  INSPECT_WORDS,
  PHASE_COUNT,
  PROTOCOL_VERSION,
  WorldFlag,
  SNAPSHOT_LAYOUT_VERSION,
  SOIL_NO_NEST,
  SOIL_MAX_NEST_ROWS,
  SaveFormatError,
  SkipEvent,
  SkipWatch,
  skipCheckEvery,
  isLoadRefusal,
  encodeCellInfo,
  encodeWorldObjects,
  outsideCellInfo,
  type FocusIntent,
  type FromWorker,
  type Intent,
  type IntentPayload,
  type SlotViews,
  type ToWorker,
} from '@formicarium/protocol';
import {
  CopySnapshotWriter,
  SharedSnapshotWriter,
  type SnapshotWriter,
} from '@formicarium/protocol/bridge';
import type { SimBackend, SimBackendFactory } from './backend.ts';
import { FieldStreamer } from './field-stream.ts';
import { validateIntentPayload, type WorldBounds } from './intent-validate.ts';
import { Pacer } from './pacer.ts';
import { TerrainStreamer } from './terrain-stream.ts';
import { runReplay } from './replay-run.ts';
import { currentSaveBuild, packSave, unpackSave } from './save-host.ts';

/** Wall time spent on ticks in one loop iteration before yielding. */
export const BATCH_BUDGET_MS = 40;
export const STATUS_INTERVAL_MS = 250;
export const MAX_STEP_TICKS = 100;
/** Wall time of stepping per loop pass while skipping; the worker answers messages in between. */
export const SKIP_BUDGET_MS = 40;
/** While skipping, a snapshot is published at most this often (ms), so the view shows progress. */
export const SKIP_PUBLISH_MS = 100;
const TICK_AVG_ALPHA = 0.1;

export interface HostIO {
  post(message: FromWorker, transfer?: Transferable[]): void;
  /** Monotonic ms (performance.now in the worker). */
  now(): number;
}

function sameFocus(a: FocusIntent | null, b: FocusIntent): boolean {
  return (
    a !== null &&
    a.layer === b.layer &&
    a.cx0 === b.cx0 &&
    a.cy0 === b.cy0 &&
    a.cx1 === b.cx1 &&
    a.cy1 === b.cy1
  );
}

/** ADR-014 section 7: above 0.5 ms per pass the occupancy cadence drops to every second status round. */
const OCCUPANCY_EVERY = 2;

/**
 * The worker's logic without the worker globals, so it runs under Node tests: owns the
 * backend, paces ticks, stamps intents, publishes snapshots. `worker.ts` wires it to
 * `self` and a timer; call `loop()` every few ms.
 */
export class SimHost {
  private backend: SimBackend | null = null;
  private writer: SnapshotWriter | null = null;
  private copyWriter: CopySnapshotWriter | null = null;
  private readonly pacer = new Pacer();
  private seq = 0;
  private lastFocus: FocusIntent | null = null;
  private intentsApplied = 0;
  private lastTickUs = 0;
  private avgTickUs = 0;
  private nextStatusAt = 0;
  private capacity = 0;
  private readonly fields = new FieldStreamer();
  private readonly terrain = new TerrainStreamer();
  private lastWorld: Uint8Array | null = null;
  /** Entity id under inspection (0 = none); answered at the status rate. */
  private inspectId = 0;
  /** Nest row whose soil is streamed (`SOIL_NO_NEST` = none). */
  private soilNest: number = SOIL_NO_NEST;
  /** Status rounds since the last occupancy check (it runs every `OCCUPANCY_EVERY` rounds). */
  private occupancyRounds = 0;
  /** Cell under `inspectCell`, answered at the status rate. */
  private cellProbe: { nest: number; x: number; y: number } | null = null;
  /** A publish found no free buffer (copy mode); retry when one is back, also while paused. */
  private publishPending = false;
  /** World extent for intent validation (fixed at init). */
  private bounds: WorldBounds | null = null;
  /** A tick threw: pacing stopped for good, one error was posted. */
  private haltedBy: string | null = null;
  /** An `init.load` is being checked and inflated (the file is read asynchronously). */
  private loading = false;
  /** A skip to the next event runs (protocol 8): the pacer is bypassed, not changed. */
  private skipOn = false;
  private readonly skipWatch = new SkipWatch();
  private readonly skipAgg = new Int32Array(AGGREGATE_BYTES / 4);
  private skipSinceCheck = 0;
  private skipLastPublish = 0;
  /** A `nestSite` intent was accepted: the queen leaves LANDED on the next tick, so a skip may start. */
  private siteChosen = false;

  constructor(
    private readonly io: HostIO,
    private readonly createBackend: SimBackendFactory,
  ) {}

  /** Ticks completed (for tests and diagnostics). */
  get tick(): number {
    return this.backend?.nextTick ?? 0;
  }

  /** True once a tick threw; the run does not continue (the log can still be exported). */
  get halted(): boolean {
    return this.haltedBy !== null;
  }

  handle(message: ToWorker): void {
    try {
      switch (message.type) {
        case 'init':
          this.init(message);
          break;
        case 'intent':
          if (!this.halted) this.onIntent(message.intent);
          break;
        case 'returnBuffer':
          this.copyWriter?.returnBuffer(message.buffer);
          break;
        case 'step':
          if (!this.halted) this.onStep(message.ticks);
          break;
        case 'exportLog':
          this.onExportLog();
          break;
        case 'replay':
          this.io.post({
            type: 'replayResult',
            result: runReplay(new Uint8Array(message.log), () => this.io.now()),
          });
          break;
        case 'overlay':
          this.fields.setOverlay(message.colony, message.types);
          break;
        case 'inspect':
          this.onInspect(message.id);
          break;
        case 'soilSubscribe':
          this.onSoilSubscribe(message.nest);
          break;
        case 'inspectCell':
          this.onInspectCell(message.nest, message.x, message.y);
          break;
        case 'save':
          this.onSave(message.requestId);
          break;
        case 'skip':
          if (message.on) this.startSkip();
          else if (this.skipOn) this.endSkip(SkipEvent.CANCELLED, 0);
          break;
      }
    } catch (error) {
      this.fail('exception', error);
    }
  }

  /** One loop iteration: run due ticks, publish the last one, send status at 4 Hz. */
  loop(): void {
    const backend = this.backend;
    if (backend === null || this.halted) return;
    const start = this.io.now();
    let ran = 0;
    if (this.skipOn) {
      this.skipSlice(backend, start);
      return;
    }
    try {
      const due = this.pacer.begin(start);
      while (ran < due) {
        this.runTick(backend);
        ran++;
        if (this.io.now() - start > BATCH_BUDGET_MS) break;
      }
      this.pacer.consume(ran);
      if (ran > 0) this.publish();
      else if (this.publishPending && (this.copyWriter?.available ?? 1) > 0) this.publish();
      this.pumpFields(backend);
      this.pumpWater(backend);
    } catch (error) {
      this.halt(error);
      return;
    }
    if (start >= this.nextStatusAt) {
      this.nextStatusAt = start + STATUS_INTERVAL_MS;
      this.postStatus();
    }
  }

  private init(message: Extract<ToWorker, { type: 'init' }>): void {
    if (this.backend !== null || this.loading) {
      this.fail('already_initialised', new Error('init sent twice'));
      return;
    }
    if (message.protocolVersion !== PROTOCOL_VERSION) {
      this.io.post({
        type: 'error',
        code: 'protocol_version',
        message: `protocol ${String(message.protocolVersion)} != ${PROTOCOL_VERSION}`,
      });
      return;
    }
    if (message.load !== undefined) {
      this.loading = true;
      void this.initFromLoad(message, message.load);
      return;
    }
    const backend = this.createBackend(message.scenario);
    backend.init({
      seed: message.seed,
      scenario: message.scenario,
      ...(message.antCount === undefined ? {} : { antCount: message.antCount }),
      ...(message.predators === true ? { predators: true } : {}),
      data: message.data,
      capacity: message.capacity,
    });
    this.start(message, backend, false);
  }

  /**
   * `init.load` (ADR-007 section 4): check and inflate the file, build the run for its scenario,
   * let the backend restore it and compare the recomputed hash. A refusal posts `load_refused`
   * with the reason and leaves this host without a run (the client discards the worker).
   */
  private async initFromLoad(
    message: Extract<ToWorker, { type: 'init' }>,
    file: ArrayBuffer,
  ): Promise<void> {
    try {
      const { header, body } = await unpackSave(
        new Uint8Array(file),
        currentSaveBuild({ capacity: message.capacity }),
      );
      const backend = this.createBackend(header.id);
      if (backend.loadState === undefined) {
        throw new SaveFormatError('version', 'this backend cannot load saves yet');
      }
      backend.init({
        seed: header.seed,
        scenario: header.id,
        antCount: header.antCount,
        // the flag of the saved run (header word at byte 62); an older save has none (ADR-015)
        ...(((header.worldFlags ?? 0) & WorldFlag.PREDATORS) !== 0 ? { predators: true } : {}),
        data: message.data,
        capacity: message.capacity,
      });
      const result = backend.loadState({ header, body });
      if (result.hashA !== header.hashA || result.hashB !== header.hashB) {
        throw new SaveFormatError('hash_mismatch', 'the loaded state does not match its hash');
      }
      this.start(message, backend, true);
      this.io.post({
        type: 'loaded',
        tick: backend.nextTick,
        hashA: result.hashA,
        hashB: result.hashB,
        rebased: result.rebased,
      });
      this.postTerrain(backend); // the page resets on `loaded`: send the terrain again after it
    } catch (error) {
      const refused = error instanceof SaveFormatError && isLoadRefusal(error.reason);
      this.io.post({
        type: 'error',
        code: 'load_refused',
        reason: refused ? error.reason : 'corrupt',
        message: error instanceof Error ? error.message : String(error),
      });
    } finally {
      this.loading = false;
    }
  }

  /** `save`: copy the state now (between ticks, the only pause), compress and post later. */
  private onSave(requestId: number): void {
    const backend = this.backend;
    const fail = (message: string): void =>
      this.io.post({ type: 'error', code: 'save_failed', message });
    if (backend === null || backend.saveState === undefined) {
      fail('save is not supported by this backend yet');
      return;
    }
    let snap;
    try {
      snap = backend.saveState();
    } catch (error) {
      fail(error instanceof Error ? error.message : String(error));
      return;
    }
    packSave(snap).then(
      (file) => {
        const buffer = file.buffer as ArrayBuffer;
        this.io.post({ type: 'saved', requestId, tick: snap.tick, file: buffer }, [buffer]);
      },
      (error: unknown) => fail(error instanceof Error ? error.message : String(error)),
    );
  }

  private start(
    message: Extract<ToWorker, { type: 'init' }>,
    backend: SimBackend,
    isLoad: boolean,
  ): void {
    if (backend.capacity !== message.capacity) {
      throw new Error(`backend capacity ${backend.capacity} != ${message.capacity}`);
    }
    this.backend = backend;
    this.capacity = message.capacity;
    const objects = backend.readWorldObjects();
    this.bounds = { widthPu: objects.widthPu, heightPu: objects.heightPu };
    if (message.bridge === 'shared') {
      this.writer = new SharedSnapshotWriter(message.sab, message.capacity);
    } else {
      const copy = new CopySnapshotWriter(message.capacity, (tick, buffer) =>
        this.io.post({ type: 'snapshot', tick, buffer }, [buffer]),
      );
      this.copyWriter = copy;
      this.writer = copy;
    }
    // a loaded run starts paused
    const startPaused = isLoad || backend.startsPaused === true;
    this.pacer.setPaused(startPaused, this.io.now());
    this.writer?.setPaused(startPaused);
    this.io.post({
      type: 'ready',
      protocolVersion: PROTOCOL_VERSION,
      snapshotLayoutVersion: SNAPSHOT_LAYOUT_VERSION,
      entityLayoutVersion: ENTITY_LAYOUT_VERSION,
      capacity: message.capacity,
      bridge: message.bridge,
      canSave: backend.saveState !== undefined,
      ...(backend.readTerrain?.() ? { terrain: true } : {}),
      predators: backend.predators === true,
    });
    this.pumpWorld(true);
    if (!isLoad) this.postTerrain(backend); // a load sends it after `loaded` instead
    this.publish(); // tick 0, so the renderer has something before the first tick
    this.nextStatusAt = this.io.now();
  }

  private runTick(backend: SimBackend): void {
    const t0 = this.io.now();
    backend.step();
    const us = Math.max(0, Math.round((this.io.now() - t0) * 1000));
    this.lastTickUs = us;
    this.avgTickUs =
      this.avgTickUs === 0
        ? us
        : Math.round(this.avgTickUs + (us - this.avgTickUs) * TICK_AVG_ALPHA);
  }

  private onIntent(payload: IntentPayload): void {
    const backend = this.backend;
    if (backend === null || this.bounds === null) return;
    // Validate before stamping: a rejected intent changes nothing (no seq, no log, no state).
    const problem = validateIntentPayload(payload, this.bounds);
    if (problem !== null) {
      const kind = (payload as { kind?: unknown } | null)?.kind;
      const label = typeof kind === 'string' ? kind : 'intent';
      this.io.post({ type: 'error', code: 'bad_intent', message: `${label}: ${problem}` });
      return;
    }
    if (payload.kind === 'focus') {
      if (sameFocus(this.lastFocus, payload)) return; // dropped before stamping
      this.lastFocus = payload;
      this.fields.setFocus(payload);
    }
    const prevSeq = this.seq;
    const intent: Intent = {
      ...payload,
      tick: backend.nextTick,
      seq: (this.seq = (this.seq + 1) >>> 0),
    };
    // The backend logs the intent and queues it together or not at all (see its applyIntent).
    // A refusal (the sim rejected it, for example a brush for a colony the player does not
    // control) is reported as bad_intent: no ack, no sequence number, no pacer change.
    if (!backend.applyIntent(intent)) {
      this.seq = prevSeq;
      this.io.post({
        type: 'error',
        code: 'bad_intent',
        message: `${intent.kind}: refused by the simulation`,
      });
      return;
    }
    this.intentsApplied++;
    if (intent.kind === 'nestSite') this.siteChosen = true;
    // a pause or a speed choice ends a skip before it takes effect (the skip is not an input)
    if (this.skipOn && (intent.kind === 'speed' || intent.kind === 'pause'))
      this.endSkip(SkipEvent.CANCELLED, 0);
    if (intent.kind === 'speed') this.pacer.setLevel(intent.level);
    else if (intent.kind === 'pause') {
      this.pacer.setPaused(intent.paused, this.io.now());
      this.writer?.setPaused(intent.paused);
    }
    this.io.post({ type: 'intentAck', seq: intent.seq, tick: intent.tick, kind: intent.kind });
    if (intent.kind === 'pause' || intent.kind === 'speed') {
      // Re-publish so the header shows the new speed and paused flag at once.
      this.publish();
      this.postStatus();
    }
  }

  private onStep(ticks: number): void {
    const backend = this.backend;
    if (backend === null || !this.pacer.paused || this.skipOn) return;
    const n = Math.min(Math.max(Math.trunc(ticks), 0), MAX_STEP_TICKS);
    if (n === 0) return;
    try {
      for (let i = 0; i < n; i++) this.runTick(backend);
    } catch (error) {
      this.halt(error);
      return;
    }
    this.publish();
    this.postStatus();
  }

  /** `inspect` request: 0 stops; otherwise answer now and then at every status message. */
  private onInspect(id: number): void {
    if (!Number.isInteger(id) || id < 0 || id > 0xffffffff) {
      this.io.post({ type: 'error', code: 'bad_intent', message: 'inspect: bad entity id' });
      return;
    }
    this.inspectId = id;
    if (id !== 0) this.postInspect();
  }

  private postInspect(): void {
    const backend = this.backend;
    if (backend === null || this.inspectId === 0) return;
    const words = new Int32Array(INSPECT_WORDS);
    const alive = backend.readInspect?.(this.inspectId, words) ?? false;
    if (!alive) words.fill(0);
    this.io.post({ type: 'inspect', tick: backend.nextTick, id: this.inspectId, alive, words });
  }

  /** `soilSubscribe`: answer in full now, then send the dirty chunks at the status rate. */
  private onSoilSubscribe(nest: number): void {
    if (
      nest !== SOIL_NO_NEST &&
      !(Number.isInteger(nest) && nest >= 0 && nest < SOIL_MAX_NEST_ROWS)
    ) {
      this.io.post({ type: 'error', code: 'bad_intent', message: 'soilSubscribe: bad nest row' });
      return;
    }
    this.soilNest = nest;
    if (nest !== SOIL_NO_NEST) {
      this.postSoil(true);
      this.occupancyRounds = 0;
      this.postOccupancy(true);
    }
  }

  private postSoil(full: boolean): void {
    const backend = this.backend;
    if (backend === null || this.soilNest === SOIL_NO_NEST) return;
    const buffer = backend.readSoil?.(this.soilNest, full) ?? null;
    if (buffer !== null) this.io.post({ type: 'soil', tick: backend.nextTick, buffer }, [buffer]);
  }

  /**
   * ADR-014 section 3: the per-room counts of the subscribed nest, right after the `soil` message
   * of the same moment (no tick runs between them, so room ids match). Sent on subscribe and,
   * when the counts changed, every `OCCUPANCY_EVERY` status rounds (2 Hz; measured cost, ADR-014 addendum).
   */
  private postOccupancy(force: boolean): void {
    const backend = this.backend;
    if (backend === null || this.soilNest === SOIL_NO_NEST) return;
    const buffer = backend.readOccupancy?.(this.soilNest, force) ?? null;
    if (buffer !== null)
      this.io.post({ type: 'occupancy', tick: backend.nextTick, buffer }, [buffer]);
  }

  /** `inspectCell`: `SOIL_NO_NEST` stops; otherwise answer now and then at every status message. */
  private onInspectCell(nest: number, x: number, y: number): void {
    if (nest === SOIL_NO_NEST) {
      this.cellProbe = null;
      return;
    }
    const ok =
      Number.isInteger(nest) &&
      nest >= 0 &&
      nest < SOIL_MAX_NEST_ROWS &&
      Number.isInteger(x) &&
      Number.isInteger(y) &&
      Math.abs(x) < 32768 &&
      Math.abs(y) < 32768;
    if (!ok) {
      this.io.post({ type: 'error', code: 'bad_intent', message: 'inspectCell: bad cell' });
      return;
    }
    this.cellProbe = { nest, x, y };
    this.postCellInfo();
  }

  private postCellInfo(): void {
    const backend = this.backend;
    const p = this.cellProbe;
    if (backend === null || p === null) return;
    const words = new Int32Array(CELL_INFO_WORDS);
    if (!(backend.readCellInfo?.(p.nest, p.x, p.y, words) ?? false))
      encodeCellInfo(outsideCellInfo(), words);
    this.io.post({
      type: 'cellInfo',
      tick: backend.nextTick,
      nest: p.nest,
      x: p.x,
      y: p.y,
      words,
    });
  }

  private onExportLog(): void {
    const backend = this.backend;
    if (backend === null) return;
    const buffer = backend.exportLog();
    this.io.post({ type: 'log', buffer }, [buffer]);
  }

  private publish(): void {
    const backend = this.backend;
    const writer = this.writer;
    if (backend === null || writer === null) return;
    const slot = writer.begin();
    if (slot === null) {
      this.publishPending = true; // skipped; counted by the writer, shown in aggregate 203
      return;
    }
    this.publishPending = false;
    this.fillSlot(backend, slot, writer);
    writer.commit();
  }

  private fillSlot(backend: SimBackend, slot: SlotViews, writer: SnapshotWriter): void {
    backend.writeSnapshot(slot);
    backend.writeAggregates(slot.aggregates);
    const h = slot.header;
    h[Hdr.FLAGS] =
      ((h[Hdr.FLAGS] as number) & ~HDR_FLAG_PAUSED) | (this.pacer.paused ? HDR_FLAG_PAUSED : 0);
    h[Hdr.SPEED] = this.pacer.level;
    const a = slot.aggregates;
    a[Agg.LAST_TICK_US] = this.lastTickUs;
    a[Agg.AVG_TICK_US] = this.avgTickUs;
    a[Agg.LAG_TICKS] = this.pacer.lagTicks;
    a[Agg.SKIPPED_PUBLISHES] = writer.skipped;
    a[Agg.INTENTS_APPLIED] = this.intentsApplied;
    const phases = backend.phaseMicros?.();
    if (phases) {
      for (let p = 0; p < PHASE_COUNT; p++)
        a[Agg.PHASE_US_FIRST + p] = Math.round(phases[p] as number);
    }
  }

  private pumpFields(backend: SimBackend): void {
    const buffer = this.fields.poll(this.io.now(), backend.nextTick, backend);
    if (buffer !== null) this.io.post({ type: 'fields', tick: backend.nextTick, buffer }, [buffer]);
  }

  /** Terrain parts (protocol 6) and the first water plane; nothing for a run without a biome. */
  private postTerrain(backend: SimBackend): void {
    const src = backend.readTerrain?.() ?? null;
    if (src === null) return;
    for (const buffer of this.terrain.terrainParts(src))
      this.io.post({ type: 'terrain', buffer }, [buffer]);
    this.pumpWater(backend);
  }

  /** Water plane at most at 2 Hz and only when it changed. */
  private pumpWater(backend: SimBackend): void {
    const src = backend.readTerrain?.() ?? null;
    if (src === null) return;
    const buffer = this.terrain.pollWater(this.io.now(), src);
    if (buffer !== null) this.io.post({ type: 'water', tick: backend.nextTick, buffer }, [buffer]);
  }

  /** Post the world objects if they differ from the last post (always when `force`). */
  private pumpWorld(force = false): void {
    const backend = this.backend;
    if (backend === null) return;
    const buffer = encodeWorldObjects(backend.readWorldObjects());
    const bytes = new Uint8Array(buffer);
    const last = this.lastWorld;
    if (
      !force &&
      last !== null &&
      last.length === bytes.length &&
      last.every((b, i) => b === bytes[i])
    ) {
      return;
    }
    this.lastWorld = bytes.slice();
    this.io.post({ type: 'world', tick: backend.nextTick, buffer }, [buffer]);
  }

  private postStatus(): void {
    this.pumpWorld();
    this.postSoil(false);
    if (++this.occupancyRounds >= OCCUPANCY_EVERY) {
      this.occupancyRounds = 0;
      this.postOccupancy(false);
    }
    this.postInspect();
    this.postCellInfo();
    this.io.post({
      type: 'status',
      tick: this.tick,
      speed: this.pacer.level,
      paused: this.pacer.paused,
      lagTicks: this.pacer.lagTicks,
      tickMsAvg: this.avgTickUs / 1000,
      ...(this.skipOn ? { skipping: true } : {}),
    });
  }

  /**
   * `skip` on (protocol 8): run ticks as fast as the time slices allow until the stop rule
   * (`SkipWatch`) finds an event. Refused while the queen waits for a nest site (only the player
   * ends that) and after the colony ended. The pacer is left alone, so the speed or the pause
   * the player had comes back by itself; nothing is logged.
   */
  private startSkip(): void {
    const backend = this.backend;
    if (this.skipOn) return;
    if (backend === null || this.halted) {
      this.io.post({ type: 'skipEnd', tick: this.tick, event: SkipEvent.UNAVAILABLE, detail: 0 });
      return;
    }
    const agg = this.skipAgg;
    backend.writeAggregates(agg);
    if (((agg[Agg.COLONY_FLAGS] as number) & ColonyFlag.LIVING_MODEL) !== 0) {
      const founding = agg[Agg.FOUNDING_STATE] as number;
      if (founding === FoundingState.ENDED) {
        this.io.post({
          type: 'skipEnd',
          tick: this.tick,
          event: SkipEvent.COLONY_ENDED,
          detail: 0,
        });
        return;
      }
      if (
        founding === FoundingState.LANDED &&
        !this.siteChosen &&
        (backend.readWorldObjects().nests ?? []).length === 0
      ) {
        this.io.post({ type: 'skipEnd', tick: this.tick, event: SkipEvent.NEEDS_SITE, detail: 0 });
        return;
      }
    }
    this.skipWatch.begin(agg, backend.nextTick);
    this.skipOn = true;
    this.skipSinceCheck = 0;
    this.skipLastPublish = this.io.now();
    this.postStatus();
  }

  /** One loop pass of a skip: step for at most `SKIP_BUDGET_MS`, look for an event every few ticks. */
  private skipSlice(backend: SimBackend, start: number): void {
    let event: SkipEvent = SkipEvent.NONE;
    try {
      for (;;) {
        this.runTick(backend);
        if (++this.skipSinceCheck >= skipCheckEvery) {
          this.skipSinceCheck = 0;
          backend.writeAggregates(this.skipAgg);
          event = this.skipWatch.check(this.skipAgg, backend.nextTick);
          if (event !== SkipEvent.NONE) break;
        }
        if (this.io.now() - start > SKIP_BUDGET_MS) break;
      }
      if (event !== SkipEvent.NONE || start - this.skipLastPublish >= SKIP_PUBLISH_MS) {
        this.skipLastPublish = start;
        this.publish();
      }
      this.pumpFields(backend);
      this.pumpWater(backend);
    } catch (error) {
      this.halt(error);
      return;
    }
    if (event !== SkipEvent.NONE) {
      this.endSkip(event, this.skipWatch.detail);
      return;
    }
    if (start >= this.nextStatusAt) {
      this.nextStatusAt = start + STATUS_INTERVAL_MS;
      this.postStatus();
    }
  }

  /** Leave skip mode: the pacer restarts from now (no catch-up burst), one `skipEnd`, a fresh view. */
  private endSkip(event: SkipEvent, detail: number): void {
    if (!this.skipOn) return;
    this.skipOn = false;
    this.pacer.setPaused(this.pacer.paused, this.io.now());
    this.io.post({ type: 'skipEnd', tick: this.tick, event, detail });
    this.publish();
    this.postStatus();
  }

  /** First tick failure: stop pacing, show the run as paused, post exactly one error. */
  private halt(error: unknown): void {
    if (this.haltedBy !== null) return;
    this.haltedBy = error instanceof Error ? error.message : String(error);
    if (this.skipOn) {
      this.skipOn = false;
      this.io.post({ type: 'skipEnd', tick: this.tick, event: SkipEvent.UNAVAILABLE, detail: 0 });
    }
    this.pacer.setPaused(true, this.io.now());
    this.writer?.setPaused(true);
    this.fail('tick', error);
    try {
      this.publish();
      this.postStatus();
    } catch {
      // The state may be what threw; the error above is what matters.
    }
  }

  private fail(code: string, error: unknown): void {
    this.io.post({
      type: 'error',
      code,
      message: error instanceof Error ? error.message : String(error),
    });
  }

  /** Capacity the host was initialised with (0 before init). */
  get entityCapacity(): number {
    return this.capacity;
  }
}
