/**
 * Structure-of-arrays entity store (ADR-003): all columns in one ArrayBuffer, id + generation,
 * lowest-free-index-first allocation from a free bitset, deferred spawn and free.
 */

export type ColumnType = 'u8' | 'u16' | 'u32' | 'i32' | 'f32';

export interface ColumnSpec {
  readonly name: string;
  readonly type: ColumnType;
  /** Elements per slot (e.g. 8 for `thresholds`). Default 1. */
  readonly lanes?: number;
  /** Scratch columns are excluded from hash and save and listed after the hashed ones. */
  readonly scratch?: true;
  /**
   * Read for (nearly) every slot of the per-tick walks (prepass, hash rebuild, movement). Hot
   * columns are placed first in the buffer, each on its own cache set (see `ColumnStore`).
   */
  readonly hot?: true;
}

type ArrayFor<T extends ColumnType> = T extends 'u8'
  ? Uint8Array
  : T extends 'u16'
    ? Uint16Array
    : T extends 'u32'
      ? Uint32Array
      : T extends 'i32'
        ? Int32Array
        : Float32Array;

export type ColumnsOf<S extends readonly ColumnSpec[]> = {
  readonly [C in S[number] as C['name']]: ArrayFor<C['type']>;
};

export type TypedColumn = Uint8Array | Uint16Array | Uint32Array | Int32Array | Float32Array;

/**
 * Entity column registry, layout version 3 (ADR-003 section 2, ADR-008 section i.4, ADR-006
 * section 11.1). Append-only; the order is the hash order. Layout 3 adds `nest` (column 39) and
 * makes `contactTick` (column 40) hashed state; `size` is in 0.1 mm.
 */
export const ANT_COLUMNS = [
  { name: 'gen', type: 'u16', hot: true },
  { name: 'flags', type: 'u8', hot: true },
  { name: 'kind', type: 'u8', hot: true },
  { name: 'nextStepTick', type: 'u32', hot: true },
  { name: 'posX', type: 'i32', hot: true },
  { name: 'posY', type: 'i32', hot: true },
  { name: 'layer', type: 'u8', hot: true },
  { name: 'heading', type: 'u16', hot: true },
  { name: 'speed', type: 'u16', hot: true },
  { name: 'species', type: 'u8' },
  { name: 'caste', type: 'u8' },
  { name: 'size', type: 'u8' },
  { name: 'hp', type: 'u16' },
  { name: 'birthTick', type: 'u32' },
  { name: 'lifespanTicks', type: 'u32' },
  { name: 'crop', type: 'i32' },
  { name: 'reserve', type: 'i32' },
  { name: 'carriedType', type: 'u8' },
  { name: 'carriedAmount', type: 'i32' },
  { name: 'task', type: 'u8', hot: true },
  { name: 'taskTarget', type: 'u32' },
  { name: 'taskState', type: 'u8', hot: true },
  { name: 'taskTimer', type: 'u16', hot: true },
  { name: 'thresholds', type: 'u8', lanes: 8 },
  { name: 'homeX', type: 'i32', hot: true },
  { name: 'homeY', type: 'i32', hot: true },
  { name: 'lastTrail', type: 'f32' },
  { name: 'colony', type: 'u8', hot: true },
  { name: 'scentIndex', type: 'u16' },
  { name: 'infection', type: 'u8' },
  { name: 'injury', type: 'u8' },
  { name: 'toxin', type: 'u16' },
  { name: 'broodStage', type: 'u8' },
  { name: 'broodProgress', type: 'u16' },
  { name: 'broodFed', type: 'i32' },
  { name: 'destinedCaste', type: 'u8' },
  // layout 2: DeathCause (0 while alive) and the tick of death (ADR-008 section f)
  { name: 'deathCause', type: 'u8' },
  { name: 'deathTick', type: 'u32' },
  // layout 3: the nest row the entity belongs to (255 = none) and the last trophallaxis stamp
  // (read in later ticks by `trophallaxis.ts`, so state, ADR-007 section 2.3)
  { name: 'nest', type: 'u8' },
  { name: 'contactTick', type: 'u32' },
  // scratch: ticks covered by this tick's step, 0 = skip
  { name: 'stepDt', type: 'u8', scratch: true, hot: true },
] as const satisfies readonly ColumnSpec[];

export type AntColumns = ColumnsOf<typeof ANT_COLUMNS>;
export type AntStore = ColumnStore<typeof ANT_COLUMNS>;

/** `flags` bits. Bits 4-7 are reserved. */
export const Flag = { ALIVE: 1, DYING: 2, FAR: 4, CARRIED: 8, STARVING: 16 } as const;

/** The `nest` column value of an entity that belongs to no nest row. */
export const NO_NEST = 255;
/** Layer of nest row 0 (ADR-003 column 7): nest row `r` is layer `NEST_LAYER_BASE + r`. */
export const NEST_LAYER_BASE = 2;

/** Species body length for the `size` column: 0.05 mm units (runtime) to 0.1 mm, rounded half up. */
export function sizeTenthMm(size005Mm: number): number {
  return (size005Mm + 1) >> 1;
}

/** Entity kinds. */
export const Kind = {
  NONE: 0,
  WORKER: 1,
  QUEEN: 2,
  MALE: 3,
  GYNE: 4,
  BROOD: 5,
  CORPSE: 6,
} as const;

export const NONE = 0;
export const ENTITY_INDEX_BITS = 18;
export const MAX_CAPACITY = 262_144;
export const MAX_ENTITY_GEN = 16_383;
const INDEX_MASK = 0x3ffff;
const GEN_SCALE = 262_144; // 2^18

/** `id = gen * 2^18 + index`; multiplication keeps it a positive uint32 (gen <= 16383). */
export function makeId(gen: number, index: number): number {
  return gen * GEN_SCALE + index;
}
export function idIndex(id: number): number {
  return id & INDEX_MASK;
}
export function idGen(id: number): number {
  return id >>> ENTITY_INDEX_BITS;
}

export interface ColumnInfo {
  readonly name: string;
  readonly type: ColumnType;
  readonly lanes: number;
  readonly elemSize: number;
  /** Byte offset in the store buffer (64-byte aligned). */
  readonly offset: number;
  /** Placed in the hot block (see `ColumnSpec.hot`). */
  readonly hot: boolean;
  /** Bytes for `capacity` slots. */
  readonly bytes: number;
  /** Bytes per slot (elemSize * lanes). */
  readonly slotBytes: number;
  readonly hashed: boolean;
}

export interface StoreOptions {
  /** Entries in the deferred spawn queue (default 4096). */
  readonly spawnQueueCapacity?: number;
}

const ELEM_SIZE: Record<ColumnType, number> = { u8: 1, u16: 2, u32: 4, i32: 4, f32: 4 };
const SPAWN_ARGS = 4;
const align8 = (n: number): number => (n + 7) & ~7;
const align4k = (n: number): number => (n + 4095) & ~4095;
/**
 * Cache-set skew of the `k`-th placed column: `k * 17` lines modulo the 64 lines of a 4 KiB page
 * (17 is odd, so the first 64 columns land on distinct L1 sets). Every column is a multiple of
 * 64 KiB at the common capacities, so without it all columns of a walk map to the same sets.
 */
const skew = (k: number): number => ((k * 17) & 63) << 6;

interface CoreColumns {
  gen: Uint16Array;
  flags: Uint8Array;
  kind: Uint8Array;
  nextStepTick: Uint32Array;
  posX: Int32Array;
  posY: Int32Array;
  layer: Uint8Array;
  heading: Uint16Array;
  speed: Uint16Array;
  colony: Uint8Array;
  nest: Uint8Array;
}

export class ColumnStore<S extends readonly ColumnSpec[]> {
  readonly capacity: number;
  readonly buffer: ArrayBuffer;
  /** Column views by name, typed from the registry. Hoist into locals in hot loops. */
  readonly cols: ColumnsOf<S>;
  /** The same views, by name, for generic code (hash, save, tests). */
  readonly arrays: Readonly<Record<string, TypedColumn>>;
  /** Layout, hashed columns first in registry order, then scratch. */
  readonly columns: readonly ColumnInfo[];
  readonly u8: Uint8Array;
  readonly u32: Uint32Array;

  /** 1 + highest index ever allocated; never decreases. Systems iterate `[0, hwm)`. */
  hwm = 0;
  /** Alive slots, including those marked DYING until commit. */
  liveCount = 0;
  /** Spawns dropped: queue full or no free slot (cumulative). */
  spawnsRejected = 0;
  /** Called at commit for every spawned slot: `(index, spawnQueueSlot)`. Set before stepping. */
  onSpawn: ((index: number, queueSlot: number) => void) | null = null;
  /** Extra per-spawn arguments, `SPAWN_ARGS` Int32 per queue slot, for `onSpawn`. */
  readonly spawnArgs: Int32Array;

  readonly #core: CoreColumns;
  readonly #free: Uint32Array;
  #freeHint = 0;
  #dying = 0;
  readonly #sqCap: number;
  #sqLen = 0;
  readonly #sqKind: Uint8Array;
  readonly #sqX: Int32Array;
  readonly #sqY: Int32Array;
  readonly #sqLayer: Uint8Array;
  readonly #sqHeading: Uint16Array;
  readonly #sqSpeed: Uint16Array;
  readonly #sqColony: Uint8Array;
  readonly #sqNest: Uint8Array;

  constructor(registry: S, capacity: number, options: StoreOptions = {}) {
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > MAX_CAPACITY) {
      throw new Error(`capacity must be an integer in 1..${MAX_CAPACITY}, got ${capacity}`);
    }
    this.capacity = capacity;

    // `columns` and the hash/save order: hashed columns in registry order, then scratch columns.
    const specs = [
      ...registry.filter((c) => c.scratch !== true),
      ...registry.filter((c) => c.scratch === true),
    ];
    // Placement: hot columns first, then the rest, each start on its own cache set.
    const placed = [...specs.filter((c) => c.hot === true), ...specs.filter((c) => c.hot !== true)];
    const offsets = new Map<string, number>();
    let cursor = 0;
    placed.forEach((spec, k) => {
      const offset = align4k(cursor) + skew(k);
      offsets.set(spec.name, offset);
      cursor = offset + capacity * (spec.lanes ?? 1) * ELEM_SIZE[spec.type];
    });
    const infos: ColumnInfo[] = [];
    for (const spec of specs) {
      const lanes = spec.lanes ?? 1;
      const elemSize = ELEM_SIZE[spec.type];
      infos.push({
        name: spec.name,
        type: spec.type,
        lanes,
        elemSize,
        offset: offsets.get(spec.name) as number,
        hot: spec.hot === true,
        bytes: capacity * lanes * elemSize,
        slotBytes: lanes * elemSize,
        hashed: spec.scratch !== true,
      });
    }
    this.buffer = new ArrayBuffer(align8(cursor));
    this.columns = infos;
    const arrays: Record<string, TypedColumn> = {};
    for (const c of infos) {
      const n = capacity * c.lanes;
      arrays[c.name] =
        c.type === 'u8'
          ? new Uint8Array(this.buffer, c.offset, n)
          : c.type === 'u16'
            ? new Uint16Array(this.buffer, c.offset, n)
            : c.type === 'u32'
              ? new Uint32Array(this.buffer, c.offset, n)
              : c.type === 'i32'
                ? new Int32Array(this.buffer, c.offset, n)
                : new Float32Array(this.buffer, c.offset, n);
    }
    this.arrays = arrays;
    this.cols = arrays as unknown as ColumnsOf<S>;
    this.u8 = new Uint8Array(this.buffer);
    this.u32 = new Uint32Array(this.buffer);
    for (const name of [
      'gen',
      'flags',
      'kind',
      'nextStepTick',
      'posX',
      'posY',
      'layer',
      'heading',
      'speed',
      'colony',
      'nest',
    ]) {
      if (arrays[name] === undefined) throw new Error(`registry lacks the core column ${name}`);
    }
    this.#core = arrays as unknown as CoreColumns;

    const words = (capacity + 31) >>> 5;
    this.#free = new Uint32Array(words);
    for (let i = 0; i < capacity; i++)
      this.#free[i >>> 5] = (this.#free[i >>> 5] as number) | (1 << (i & 31));

    this.#sqCap = options.spawnQueueCapacity ?? 4096;
    this.#sqKind = new Uint8Array(this.#sqCap);
    this.#sqX = new Int32Array(this.#sqCap);
    this.#sqY = new Int32Array(this.#sqCap);
    this.#sqLayer = new Uint8Array(this.#sqCap);
    this.#sqHeading = new Uint16Array(this.#sqCap);
    this.#sqSpeed = new Uint16Array(this.#sqCap);
    this.#sqColony = new Uint8Array(this.#sqCap);
    this.#sqNest = new Uint8Array(this.#sqCap);
    this.spawnArgs = new Int32Array(this.#sqCap * SPAWN_ARGS);
  }

  /** True at a tick boundary: no slot is DYING and the spawn queue is empty (a save needs it). */
  get quiescent(): boolean {
    return this.#dying === 0 && this.#sqLen === 0;
  }

  /** Id of the entity currently in slot `index` (`NONE` if the slot is free). */
  idOf(index: number): number {
    const c = this.#core;
    return (c.flags[index] as number) & Flag.ALIVE ? makeId(c.gen[index] as number, index) : NONE;
  }

  isAlive(id: number): boolean {
    const index = id & INDEX_MASK;
    if (index >= this.capacity) return false;
    const c = this.#core;
    return (
      ((c.flags[index] as number) & Flag.ALIVE) !== 0 && c.gen[index] === id >>> ENTITY_INDEX_BITS
    );
  }

  /**
   * Queue a spawn for the next commit. Returns the queue slot (for `spawnArgs`) or -1 when the
   * queue is full (counted in `spawnsRejected`). `nest` is the nest row of the entity; left at
   * `NO_NEST` it is taken from the layer (`layer - NEST_LAYER_BASE` on a nest layer, else none).
   */
  spawn(
    kind: number,
    posX: number,
    posY: number,
    layer: number,
    heading: number,
    speed: number,
    colony: number,
    nest: number = NO_NEST,
  ): number {
    const q = this.#sqLen;
    if (q >= this.#sqCap) {
      this.spawnsRejected++;
      return -1;
    }
    this.#sqKind[q] = kind;
    this.#sqX[q] = posX;
    this.#sqY[q] = posY;
    this.#sqLayer[q] = layer;
    this.#sqHeading[q] = heading;
    this.#sqSpeed[q] = speed;
    this.#sqColony[q] = colony;
    this.#sqNest[q] = nest;
    const a = q * SPAWN_ARGS;
    for (let k = 0; k < SPAWN_ARGS; k++) this.spawnArgs[a + k] = 0;
    this.#sqLen = q + 1;
    return q;
  }

  /** Mark an alive slot DYING now (later phases skip it); it is freed at the next commit. */
  kill(index: number): void {
    const flags = this.#core.flags;
    const f = flags[index] as number;
    if ((f & Flag.ALIVE) === 0 || (f & Flag.DYING) !== 0) return;
    flags[index] = f | Flag.DYING;
    this.#dying++;
  }

  /**
   * Structural commit (after phase 10): free DYING slots in ascending index order, then
   * allocate queued spawns in queue order, lowest free index first.
   */
  commit(tick: number): void {
    if (this.#dying > 0) {
      this.#freeDying();
      this.#dying = 0;
    }
    if (this.#sqLen !== 0) this.#spawnQueued(tick);
  }

  // Two methods, one job each: the loop over every slot is compiled by on-stack replacement
  // through to the end of its function, and the spawn code after it, never run when that happened,
  // had no type feedback, so every later call deoptimised.
  #freeDying(): void {
    const flags = this.#core.flags;
    for (let i = 0, n = this.hwm; i < n; i++) {
      if (((flags[i] as number) & Flag.DYING) !== 0) this.#free_slot(i);
    }
  }

  #spawnQueued(tick: number): void {
    const n = this.#sqLen;
    const c = this.#core;
    for (let q = 0; q < n; q++) {
      const i = this.#allocate();
      if (i < 0) {
        this.spawnsRejected++;
        continue;
      }
      c.flags[i] = Flag.ALIVE;
      c.kind[i] = this.#sqKind[q] as number;
      c.posX[i] = this.#sqX[q] as number;
      c.posY[i] = this.#sqY[q] as number;
      c.layer[i] = this.#sqLayer[q] as number;
      c.heading[i] = this.#sqHeading[q] as number;
      c.speed[i] = this.#sqSpeed[q] as number;
      c.colony[i] = this.#sqColony[q] as number;
      const lay = this.#sqLayer[q] as number;
      const nest = this.#sqNest[q] as number;
      c.nest[i] =
        nest !== NO_NEST ? nest : lay >= NEST_LAYER_BASE ? lay - NEST_LAYER_BASE : NO_NEST;
      c.nextStepTick[i] = tick + 1;
      if (this.onSpawn !== null) this.onSpawn(i, q);
    }
    this.#sqLen = 0;
  }

  /**
   * After a load wrote the hashed columns of `[0, hwm)`: zero the rest, rebuild the free bitset,
   * its hint and `liveCount` from the ALIVE flags (ADR-007 section 2.1). A save is taken at a
   * tick boundary, so no slot is DYING and the spawn queue is empty; both are reset here.
   */
  restoreBookkeeping(hwm: number): void {
    if (!Number.isInteger(hwm) || hwm < 0 || hwm > this.capacity)
      throw new Error(`hwm ${hwm} is outside 0..${this.capacity}`);
    for (const c of this.columns)
      if (c.hashed || c.name === 'stepDt')
        this.u8.fill(0, c.offset + hwm * c.slotBytes, c.offset + c.bytes);
    const flags = this.#core.flags;
    const free = this.#free;
    free.fill(0);
    let live = 0;
    for (let i = 0; i < this.capacity; i++) {
      if (i < hwm && ((flags[i] as number) & Flag.ALIVE) !== 0) live++;
      else free[i >>> 5] = (free[i >>> 5] as number) | (1 << (i & 31));
    }
    this.hwm = hwm;
    this.liveCount = live;
    this.#freeHint = 0;
    this.#dying = 0;
    this.#sqLen = 0;
  }

  #free_slot(i: number): void {
    const gen = this.#core.gen[i] as number;
    for (const c of this.columns)
      this.u8.fill(0, c.offset + i * c.slotBytes, c.offset + (i + 1) * c.slotBytes);
    this.#core.gen[i] = gen === MAX_ENTITY_GEN ? 1 : gen + 1;
    const w = i >>> 5;
    this.#free[w] = (this.#free[w] as number) | (1 << (i & 31));
    if (w < this.#freeHint) this.#freeHint = w;
    this.liveCount--;
  }

  /** Lowest free index, or -1. Sets `gen` to 1 for a never-used slot. */
  #allocate(): number {
    const free = this.#free;
    let w = this.#freeHint;
    const words = free.length;
    while (w < words && free[w] === 0) w++;
    this.#freeHint = w;
    if (w >= words) return -1;
    const word = free[w] as number;
    const bit = 31 - Math.clz32(word & -word);
    free[w] = word & ~(1 << bit);
    const i = (w << 5) + bit;
    if (i >= this.hwm) this.hwm = i + 1;
    if (this.#core.gen[i] === 0) this.#core.gen[i] = 1;
    this.liveCount++;
    return i;
  }
}
