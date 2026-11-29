import {
  Agg,
  ENTITY_LAYOUT_VERSION,
  CELL_INFO_WORDS,
  HDR_FLAG_PAUSED,
  Hdr,
  INSPECT_WORDS,
  PHASE_COUNT,
  PROTOCOL_VERSION,
  SNAPSHOT_LAYOUT_VERSION,
  SOIL_NO_NEST,
  SOIL_MAX_NEST_ROWS,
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
import { runReplay } from './replay-run.ts';

/** Wall time spent on ticks in one loop iteration before yielding. */
export const BATCH_BUDGET_MS = 40;
export const STATUS_INTERVAL_MS = 250;
export const MAX_STEP_TICKS = 100;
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
  private lastWorld: Uint8Array | null = null;
  /** Entity id under inspection (0 = none); answered at the status rate. */
  private inspectId = 0;
  /** Nest row whose soil is streamed (`SOIL_NO_NEST` = none). */
  private soilNest: number = SOIL_NO_NEST;
  /** Cell under `inspectCell`, answered at the status rate. */
  private cellProbe: { nest: number; x: number; y: number } | null = null;
  /** A publish found no free buffer (copy mode); retry when one is back, also while paused. */
  private publishPending = false;
  /** World extent for intent validation (fixed at init). */
  private bounds: WorldBounds | null = null;
  /** A tick threw: pacing stopped for good, one error was posted. */
  private haltedBy: string | null = null;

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
          // The sim has no save writer yet (ADR-007 lane M2-S); the request is answered, not dropped.
          this.io.post({
            type: 'error',
            code: 'save_failed',
            message: 'save is not supported by this backend yet',
          });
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
    if (this.backend !== null) {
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
      this.io.post({
        type: 'error',
        code: 'load_refused',
        reason: 'version',
        message: 'load is not supported by this backend yet',
      });
      return;
    }
    const backend = this.createBackend(message.scenario);
    backend.init({
      seed: message.seed,
      scenario: message.scenario,
      ...(message.antCount === undefined ? {} : { antCount: message.antCount }),
      data: message.data,
      capacity: message.capacity,
    });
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
    this.pacer.setPaused(false, this.io.now());
    this.io.post({
      type: 'ready',
      protocolVersion: PROTOCOL_VERSION,
      snapshotLayoutVersion: SNAPSHOT_LAYOUT_VERSION,
      entityLayoutVersion: ENTITY_LAYOUT_VERSION,
      capacity: message.capacity,
      bridge: message.bridge,
    });
    this.pumpWorld(true);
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
    const intent: Intent = {
      ...payload,
      tick: backend.nextTick,
      seq: (this.seq = (this.seq + 1) >>> 0),
    };
    // The backend logs the intent and queues it together or not at all (see its applyIntent).
    if (backend.applyIntent(intent)) this.intentsApplied++;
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
    if (backend === null || !this.pacer.paused) return;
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
    if (nest !== SOIL_NO_NEST) this.postSoil(true);
  }

  private postSoil(full: boolean): void {
    const backend = this.backend;
    if (backend === null || this.soilNest === SOIL_NO_NEST) return;
    const buffer = backend.readSoil?.(this.soilNest, full) ?? null;
    if (buffer !== null) this.io.post({ type: 'soil', tick: backend.nextTick, buffer }, [buffer]);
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
    this.postInspect();
    this.postCellInfo();
    this.io.post({
      type: 'status',
      tick: this.tick,
      speed: this.pacer.level,
      paused: this.pacer.paused,
      lagTicks: this.pacer.lagTicks,
      tickMsAvg: this.avgTickUs / 1000,
    });
  }

  /** First tick failure: stop pacing, show the run as paused, post exactly one error. */
  private halt(error: unknown): void {
    if (this.haltedBy !== null) return;
    this.haltedBy = error instanceof Error ? error.message : String(error);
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
