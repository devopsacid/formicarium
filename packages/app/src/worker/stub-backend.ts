import {
  Agg,
  EntityFlag,
  FIELD_CELL_PU,
  FIELD_CHUNK_BYTES,
  FIELD_CHUNK_CELLS,
  HDR_FLAG_REDUCED_DETAIL,
  Hdr,
  PU_PER_CM,
  TICKS_PER_DAY,
  decodeFieldKey,
  fieldKey,
  type BrushIntent,
  type Intent,
  type PheromoneType,
  type SlotViews,
  type WorldObjects,
} from '@formicarium/protocol';
import {
  SaveFormatError,
  SaveTag,
  SetupKind,
  encodeSaveBody,
  murmur3Bytes,
  parseSaveBody,
} from '@formicarium/protocol';
import { StubTerrain } from './stub-terrain.ts';
import type { TerrainSource } from './terrain-stream.ts';
import type {
  LoadResult,
  LoadedSave,
  SaveSnapshot,
  SimBackend,
  SimInitOptions,
} from './backend.ts';

/** String that appears in the bundle only if the stub backend is in it (bundle test). */
export const STUB_BACKEND_MARKER = 'fm-stub-backend-marker-v1';

/** Stub world: 10 m square (so the whole world fits at the far zoom band), in pu (1/256 cm). */
export const STUB_WORLD_PU = 256 * 1000;
export const STUB_DEFAULT_DOTS = 5000;
/** Stub field: evaporation per tick (about 7 s half-life at 1x) and the display scale. */
export const STUB_FIELD_KEEP = 0.99;
const STUB_FIELD_VMAX = 1;
const STUB_FIELD_FREE_BELOW = 1 / 512;
const STUB_PILES = [
  { xCm: 225, yCm: 250, radiusCm: 14, amount: 9000 },
  { xCm: 800, yCm: 300, radiusCm: 10, amount: 6000 },
  { xCm: 750, yCm: 800, radiusCm: 8, amount: 3000 },
] as const;
const STUB_PILE_RATE = 2;
const STUB_ENTRANCE = { xCm: 500, yCm: 500 } as const;

interface StubChunk {
  values: Float32Array;
  /** Tick at which `values` were last brought up to date (deposit or flush). */
  last: number;
}

// cos(k * 22.5 degrees) * 256, rounded; sin(k) = COS[(k + 12) & 15].
const COS16 = Int32Array.of(
  256,
  237,
  181,
  98,
  0,
  -98,
  -181,
  -237,
  -256,
  -237,
  -181,
  -98,
  0,
  98,
  181,
  237,
);

/** Integer hash of three words (murmur3 finaliser style), deterministic everywhere. */
export function hash3(a: number, b: number, c: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ b;
  h = Math.imul(h ^ (h >>> 16), 0xc2b2ae35) ^ c;
  h = Math.imul(h ^ (h >>> 13), 0x85ebca6b);
  return (h ^ (h >>> 16)) >>> 0;
}

/** `stub:N` selects the dot count; anything else uses the default. */
export function parseStubScenario(scenario: string, capacity: number): number {
  const m = /^stub:(\d{1,6})$/.exec(scenario);
  const n = m ? Number(m[1]) : STUB_DEFAULT_DOTS;
  return Math.max(0, Math.min(n, capacity));
}

/**
 * A few thousand dots doing a correlated random walk with integer maths only. It stands in
 * for the real kernel behind `SimBackend`; it has no sim semantics.
 */
export class StubBackend implements SimBackend {
  readonly marker = STUB_BACKEND_MARKER;
  capacity = 0;
  nextTick = 0;
  private seed = 0;
  protected scenarioId = 'stub:5000';
  private count = 0;
  private reducedDetail = false;
  private posX = new Int32Array(0);
  private posY = new Int32Array(0);
  private heading = new Uint16Array(0);
  private flags = new Uint8Array(0);
  private queue: Intent[] = [];
  private chunks = new Map<number, StubChunk>();
  /** Synthetic hills, a pond and a few features (ADR-012 W-TER); built at `init`. */
  private terrain: StubTerrain | null = null;
  /** Intents applied so far (stub bookkeeping only). */
  intentsApplied = 0;

  init(options: SimInitOptions): void {
    this.capacity = options.capacity;
    this.seed = options.seed >>> 0;
    this.scenarioId = options.scenario;
    this.nextTick = 0;
    this.chunks = new Map();
    this.terrain = new StubTerrain(STUB_WORLD_PU);
    this.count = parseStubScenario(options.scenario, options.capacity);
    this.posX = new Int32Array(this.count);
    this.posY = new Int32Array(this.count);
    this.heading = new Uint16Array(this.count);
    this.flags = new Uint8Array(this.count);
    for (let i = 0; i < this.count; i++) {
      const r = hash3(this.seed, 0xfffffff0, i);
      this.posX[i] = (r >>> 8) % STUB_WORLD_PU;
      this.posY[i] = hash3(this.seed, 0xfffffff1, i) % STUB_WORLD_PU;
      this.heading[i] = r & 0xffff;
      this.flags[i] = EntityFlag.ALIVE;
    }
  }

  applyIntent(intent: Intent): boolean {
    if (intent.tick < this.nextTick) return false;
    this.queue.push(intent);
    return true;
  }

  step(): void {
    const tick = this.nextTick;
    // Phase 1: intents stamped for this tick, in seq order.
    if (this.queue.length > 0) {
      const due = this.queue.filter((q) => q.tick === tick).sort((a, b) => a.seq - b.seq);
      this.queue = this.queue.filter((q) => q.tick > tick);
      for (const intent of due) {
        if (intent.kind === 'speed') this.reducedDetail = intent.level === 10;
        else if (intent.kind === 'brush') this.applyBrush(intent, tick);
        this.intentsApplied++;
      }
    }
    const { posX, posY, heading, flags, seed, count } = this;
    for (let i = 0; i < count; i++) {
      const r = hash3(seed, tick, i);
      const h = (heading[i]! + ((r & 0x7ff) - 0x400)) & 0xffff;
      const dir = h >>> 12;
      const speedPu = 60 + (i & 31) * 2;
      let x = posX[i]! + ((speedPu * COS16[dir]!) >> 8);
      let y = posY[i]! + ((speedPu * COS16[(dir + 12) & 15]!) >> 8);
      let hh = h;
      if (x < 0 || x >= STUB_WORLD_PU || y < 0 || y >= STUB_WORLD_PU) {
        x = Math.min(Math.max(x, 0), STUB_WORLD_PU - 1);
        y = Math.min(Math.max(y, 0), STUB_WORLD_PU - 1);
        hh = (h + 32768) & 0xffff;
      }
      posX[i] = x;
      posY[i] = y;
      heading[i] = hh;
      if (r >>> 20 === 0) flags[i] = flags[i]! ^ EntityFlag.CARRYING;
    }
    this.nextTick = tick + 1;
    this.terrain?.advanceTo(tick + 1);
    if (tick % 10 === 9) this.freeEmptyChunks(tick + 1);
  }

  readTerrain(): TerrainSource | null {
    return this.terrain;
  }

  readWorldObjects(): WorldObjects {
    const t = this.nextTick;
    return {
      widthPu: STUB_WORLD_PU,
      heightPu: STUB_WORLD_PU,
      entrances: [
        { x: STUB_ENTRANCE.xCm * PU_PER_CM, y: STUB_ENTRANCE.yCm * PU_PER_CM, layer: 0, colony: 0 },
      ],
      piles: STUB_PILES.map((p) => ({
        x: p.xCm * PU_PER_CM,
        y: p.yCm * PU_PER_CM,
        layer: 0,
        radiusPu: p.radiusCm * PU_PER_CM,
        amount: Math.max(0, p.amount - STUB_PILE_RATE * t),
      })),
    };
  }

  forEachFieldChunk(
    colony: number,
    types: readonly PheromoneType[],
    visit: (key: number, lastUpdateTick: number) => void,
  ): void {
    const keys: number[] = [];
    for (const key of this.chunks.keys()) {
      const k = decodeFieldKey(key);
      if (k.colony === colony && (types as readonly number[]).includes(k.type)) keys.push(key);
    }
    keys.sort((a, b) => a - b);
    for (const key of keys) visit(key, (this.chunks.get(key) as StubChunk).last);
  }

  encodeFieldChunk(key: number, out: Uint8Array): boolean {
    const chunk = this.chunks.get(key);
    if (chunk === undefined) return false;
    const decay = Math.pow(STUB_FIELD_KEEP, this.nextTick - chunk.last);
    for (let i = 0; i < FIELD_CHUNK_BYTES; i++) {
      const v = Math.min((chunk.values[i] as number) * decay, STUB_FIELD_VMAX);
      out[i] = Math.min(255, Math.round(255 * Math.sqrt(v / STUB_FIELD_VMAX)));
    }
    return true;
  }

  /** Deposit along the polyline: every cell within the radius of a visited cell, once. */
  private applyBrush(intent: BrushIntent, tick: number): void {
    const p = intent.points;
    const r = intent.radiusCells;
    const deposit = intent.strength / 255;
    const touched = new Set<number>();
    const cell = (pu: number): number => Math.floor(pu / FIELD_CELL_PU);
    const visit = (cx: number, cy: number): void => {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (dx * dx + dy * dy > r * r) continue;
          const x = cx + dx;
          const y = cy + dy;
          if (x < 0 || y < 0 || x * FIELD_CELL_PU >= STUB_WORLD_PU) continue;
          if (y * FIELD_CELL_PU >= STUB_WORLD_PU) continue;
          touched.add(y * 65536 + x);
        }
      }
    };
    let px = cell(p[0] as number);
    let py = cell(p[1] as number);
    visit(px, py);
    for (let i = 2; i + 1 < p.length; i += 2) {
      const qx = cell(p[i] as number);
      const qy = cell(p[i + 1] as number);
      const steps = Math.max(Math.abs(qx - px), Math.abs(qy - py));
      for (let s = 1; s <= steps; s++) {
        visit(px + Math.round(((qx - px) * s) / steps), py + Math.round(((qy - py) * s) / steps));
      }
      px = qx;
      py = qy;
    }
    for (const id of touched) {
      const x = id % 65536;
      const y = Math.floor(id / 65536);
      const key = fieldKey(
        intent.layer,
        intent.colony,
        intent.pheromone,
        Math.floor(x / FIELD_CHUNK_CELLS),
        Math.floor(y / FIELD_CHUNK_CELLS),
      );
      let chunk = this.chunks.get(key);
      if (chunk === undefined) {
        chunk = { values: new Float32Array(FIELD_CHUNK_BYTES), last: tick };
        this.chunks.set(key, chunk);
      }
      this.flush(chunk, tick);
      const at = (y % FIELD_CHUNK_CELLS) * FIELD_CHUNK_CELLS + (x % FIELD_CHUNK_CELLS);
      chunk.values[at] = Math.min((chunk.values[at] as number) + deposit, STUB_FIELD_VMAX);
    }
  }

  /** Evaporate lazily: bring the stored values up to `tick` (ADR-002: flush before deposit). */
  private flush(chunk: StubChunk, tick: number): void {
    if (chunk.last === tick) return;
    const decay = Math.pow(STUB_FIELD_KEEP, tick - chunk.last);
    for (let i = 0; i < FIELD_CHUNK_BYTES; i++)
      chunk.values[i] = (chunk.values[i] as number) * decay;
    chunk.last = tick;
  }

  private freeEmptyChunks(tick: number): void {
    for (const [key, chunk] of this.chunks) {
      const decay = Math.pow(STUB_FIELD_KEEP, tick - chunk.last);
      let max = 0;
      for (let i = 0; i < FIELD_CHUNK_BYTES; i++) max = Math.max(max, chunk.values[i] as number);
      if (max * decay < STUB_FIELD_FREE_BELOW) this.chunks.delete(key);
    }
  }

  writeSnapshot(slot: SlotViews): void {
    const n = this.count;
    slot.posX.set(this.posX);
    slot.posY.set(this.posY);
    slot.heading.set(this.heading);
    slot.flags.set(this.flags);
    slot.gen.fill(1, 0, n);
    slot.layer.fill(0, 0, n);
    slot.colony.fill(0, 0, n);
    slot.visual.fill(1, 0, n);
    const h = slot.header;
    h[Hdr.TICK] = this.nextTick;
    h[Hdr.HWM] = n;
    h[Hdr.LIVE_COUNT] = n;
    h[Hdr.FLAGS] = this.reducedDetail ? HDR_FLAG_REDUCED_DETAIL : 0;
    h[Hdr.TICK_OF_DAY] = this.nextTick % TICKS_PER_DAY;
  }

  writeAggregates(out: Int32Array): void {
    let carrying = 0;
    for (let i = 0; i < this.count; i++)
      if ((this.flags[i]! & EntityFlag.CARRYING) !== 0) carrying++;
    out[Agg.ANTS_ALIVE] = this.count;
    out[Agg.ANTS_CARRYING] = carrying;
    const piles = this.readWorldObjects().piles;
    let remaining = 0;
    piles.forEach((p, i) => {
      out[Agg.PILE_AMOUNT_FIRST + i] = p.amount;
      remaining += p.amount;
    });
    out[Agg.PILE_COUNT] = piles.length;
    out[Agg.FOOD_REMAINING] = remaining;
    out[Agg.ACTIVE_FIELD_CHUNKS] = this.chunks.size;
  }

  exportLog(): ArrayBuffer {
    return new ArrayBuffer(0);
  }

  /**
   * Fake save (ADR-007 UI work before the sim lane M2-S): the dots' own state in two records, so
   * a load restores the tick and the dots exactly. Not a sim save: no fields, no pending input.
   */
  saveState(): SaveSnapshot {
    const n = this.count;
    const head = new Uint32Array([this.nextTick, this.seed, n]);
    const cols = new Uint8Array(n * 11);
    const dv = new DataView(cols.buffer);
    for (let i = 0; i < n; i++) {
      dv.setInt32(i * 11, this.posX[i] as number, true);
      dv.setInt32(i * 11 + 4, this.posY[i] as number, true);
      dv.setUint16(i * 11 + 8, this.heading[i] as number, true);
      cols[i * 11 + 10] = this.flags[i] as number;
    }
    const headBytes = new Uint8Array(head.buffer.slice(0));
    const body = encodeSaveBody([
      { tag: SaveTag.HEADER, version: 1, payload: headBytes },
      { tag: SaveTag.ENTITIES, version: 1, payload: cols },
      { tag: SaveTag.LOG, version: 1, payload: new Uint8Array(0) },
    ]);
    return {
      id: this.scenarioId,
      setupKind: SetupKind.SCENARIO,
      difficulty: 0,
      seed: this.seed,
      tick: this.nextTick,
      capacity: this.capacity,
      antCount: n,
      dataHash: 0,
      hashA: murmur3Bytes(cols, 0),
      hashB: this.nextTick,
      rebased: false,
      body,
      meta: {
        gameDay: Math.floor(this.nextTick / TICKS_PER_DAY) + 1,
        workers: n,
        queenAlive: true,
        nests: 1,
      },
    };
  }

  loadState(file: LoadedSave): LoadResult {
    const records = parseSaveBody(file.body);
    const head = records.find((r) => r.tag === SaveTag.HEADER);
    const ents = records.find((r) => r.tag === SaveTag.ENTITIES);
    if (head === undefined || ents === undefined || head.payload.length !== 12)
      throw new SaveFormatError('corrupt', 'stub save lacks its sections');
    const hv = new DataView(head.payload.buffer, head.payload.byteOffset, 12);
    const n = hv.getUint32(8, true);
    if (n !== this.count || ents.payload.length !== n * 11)
      throw new SaveFormatError('corrupt', 'stub save does not fit this run');
    const dv = new DataView(ents.payload.buffer, ents.payload.byteOffset, ents.payload.length);
    for (let i = 0; i < n; i++) {
      this.posX[i] = dv.getInt32(i * 11, true);
      this.posY[i] = dv.getInt32(i * 11 + 4, true);
      this.heading[i] = dv.getUint16(i * 11 + 8, true);
      this.flags[i] = ents.payload[i * 11 + 10] as number;
    }
    this.nextTick = hv.getUint32(0, true);
    this.queue = [];
    return {
      hashA: murmur3Bytes(ents.payload, 0),
      hashB: this.nextTick,
      rebased: false,
    };
  }
}
