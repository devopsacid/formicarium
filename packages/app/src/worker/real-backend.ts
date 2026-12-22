import {
  EntityFlag,
  KindCode,
  SaveFormatError,
  WorkerVisual,
  packVisual,
  HDR_FLAG_REDUCED_DETAIL,
  Hdr,
  PHASE_COUNT,
  TICKS_PER_DAY,
  decodeFieldKey,
  FIELD_CHUNK_BYTES,
  type Intent,
  PheromoneType,
  type SlotViews,
  type WorldObjects,
} from '@formicarium/protocol';
import {
  Carried,
  buildWorldObjects,
  dataHashFor,
  Flag,
  InputLogWriter,
  NEST_LAYER_BASE,
  STARVING_FLAG,
  readInspect,
  applyAndLogIntent,
  captureSave,
  createScenarioSim,
  restoreSave,
  writeAggregates,
  writeAnimalRows,
  writeWarEntityBits,
  brushColonyAllowed,
  type Colony,
} from '@formicarium/sim';
import { NestStream } from './nest-stream.ts';
import { OccupancyStream } from './occupancy-stream.ts';
import type { TerrainSource } from './terrain-stream.ts';
import type {
  LoadResult,
  LoadedSave,
  SaveSnapshot,
  SimBackend,
  SimInitOptions,
} from './backend.ts';

/**
 * Display scale per field type: the value (sim units) shown at full brightness. It is a
 * render-side choice, separate from the sim's `maxUnits` (100), which no ant ever reaches:
 * against that scale one ant's deposit (1 unit) or the nest's home trail (0.05 to 1 unit)
 * came out as 1.1:1 against the ground. Display bytes are `255 * sqrt(v / scale)`.
 */
export const DISPLAY_MAX_UNITS = { foodTrail: 6, home: 3, noEntry: 6, alarm: 6 } as const;

/** Sim `flags` column bit 4, `STARVING_FLAG` of the sim package. */
export const SIM_STARVING_FLAG: number = STARVING_FLAG;

/** Smoothing of the per-phase time (about the last 20 ticks). */
const PHASE_ALPHA = 0.05;

export interface RealBackendOptions {
  /** Monotonic ms, for the per-phase timing. Defaults to `performance.now`. */
  now?: () => number;
}

/**
 * `SimBackend` over the real kernel (`packages/sim`): the scenario's colony, snapshot columns,
 * aggregates, world objects, field chunk encoding for the overlay and the input log of the
 * run. Lives in the worker path only (the main thread never imports `sim`).
 */
export class SimBackendReal implements SimBackend {
  capacity = 0;
  /** Chunk keys the sim reported freed (drained from the sim's list; cumulative count). */
  freedChunkCount = 0;

  private colony: Colony | null = null;
  private nest: NestStream | null = null;
  private occupancy: OccupancyStream | null = null;
  private log: InputLogWriter | null = null;
  /** Initial ant count of the run (the log and save headers carry it). */
  private antCount = 0;
  private readonly now: () => number;
  /** Display scale per field type id (units at full brightness). */
  private readonly displayMax = new Float64Array(16);
  private readonly phaseT0 = new Float64Array(PHASE_COUNT);
  private readonly phaseNow = new Float64Array(PHASE_COUNT);
  private readonly phaseAvg = new Float64Array(PHASE_COUNT);
  private phaseSeen = false;

  constructor(options: RealBackendOptions = {}) {
    this.now = options.now ?? ((): number => performance.now());
  }

  get nextTick(): number {
    return this.colony?.sim.nextTick ?? 0;
  }

  /** The run has predators (ADR-015): the flag was set at `init` and the sim built them. */
  get predators(): boolean {
    return this.colony !== null && this.colony.predators !== null;
  }

  private get c(): Colony {
    if (this.colony === null) throw new Error('backend not initialised');
    return this.colony;
  }

  init(options: SimInitOptions): void {
    const seed = options.seed >>> 0;
    const antCount =
      options.antCount === undefined ? undefined : Math.min(options.antCount, options.capacity);
    const colony = createScenarioSim({
      seed,
      scenario: options.scenario,
      capacity: options.capacity,
      ...(antCount === undefined ? {} : { antCount }),
      ...(options.predators === true ? { predators: true } : {}),
    });
    this.colony = colony;
    this.nest = new NestStream(colony);
    this.occupancy = new OccupancyStream(colony);
    this.capacity = options.capacity;
    const types = colony.tuning.fields;
    this.displayMax[types.foodTrail.typeId] = DISPLAY_MAX_UNITS.foodTrail;
    this.displayMax[types.home.typeId] = DISPLAY_MAX_UNITS.home;
    this.displayMax[types.noEntry.typeId] = DISPLAY_MAX_UNITS.noEntry;
    // war alarm field (ADR-011): protocol type id 2; no toy scenario has such a field
    this.displayMax[PheromoneType.Alarm] = DISPLAY_MAX_UNITS.alarm;
    this.antCount = antCount ?? colony.scenario.antCount;
    this.log = new InputLogWriter({
      seed,
      dataHash: dataHashFor(colony.scenario.id, undefined, {
        predators: colony.predators !== null,
      }),
      capacity: options.capacity,
      antCount: this.antCount,
      scenario: colony.scenario.id,
      worldFlags: colony.worldFlags,
    });
    this.#logCheckpoints(this.log);
    colony.sim.phaseHook = (phase, begin): void => {
      const t = this.now();
      if (begin) this.phaseT0[phase] = t;
      else this.phaseNow[phase] = (t - (this.phaseT0[phase] as number)) * 1000;
    };
  }

  #logCheckpoints(log: InputLogWriter): void {
    this.c.sim.onCheckpoint = (tick, a, b): void => log.appendCheckpoint(tick, a, b);
  }

  /** Copy the state at this tick boundary (ADR-007 sections 2 and 3.2). */
  saveState(): SaveSnapshot {
    return captureSave(this.c, { antCount: this.antCount, log: this.log });
  }

  /**
   * Restore a verified file into the run `init` built for its scenario (ADR-007 section 4, steps
   * 3 to 7). The log goes on from the file's prefix, so a log exported later still replays from
   * its start (or from this save when it was rebased).
   */
  loadState(file: LoadedSave): LoadResult {
    const h = file.header;
    if (h.setupKind !== 0)
      throw new SaveFormatError('version', 'composed setups are not saved by this build yet');
    if (this.c.sim.world.dataHash !== h.dataHash)
      throw new SaveFormatError('data_hash', 'the save was made with another data bundle');
    const result = restoreSave(this.c, { body: file.body, hashA: h.hashA, hashB: h.hashB });
    this.log = result.log;
    this.#logCheckpoints(result.log);
    return { hashA: result.hashA, hashB: result.hashB, rebased: result.rebased };
  }

  applyIntent(intent: Intent): boolean {
    // The sim validates, logs and queues as one step: an intent is never applied unlogged and a
    // refused one changes neither the log nor the sim (the host has already validated it).
    // A brush for a colony the player does not lead never reaches the sim or the log: the host
    // answers with bad_intent (ADR-011 section 3.7 and 6).
    if (intent.kind === 'brush' && !brushColonyAllowed(this.c, intent.colony)) return false;
    const t = this.c.tables;
    const why = applyAndLogIntent(this.c.sim, this.log, intent, {
      widthPu: t.widthPu,
      heightPu: t.heightPu,
      colonyCount: this.c.scenario.colonyCount,
      predators: this.c.predators !== null,
    });
    return why === null;
  }

  step(): void {
    this.c.sim.step();
    const avg = this.phaseAvg;
    const cur = this.phaseNow;
    if (!this.phaseSeen) {
      avg.set(cur);
      this.phaseSeen = true;
    } else {
      for (let p = 0; p < PHASE_COUNT; p++) {
        avg[p] = (avg[p] as number) + ((cur[p] as number) - (avg[p] as number)) * PHASE_ALPHA;
      }
    }
  }

  phaseMicros(): Float64Array {
    return this.phaseAvg;
  }

  writeSnapshot(slot: SlotViews): void {
    const { sim } = this.c;
    const ants = sim.world.ants;
    const n = ants.hwm;
    const cols = ants.cols;
    slot.posX.set(cols.posX.subarray(0, n));
    slot.posY.set(cols.posY.subarray(0, n));
    slot.heading.set(cols.heading.subarray(0, n));
    slot.gen.set(cols.gen.subarray(0, n));
    slot.layer.set(cols.layer.subarray(0, n));
    slot.colony.set(cols.colony.subarray(0, n));
    const src = cols.flags;
    const carried = cols.carriedType;
    const out = slot.flags;
    const visual = slot.visual;
    // Toy scenarios have workers only: the visual code says whether the worker carries food
    // (protocol visual codes, ADR-008 i.3). A living colony takes the sim's own `visualCode`.
    const tasks = this.c.tasks;
    const carrying = packVisual(KindCode.WORKER, WorkerVisual.CARRYING_SUGAR);
    const outbound = packVisual(KindCode.WORKER, WorkerVisual.FORAGE_OUTBOUND);
    for (let i = 0; i < n; i++) {
      const f = src[i] as number;
      const carries = carried[i] === Carried.FOOD;
      out[i] =
        (f & Flag.ALIVE) === 0
          ? 0
          : EntityFlag.ALIVE |
            (carries ? EntityFlag.CARRYING : 0) |
            ((f & Flag.FAR) !== 0 ? EntityFlag.FAR : 0) |
            ((f & SIM_STARVING_FLAG) !== 0 ? EntityFlag.STARVING : 0);
      // a living colony names every kind (queen, brood, corpse) and task; the toy scenarios have workers only
      visual[i] =
        tasks !== null && (f & Flag.ALIVE) !== 0
          ? tasks.visualCode(i)
          : carries
            ? carrying
            : outbound;
    }
    // war scenarios: fighting and injured bits, guard and carry visuals, carried corpses
    writeWarEntityBits(this.c, out, visual, slot.carried, n);
    // predators (ADR-015): the animal rows of layout 6; zero rows without the flag
    writeAnimalRows(this.c, slot.animals);
    const h = slot.header;
    h[Hdr.TICK] = sim.nextTick;
    h[Hdr.HWM] = n;
    h[Hdr.LIVE_COUNT] = ants.liveCount;
    h[Hdr.FLAGS] = sim.world.reducedDetail ? HDR_FLAG_REDUCED_DETAIL : 0;
    h[Hdr.TICK_OF_DAY] = sim.nextTick % TICKS_PER_DAY;
  }

  writeAggregates(out: Int32Array): void {
    writeAggregates(this.c, out);
  }

  readInspect(id: number, out: Int32Array): boolean {
    return readInspect(this.c, id, out);
  }

  /** The biome's terrain view (read-only, the same object each call); null for a toy scenario. */
  readTerrain(): TerrainSource | null {
    return this.c.terrain?.view() ?? null;
  }

  readWorldObjects(): WorldObjects {
    const w = buildWorldObjects(this.c.tables, this.c.nests);
    // A founding run keeps a row for the queen's nest (and a spare) before she has dug one: the
    // world lists only the nests that exist, so the client has no nest view until she digs in.
    // The `layer` of an entry names its row (layer = 2 + row), so dropping rows moves nothing.
    const { nests } = this.c;
    const exists = (row: number): boolean => nests.active[row] === 1 || nests.soil.isFilled(row);
    return w.nests === undefined
      ? w
      : { ...w, nests: w.nests.filter((n) => exists(n.layer - NEST_LAYER_BASE)) };
  }

  /** Soil chunks and rooms of a nest row (protocol 5); null for a toy scenario or a row without a section. */
  readSoil(nest: number, full: boolean): ArrayBuffer | null {
    return this.nest?.read(nest, full) ?? null;
  }

  /** Occupancy of a nest row (protocol 7, ADR-014); null for a toy scenario, a row without a section, or no change. */
  readOccupancy(nest: number, force: boolean): ArrayBuffer | null {
    return this.occupancy?.read(nest, force) ?? null;
  }

  readCellInfo(nest: number, x: number, y: number, out: Int32Array): boolean {
    return this.nest?.cell(nest, x, y, out) ?? false;
  }

  forEachFieldChunk(
    colony: number,
    types: readonly PheromoneType[],
    visit: (key: number, lastUpdateTick: number) => void,
  ): void {
    const fields = this.c.fields;
    // Per type the sim enumerates in ascending key order, and the type is the major part of
    // the key after layer and colony, so ascending types give ascending keys overall.
    const sorted = [...types].sort((a, b) => a - b);
    for (const type of sorted) {
      // The streamer finds removed chunks by their absence; draining only empties the sim's list.
      fields.drainFreedChunks(colony, type, () => {
        this.freedChunkCount++;
      });
      fields.forEachChunk(colony, type, (key, _data, last) => visit(key, last));
    }
  }

  encodeFieldChunk(key: number, out: Uint8Array): boolean {
    const fields = this.c.fields;
    const data = fields.readChunk(key);
    if (data === undefined) return false;
    const type = decodeFieldKey(key).type;
    const vmax = this.displayMax[type] || 1;
    const decay = fields.chunkDecayFactor(key, this.c.sim.nextTick);
    // byte = min(255, round(255 * sqrt(min(v, vmax) / vmax))), v the value decayed to nextTick
    const k = decay / vmax;
    for (let i = 0; i < FIELD_CHUNK_BYTES; i++) {
      const raw = data[i] as number;
      if (raw <= 0) {
        out[i] = 0;
        continue;
      }
      const r = raw * k;
      out[i] = r >= 1 ? 255 : Math.min(255, Math.round(255 * Math.sqrt(r)));
    }
    return true;
  }

  exportLog(): ArrayBuffer {
    const { sim } = this.c;
    const lanes = sim.hash();
    const bytes = (this.log as InputLogWriter).finishWithEnd(
      sim.nextTick,
      lanes[0] as number,
      lanes[1] as number,
    );
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  }
}
