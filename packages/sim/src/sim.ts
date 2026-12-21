/**
 * The sim kernel: world container, tick loop over the 12 named phases, intent application,
 * state hash and checkpoints. Later lanes add systems (`register`), hash sections
 * (`registerHashSection`) and intent handlers (`setIntentHandler`); they never change the
 * order of the phases.
 */
import { SIM_ENTITY_LAYOUT_VERSION } from './layout-version.ts';
import type { Intent, IntentKind } from '@formicarium/protocol';
import { HASH_INTERVAL_TICKS, StateHasher } from './hash.ts';
import { IntentQueue } from './intents.ts';
import {
  TICK_PHASES,
  createFocus,
  reducedDetailForSpeed,
  stepPrepass,
  type FocusRect,
  type System,
  type SystemWorld,
  type TickContext,
  type TickPhase,
} from './scheduler.ts';
import { ANT_COLUMNS, ColumnStore, type AntStore } from './store.ts';

export type { TickPhase, TickContext, FocusRect } from './scheduler.ts';

/** Hash section tags (ADR-002 section 7). Sections are written in ascending tag order. */
export const HashTag = {
  HEADER: 1,
  ENTITIES: 2,
  WORLD: 3,
  FIELDS: 4,
  COLONY: 5,
  NESTS: 6,
  EVENTS: 7,
  // 8 stays unused (ADR-008 addendum); 9 death and 10 allocation sit at EVENTS + 2 and + 3
  SOIL: 11,
  // 12 is the founding section (M2-F); the war section is 16 (ADR-011)
  /** Terrain water, ledger and counters of a biome scenario (ADR-012 2.7). */
  TERRAIN: 13,
  /** Predator animals, bird, counters and kill budget of a run with the flag on (ADR-015 section 2.5). */
  ANIMALS: 14,
} as const;

export interface World extends SystemWorld {
  readonly seed: number;
  /** murmur3_32 of the data bundle (ADR-004); 0 until the data package exists. */
  readonly dataHash: number;
  /** True while speed level 10 is active; changed only by `speed` intents. */
  reducedDetail: boolean;
  /** Near/far focus rectangle; changed only by `focus` intents. */
  readonly focus: FocusRect;
}

/** Where a section writes its words: the state hasher, or a save writer (ADR-007 section 2.1). */
export interface WordSink {
  word(w: number): void;
  /** `length` bytes from byte `offset` (a multiple of 4) of the buffer behind `u32` and `u8`. */
  bytes(u32: Uint32Array, u8: Uint8Array, offset: number, length: number): void;
}

/** Where a section reads back what `write` wrote (a loaded save). */
export interface WordSource {
  word(): number;
  /** Copy `length` bytes into `u8` at `offset`; the last word is zero-padded as `bytes` wrote it. */
  bytes(u8: Uint8Array, offset: number, length: number): void;
}

/**
 * A section of the state hash: `tag`, then `wordCount` words written by `write`. The hash is
 * `write` into a `StateHasher`.
 */
export interface HashSection {
  readonly tag: number;
  /** Bumped when the words change (ADR-007 section 6). Sections that do not save yet omit it. */
  readonly version?: number;
  wordCount(w: World): number;
  write(sink: WordSink, w: World): void;
  /** Restore exactly what `write` wrote (ADR-007 section 2.1). Absent until the section saves. */
  read?(src: WordSource, w: World): void;
}

/**
 * A section that also saves and loads (ADR-007 section 2.1): `write` takes any `WordSink` (the
 * `StateHasher` or a save writer), and `version` and `read` are required. A `StateSection` is a
 * `HashSection` (the hasher is a `WordSink`), so `registerHashSection` takes it; the save lane enumerates them with
 * `Sim.stateSections()`.
 */
export interface StateSection {
  readonly tag: number;
  readonly version: number;
  wordCount(w: World): number;
  write(sink: WordSink, w: World): void;
  read(src: WordSource, w: World): void;
}

type IntentOf<K extends IntentKind> = Extract<Intent, { kind: K }>;
export type IntentHandler<K extends IntentKind> = (intent: IntentOf<K>, w: World) => void;

export interface SimOptions {
  /** uint32 run seed. */
  seed: number;
  /** Entity slots; fixed for the run. Default 32,768, max 262,144. */
  capacity?: number;
  dataHash?: number;
  spawnQueueCapacity?: number;
}

export interface Checkpoint {
  /** Last executed tick of the checkpoint (`nextTick - 1` when it was taken); -1 = none yet. */
  tick: number;
  hashA: number;
  hashB: number;
}

function assertLittleEndian(): void {
  if (new Uint8Array(new Uint32Array([1]).buffer)[0] !== 1)
    throw new Error('sim requires a little-endian platform');
}

export class Sim {
  readonly world: World;
  /** Called after tick t when `(t + 1) % 100 === 0`, with `(t, hashA, hashB)`. */
  onCheckpoint: ((tick: number, hashA: number, hashB: number) => void) | null = null;
  /**
   * Host timing hook: `(phaseIndex, begin)` around each of the 12 phases (`TICK_PHASES` order).
   * Not state: the sim never reads a clock; the host does inside the callback.
   */
  phaseHook: ((phase: number, begin: boolean) => void) | null = null;
  readonly lastCheckpoint: Checkpoint = { tick: -1, hashA: 0, hashB: 0 };
  readonly stats: { intentsApplied: number; intentsRejected: number; spawnsRejected: number } = {
    intentsApplied: 0,
    intentsRejected: 0,
    spawnsRejected: 0,
  };

  readonly #ctx: { tick: number; seed: number; reducedDetail: boolean; focus: FocusRect };
  readonly #phases: System<World>[][] = TICK_PHASES.map(() => []);
  readonly #sections: HashSection[] = [];
  readonly #queue = new IntentQueue();
  readonly #hasher = new StateHasher();
  readonly #handlers: { [K in IntentKind]?: IntentHandler<K> } = {};
  #next = 0;
  #started = false;

  constructor(options: SimOptions) {
    assertLittleEndian();
    const seed = options.seed >>> 0;
    const ants: AntStore = new ColumnStore(ANT_COLUMNS, options.capacity ?? 32_768, {
      spawnQueueCapacity: options.spawnQueueCapacity ?? 4096,
    });
    const focus = createFocus();
    this.world = {
      seed,
      dataHash: (options.dataHash ?? 0) >>> 0,
      ants,
      reducedDetail: false,
      focus,
    };
    this.#ctx = { tick: 0, seed, reducedDetail: false, focus };
    this.#sections.push(
      headerSection(
        () => this.#next,
        (t) => void (this.#next = t),
      ),
      entitySection(),
    );
    this.setIntentHandler(
      'speed',
      (i, w) => void (w.reducedDetail = reducedDetailForSpeed(i.level)),
    );
    this.setIntentHandler('focus', (i, w) => {
      w.focus.layer = i.layer;
      w.focus.cx0 = i.cx0;
      w.focus.cy0 = i.cy0;
      w.focus.cx1 = i.cx1;
      w.focus.cy1 = i.cy1;
    });
  }

  /** The next tick to run (the number of ticks executed so far). */
  get nextTick(): number {
    return this.#next;
  }

  /** Add a system to a phase; systems of a phase run in registration order. Before `step()`. */
  register(phase: TickPhase, system: System<World>): void {
    this.#assertNotStarted('register');
    const index = TICK_PHASES.indexOf(phase);
    if (index < 0) throw new Error(`unknown phase ${phase}`);
    (this.#phases[index] as System<World>[]).push(system);
  }

  /** Ids of the systems registered in a phase, in run order. */
  systemIds(phase: TickPhase): readonly number[] {
    const index = TICK_PHASES.indexOf(phase);
    return (this.#phases[index] as System<World>[]).map((s) => s.id);
  }

  registerHashSection(section: HashSection): void {
    this.#assertNotStarted('registerHashSection');
    if (this.#sections.some((s) => s.tag === section.tag))
      throw new Error(`duplicate hash tag ${section.tag}`);
    this.#sections.push(section);
    this.#sections.sort((a, b) => a.tag - b.tag);
  }

  /** The registered sections that also save and load, in tag order (ADR-007 section 2.1). */
  stateSections(): readonly StateSection[] {
    return this.#sections.filter(
      (s): s is HashSection & StateSection => s.read !== undefined && s.version !== undefined,
    );
  }

  /** Tags of registered hash sections that cannot save yet (no `read`): a save needs none. */
  unsavedSectionTags(): number[] {
    const saved = new Set(this.stateSections().map((s) => s.tag));
    return this.#sections.filter((s) => !saved.has(s.tag)).map((s) => s.tag);
  }

  /** Intents queued for ticks not run yet, in application order (copied, allocates). */
  pendingIntents(): Intent[] {
    return this.#queue.pending();
  }

  /** Replace the handler of an intent kind (brush has none until the fields lane adds one). */
  setIntentHandler<K extends IntentKind>(kind: K, handler: IntentHandler<K>): void {
    this.#assertNotStarted('setIntentHandler');
    (this.#handlers as Record<string, unknown>)[kind] = handler;
  }

  /** Queue a stamped intent. False (and counted) if its tick already ran. */
  applyIntent(intent: Intent): boolean {
    const ok = this.#queue.add(intent, this.#next);
    if (!ok) this.stats.intentsRejected++;
    return ok;
  }

  /** Run one tick. */
  step(): void {
    this.#started = true;
    const t = this.#next;
    const ctx = this.#ctx;
    ctx.tick = t;
    const w = this.world;
    const phases = this.#phases;

    // Phase 1: intents, then user systems, then the step pre-pass.
    const hook = this.phaseHook;
    if (hook !== null) hook(0, true);
    for (let intent = this.#queue.take(t); intent !== undefined; intent = this.#queue.take(t)) {
      this.#dispatch(intent);
    }
    ctx.reducedDetail = w.reducedDetail;
    this.#runPhase(phases[0] as System<World>[], ctx);
    stepPrepass(w.ants.cols, w.ants.hwm, t, w.reducedDetail, w.focus);
    if (hook !== null) hook(0, false);

    for (let p = 1; p < TICK_PHASES.length; p++) {
      if (hook !== null) hook(p, true);
      if (p === 10) w.ants.commit(t); // 'commit': deferred spawn and free, before user systems
      this.#runPhase(phases[p] as System<World>[], ctx);
      if (hook !== null) hook(p, false);
    }
    this.stats.spawnsRejected = w.ants.spawnsRejected;
    this.#next = t + 1;
    if ((t + 1) % HASH_INTERVAL_TICKS === 0) {
      const lanes = this.hash();
      const last = this.lastCheckpoint;
      last.tick = t;
      last.hashA = lanes[0] as number;
      last.hashB = lanes[1] as number;
      if (this.onCheckpoint !== null) this.onCheckpoint(t, last.hashA, last.hashB);
    }
  }

  /** Run `ticks` ticks. */
  run(ticks: number): void {
    for (let k = 0; k < ticks; k++) this.step();
  }

  /**
   * State hash lanes `[A, B]` (uint32) of the current state: header, entity store, then the
   * registered sections in tag order. Read-only; the returned array is reused.
   */
  hash(): Uint32Array {
    const h = this.#hasher;
    h.reset();
    for (const s of this.#sections) {
      const count = s.wordCount(this.world);
      h.word(s.tag);
      h.word(count);
      const before = h.wordCount;
      s.write(h, this.world);
      if (h.wordCount - before !== count) {
        throw new Error(
          `hash section ${s.tag} wrote ${h.wordCount - before} words, declared ${count}`,
        );
      }
    }
    return h.lanes();
  }

  #runPhase(systems: System<World>[], ctx: TickContext): void {
    for (let s = 0; s < systems.length; s++) (systems[s] as System<World>).run(ctx, this.world);
  }

  #dispatch(intent: Intent): void {
    this.stats.intentsApplied++;
    const handlers = this.#handlers as Record<string, ((i: Intent, w: World) => void) | undefined>;
    handlers[intent.kind]?.(intent, this.world);
  }

  #assertNotStarted(what: string): void {
    if (this.#started) throw new Error(`${what} must be called before the first step`);
  }
}

export function createSim(options: SimOptions): Sim {
  return new Sim(options);
}

function headerSection(nextTick: () => number, setNext: (t: number) => void): StateSection {
  return {
    tag: HashTag.HEADER,
    version: 1,
    wordCount: () => 10,
    write(h, w) {
      h.word(nextTick());
      h.word(w.seed);
      h.word(SIM_ENTITY_LAYOUT_VERSION);
      h.word(w.dataHash);
      h.word(w.reducedDetail ? 1 : 0);
      h.word(w.focus.layer);
      h.word(w.focus.cx0);
      h.word(w.focus.cy0);
      h.word(w.focus.cx1);
      h.word(w.focus.cy1);
    },
    read(src, w) {
      setNext(src.word());
      if (src.word() !== w.seed) throw new Error('save is for another seed');
      if (src.word() !== SIM_ENTITY_LAYOUT_VERSION)
        throw new Error('save has another entity layout');
      if (src.word() !== w.dataHash) throw new Error('save is for another data bundle');
      w.reducedDetail = src.word() !== 0;
      w.focus.layer = src.word();
      w.focus.cx0 = src.word() | 0;
      w.focus.cy0 = src.word() | 0;
      w.focus.cx1 = src.word() | 0;
      w.focus.cy1 = src.word() | 0;
    },
  };
}

function entitySection(): StateSection {
  return {
    tag: HashTag.ENTITIES,
    version: 1,
    wordCount(w) {
      const { hwm, columns } = w.ants;
      let words = 1;
      for (const c of columns) if (c.hashed) words += (hwm * c.slotBytes + 3) >> 2;
      return words;
    },
    write(h, w) {
      const store = w.ants;
      const hwm = store.hwm;
      h.word(hwm);
      for (const c of store.columns) {
        if (c.hashed) h.bytes(store.u32, store.u8, c.offset, hwm * c.slotBytes);
      }
    },
    read(src, w) {
      const store = w.ants;
      const hwm = src.word();
      for (const c of store.columns) {
        if (c.hashed) src.bytes(store.u8, c.offset, hwm * c.slotBytes);
      }
      store.restoreBookkeeping(hwm);
    },
  };
}
