/**
 * Snapshot buffer layout, version 6 (layout 2, 3, 4 and 5 helpers are kept as `*V2`, `*V3`, `*_V4` and `*V5` for the frozen fixtures; ADR-004 section 3; ADR-008 section i; ADR-015 section 6). Pure maths and typed views; no
 * Atomics here (the hold protocol lives in `snapshot-bridge.ts`, which `sim` does not import).
 */

export const SNAPSHOT_MAGIC = 0x464e5350;
export const SLOT_COUNT = 5;
export const NO_SLOT = 15;

/** Control block word indices (Int32Array of CONTROL_WORDS at byte 0). */
export const CONTROL_WORDS = 16;
export const CONTROL_BYTES = 64;
export const Ctl = {
  MAGIC: 0,
  LAYOUT_VERSION: 1,
  SLOT_COUNT: 2,
  SLOT_BYTES: 3,
  CAPACITY: 4,
  PAIR: 5,
  HELD: 6,
  WRITER_STATE: 7,
} as const;
export const WRITER_RUNNING = 0;
export const WRITER_PAUSED = 1;

/** Slot header (Uint32[16]) word indices. */
export const HEADER_WORDS = 16;
export const HEADER_BYTES = 64;
export const Hdr = {
  TICK: 0,
  HWM: 1,
  LIVE_COUNT: 2,
  FLAGS: 3,
  SPEED: 4,
  TICK_OF_DAY: 5,
} as const;
export const HDR_FLAG_REDUCED_DETAIL = 1;
export const HDR_FLAG_PAUSED = 2;

/**
 * Aggregates, 768 Int32 words at slot byte 64 (layout 5; layout 3 and 4 had 512, see `*_V4`;
 * layout 2 had 256, see `*_V2`).
 */
export const AGGREGATE_WORDS = 768;
export const AGGREGATE_BYTES = 3072;
export const AGGREGATE_WORDS_V4 = 512;
export const AGGREGATE_BYTES_V4 = 2048;
export const AGGREGATE_WORDS_V2 = 256;
export const AGGREGATE_BYTES_V2 = 1024;
export const AGGREGATE_OFFSET = HEADER_BYTES;
export const SIM_AGGREGATE_WORDS = 200;
export const Agg = {
  ANTS_ALIVE: 0,
  ANTS_CARRYING: 1,
  FOOD_DELIVERED: 2,
  FOOD_REMAINING: 3,
  ACTIVE_FIELD_CHUNKS: 4,
  FIELD_DEPOSITS_DROPPED: 5,
  SPAWNS_REJECTED: 6,
  PILE_COUNT: 7,
  PILE_AMOUNT_FIRST: 8,
  PILE_AMOUNT_LAST: 23,
  CHECKPOINT_HASH_A: 24,
  CHECKPOINT_HASH_B: 25,
  CHECKPOINT_TICK: 26,
  // Layout 2 (ADR-008 section i.2). Written by the sim, words 27..199; see `aggregates-v2.ts`.
  /** v2 name of word 3: sum over piles, ug. */
  FOOD_REMAINING_UG: 3,
  /** v2 name of words 8..23: stock per pile, ug. */
  PILE_STOCK_UG_FIRST: 8,
  PILE_STOCK_UG_LAST: 23,
  PANEL_COLONY: 27,
  COLONY_FLAGS: 28,
  GAME_DAY: 29,
  WORKERS_OUTSIDE: 30,
  WORKERS: 32,
  QUEENS: 33,
  BROOD: 34,
  CORPSES: 35,
  AGE_CALLOW: 36,
  AGE_NURSE: 37,
  AGE_MIDDLE: 38,
  AGE_FORAGER: 39,
  TASK_COUNT_FIRST: 40,
  TASK_COUNT_LAST: 47,
  AGE_DECILE_FIRST: 48,
  AGE_DECILE_LAST: 57,
  WORKERS_STARVING: 58,
  MEAN_CROP_FILL_Q8: 59,
  EGGS: 60,
  LARVAE: 61,
  PUPAE: 62,
  LARVAE_HUNGRY: 63,
  LARVAE_STALLED: 64,
  STORE_SUGAR_UG: 70,
  STORE_PREY_UG: 71,
  CROPS_SUGAR_UG: 72,
  RESERVES_SUGAR_UG: 73,
  CARRIED_SUGAR_UG: 74,
  CARRIED_PREY_UG: 75,
  BROOD_PREY_UG: 76,
  QUEEN_PREY_UG: 77,
  TARGET_SUGAR_UG: 78,
  TARGET_PREY_UG: 79,
  EGGS_LAID_CUM: 80,
  ECLOSED_CUM: 81,
  ADULT_DEATHS_CUM: 82,
  BROOD_DEATHS_CUM: 83,
  DEATHS_CUM_FIRST: 84,
  DEATHS_CUM_LAST: 99,
  PREV_DAY_EGGS_LAID: 100,
  PREV_DAY_ECLOSED: 101,
  PREV_DAY_ADULT_DEATHS: 102,
  PREV_DAY_BROOD_DEATHS: 103,
  PREV_DAY_DEATHS_FIRST: 104,
  PREV_DAY_DEATHS_LAST: 119,
  QUEEN_STATE: 120,
  QUEEN_RESERVE_Q8: 121,
  QUEEN_SATIETY_Q8: 122,
  QUEEN_LAY_RATE_PER_GAME_DAY: 123,
  QUEEN_AGE_GAME_DAYS: 124,
  STIMULUS_Q8_FIRST: 128,
  STIMULUS_Q8_LAST: 135,
  POLICY_TARGET_FIRST: 136,
  POLICY_TARGET_LAST: 142,
  POLICY_BIAS_EFF_Q8_FIRST: 144,
  POLICY_BIAS_EFF_Q8_LAST: 151,
  CORPSES_CUE: 152,
  CORPSES_MIDDEN: 153,
  CORPSES_SURFACE: 154,
  STARVE_DEATHS_SURFACE_CUM: 155,
  LOADS_SUGAR_CUM: 156,
  LOADS_PREY_CUM: 157,
  LOAD_MULTIPLIER_SUGAR: 158,
  LOAD_MULTIPLIER_PREY: 159,
  // Layout 3 (ADR-009 section 8.1). Colony block words 0..199 are sums over the colony's nests.
  STORE_SEED_UG: 160,
  TARGET_SEED_UG: 161,
  CARRIED_SEED_UG: 162,
  LOADS_SEED_CUM: 163,
  LOAD_MULTIPLIER_SEED: 164,
  /** Husk = opened - yields. */
  SEED_OPENED_UG_CUM: 165,
  PROCESS_YIELD_SUGAR_UG_CUM: 166,
  PROCESS_YIELD_PREY_UG_CUM: 167,
  /** Active nests. */
  NEST_COUNT: 168,
  NESTS_FOUNDED_CUM: 169,
  NESTS_ABANDONED_CUM: 170,
  WORKERS_RELOCATING: 171,
  QUEENS_REARED_CUM: 172,
  /** Biome temperature x 256. */
  TEMPERATURE_CQ8: 173,
  WORKERS_BY_CASTE_FIRST: 174,
  WORKERS_BY_CASTE_LAST: 181,
  /** Larvae and pupae by destined caste. */
  BROOD_DESTINED_BY_CASTE_FIRST: 182,
  BROOD_DESTINED_BY_CASTE_LAST: 189,
  // 190..199 reserved (leaf, fungus: 1.2). A 143rd policy word: target of key 7 (EXPANSION).
  POLICY_TARGET_EXPANSION: 143,
  /** Per-nest block: `MAX_NESTS` rows of `NEST_ROW_WORDS` words (see `aggregates-v3.ts`). */
  NEST_BLOCK_FIRST: 256,
  NEST_BLOCK_LAST: 447,
  // Written by the bridge (words 200 to 255).
  LAST_TICK_US: 200,
  AVG_TICK_US: 201,
  LAG_TICKS: 202,
  SKIPPED_PUBLISHES: 203,
  INTENTS_APPLIED: 204,
  /** Smoothed microseconds per tick phase, `PHASE_COUNT` words (ADR-004 section 6 addendum). */
  PHASE_US_FIRST: 205,
  PHASE_US_LAST: 216,
  // Layout 4 (ADR-006 section 11.4): nest-building words 448..470, player colony, summed over
  // its nests. 471..511 are reserved.
  CELLS_DUG_CUM: 448,
  GRAINS_DUG_CUM: 449,
  /** Accumulators plus 8 grains per mound cell. */
  GRAINS_ON_MOUND: 450,
  DIG_MARKED_CELLS: 451,
  /** Nest area in cm2. */
  AIR_CELLS: 452,
  ROOM_COUNT: 453,
  ENTRANCES_OPEN: 454,
  ENTRANCES_SEALED: 455,
  DEEPEST_CM: 456,
  COLLAPSES_CUM: 457,
  CELLS_COLLAPSED_CUM: 458,
  BURIED_CUM: 459,
  FLOODED_CELLS: 460,
  /** Main nest. */
  GROUNDWATER_DEPTH_CM: 461,
  RAIN_ACTIVE: 462,
  /** `FoundingState`; 6 = run ended. */
  FOUNDING_STATE: 463,
  /** `DeathCause` of the last death; 0 while running. */
  RUN_END_CAUSE: 464,
  NANITICS_ECLOSED: 465,
  /** Over listed rooms. */
  CO2_MAX_Q8: 466,
  /** Preferred brood room, degrees C x 256. */
  BROOD_ROOM_TEMPERATURE_CQ8: 467,
  SOIL_CARRIERS: 468,
  BROOD_CARRIED: 469,
  /** M2.7. */
  INFECTED_COUNT: 470,
  // Layout 5 (ADR-011 section 5.2): colony table, 8 rows of 16 words from `COLONY_TABLE_FIRST`
  // (row c at 512 + 16c; see `war-panel.ts` for the per-row offsets), then the war header.
  COLONY_TABLE_FIRST: 512,
  COLONY_ROW_WORDS: 16,
  COLONY_TABLE_LAST: 639,
  WAR_STATE: 640,
  WAR_COLONY_COUNT: 641,
  WAR_PLAYER_COLONY: 642,
  WAR_WINNER: 643,
  WAR_END_REASON: 644,
  WAR_END_TICK: 645,
  WAR_MAX_TICK: 646,
  // 647..655 reserved (war header).
  // Layout 6 (ADR-015 section 6.1 and addendum G): predator words, see `predators.ts` for the
  // panel codec. 674..767 are reserved for M4 (territory, fog, density statistics).
  /** Bit 0 predators on for this run, bit 1 the player colony is below the predation minimum. */
  PRED_ENABLED: 656,
  /** Animal rows to scan (<= 64). */
  PRED_HWM: 657,
  PRED_HUNTERS_ALIVE: 658,
  PRED_PLACED_ALIVE: 659,
  /** All colonies. */
  PRED_KILLS_HUNTER_CUM: 660,
  PRED_KILLS_BIRD_CUM: 661,
  /** `BirdState`. */
  BIRD_STATE: 662,
  /** `AnimalKind`. */
  BIRD_KIND: 663,
  /** pu. */
  BIRD_X: 664,
  BIRD_Y: 665,
  BIRD_RADIUS_PU: 666,
  /** Ticks left in the phase. */
  BIRD_PHASE_TICKS: 667,
  BIRD_EVENTS_CUM: 668,
  PRED_PLACE_REFUSED_CUM: 669,
  /** -1 = none. */
  PRED_LAST_KILL_TICK: 670,
  /** Where the last kill happened, pu (for the renderer's fading kill-site marker). */
  PRED_LAST_KILL_X: 671,
  PRED_LAST_KILL_Y: 672,
  /** `PlaceRefusal` of the last refused drop. */
  PRED_PLACE_REFUSED_WHY: 673,
} as const;

/** Names of the 12 tick phases in sim order (`TICK_PHASES` in sim; a test keeps them equal). */
export const PHASE_NAMES = [
  'intents',
  'env',
  'fields',
  'sensing',
  'decision',
  'movement',
  'interactions',
  'physiology',
  'colony',
  'population',
  'commit',
  'publish',
] as const;
/** Number of tick phases whose time the host reports (aggregate words 205 to 216). */
export const PHASE_COUNT = PHASE_NAMES.length;

/** Entity flags column bits (snapshot copy). */
export const EntityFlag = {
  ALIVE: 1,
  CARRYING: 2,
  FAR: 4,
  STARVING: 8,
  /** Layout 5: task FIGHT, or held by an opponent. */
  FIGHTING: 16,
  /** Layout 5: injury flag set. */
  INJURED: 32,
} as const;

/**
 * Animal block (layout 6, ADR-015 section 6.2): `ANIMAL_ROWS` rows of `ANIMAL_ROW_WORDS` Int32
 * words between the aggregates and the entity columns. Row `i` is animal slot `i`. The row codec
 * is `readAnimalRow` and `writeAnimalRow` in `predators.ts`.
 */
export const ANIMAL_ROWS = 64;
export const ANIMAL_ROW_WORDS = 6;
export const ANIMAL_BLOCK_WORDS = ANIMAL_ROWS * ANIMAL_ROW_WORDS; // 384
export const ANIMAL_BLOCK_BYTES = ANIMAL_BLOCK_WORDS * 4; // 1536
/** Slot byte of the animal block: after the header and the 768 aggregate words. */
export const ANIMAL_BLOCK_OFFSET = HEADER_BYTES + AGGREGATE_BYTES; // 3136

/**
 * Bytes per entity in the snapshot (layout 4 adds the u8 `carried`, the sim's `carriedType`;
 * layout 3 had 17 with the u8 `size`, layout 2 had 16).
 */
export const ENTITY_BYTES = 18;
export const ENTITY_BYTES_V3 = 17;
export const ENTITY_BYTES_V2 = 16;
/** Slot bytes before the entity columns: header + aggregates. */
export const ENTITY_COLUMNS_OFFSET = ANIMAL_BLOCK_OFFSET + ANIMAL_BLOCK_BYTES; // 4672
/** Layout 5 (no animal block); frozen for the v5 fixtures. */
export const ENTITY_COLUMNS_OFFSET_V5 = HEADER_BYTES + AGGREGATE_BYTES; // 3136
export const ENTITY_COLUMNS_OFFSET_V4 = HEADER_BYTES + AGGREGATE_BYTES_V4; // 2112
export const ENTITY_COLUMNS_OFFSET_V2 = HEADER_BYTES + AGGREGATE_BYTES_V2; // 1088

export function ceil64(n: number): number {
  return Math.ceil(n / 64) * 64;
}

/** Bytes per slot (multiple of 64) for entity capacity `capacity`. */
export function slotByteLength(capacity: number): number {
  return ceil64(ENTITY_COLUMNS_OFFSET + ENTITY_BYTES * capacity);
}

/** Byte offset of slot `s` inside a shared snapshot buffer. */
export function slotByteOffset(slotBytes: number, s: number): number {
  return CONTROL_BYTES + s * slotBytes;
}

/** Total SharedArrayBuffer size: control block plus five slots. */
export function snapshotByteLength(capacity: number): number {
  return CONTROL_BYTES + SLOT_COUNT * slotByteLength(capacity);
}

/** Bytes per slot for layout 5 (kept for the frozen snapshot-v5 fixtures). */
export function slotByteLengthV5(capacity: number): number {
  return ceil64(ENTITY_COLUMNS_OFFSET_V5 + ENTITY_BYTES * capacity);
}

/** Bytes per slot for layout 4 (kept for the frozen snapshot-v4 fixtures). */
export function slotByteLengthV4(capacity: number): number {
  return ceil64(ENTITY_COLUMNS_OFFSET_V4 + ENTITY_BYTES * capacity);
}

/** Bytes per slot for layout 3 (kept for the frozen snapshot-v3 fixtures). */
export function slotByteLengthV3(capacity: number): number {
  return ceil64(ENTITY_COLUMNS_OFFSET_V4 + ENTITY_BYTES_V3 * capacity);
}

/** Bytes per slot for layout 2 (kept for the frozen snapshot-v2 fixtures). */
export function slotByteLengthV2(capacity: number): number {
  return ceil64(ENTITY_COLUMNS_OFFSET_V2 + ENTITY_BYTES_V2 * capacity);
}

export interface SlotColumnOffsets {
  posX: number;
  posY: number;
  heading: number;
  gen: number;
  layer: number;
  flags: number;
  colony: number;
  visual: number;
  /** Body length in 0.1 mm (layout 3). */
  size: number;
  /** Carried type, the sim's `carriedType` (layout 4): 0 none, 5 brood, 6 soil, and so on. */
  carried: number;
}

/** Column byte offsets relative to the slot start. */
export function slotColumnOffsets(capacity: number): SlotColumnOffsets {
  return columnOffsetsAt(ENTITY_COLUMNS_OFFSET, capacity);
}

/** Layout 5 column offsets (no animal block), for the frozen v5 fixtures. */
export function slotColumnOffsetsV5(capacity: number): SlotColumnOffsets {
  return columnOffsetsAt(ENTITY_COLUMNS_OFFSET_V5, capacity);
}

/** Layout 4 column offsets (512 aggregate words), for the frozen v4 and v3 fixtures. */
export function slotColumnOffsetsV4(capacity: number): SlotColumnOffsets {
  return columnOffsetsAt(ENTITY_COLUMNS_OFFSET_V4, capacity);
}

function columnOffsetsAt(b: number, capacity: number): SlotColumnOffsets {
  const c = capacity;
  return {
    posX: b,
    posY: b + 4 * c,
    heading: b + 8 * c,
    gen: b + 10 * c,
    layer: b + 12 * c,
    flags: b + 13 * c,
    colony: b + 14 * c,
    visual: b + 15 * c,
    size: b + 16 * c,
    carried: b + 17 * c,
  };
}

/** Typed views over one slot. Reading or writing them is plain memory access. */
export interface SlotViews {
  readonly capacity: number;
  readonly header: Uint32Array;
  readonly aggregates: Int32Array;
  /** Layout 6: `ANIMAL_ROWS` x `ANIMAL_ROW_WORDS` words (`readAnimalRow`); zero beyond `PRED_HWM`. */
  readonly animals: Int32Array;
  readonly posX: Int32Array;
  readonly posY: Int32Array;
  readonly heading: Uint16Array;
  readonly gen: Uint16Array;
  readonly layer: Uint8Array;
  readonly flags: Uint8Array;
  readonly colony: Uint8Array;
  readonly visual: Uint8Array;
  /** Body length in 0.1 mm; 0 = unknown (a sim that does not publish sizes yet). */
  readonly size: Uint8Array;
  /** `carriedType` of the entity (layout 4); 0 = nothing. */
  readonly carried: Uint8Array;
}

/** Layout 5 slot views (no animal block); for the frozen v5 fixtures. */
export type SlotViewsV5 = Omit<SlotViews, 'animals'>;
/** Layout 3 slot views (no `carried` column); for the frozen v3 fixtures. */
export type SlotViewsV3 = Omit<SlotViews, 'carried' | 'animals'>;
/** Layout 2 slot views (no `size` or `carried` column, 256 aggregate words); for the frozen v2 fixtures. */
export type SlotViewsV2 = Omit<SlotViewsV3, 'size'>;

/** Create views over the slot that starts at `byteOffset` (a multiple of 4, in practice 64). */
export function createSlotViews(
  buffer: ArrayBufferLike,
  byteOffset: number,
  capacity: number,
): SlotViews {
  const o = slotColumnOffsets(capacity);
  const at = (rel: number): number => byteOffset + rel;
  return {
    capacity,
    header: new Uint32Array(buffer, at(0), HEADER_WORDS),
    aggregates: new Int32Array(buffer, at(AGGREGATE_OFFSET), AGGREGATE_WORDS),
    animals: new Int32Array(buffer, at(ANIMAL_BLOCK_OFFSET), ANIMAL_BLOCK_WORDS),
    posX: new Int32Array(buffer, at(o.posX), capacity),
    posY: new Int32Array(buffer, at(o.posY), capacity),
    heading: new Uint16Array(buffer, at(o.heading), capacity),
    gen: new Uint16Array(buffer, at(o.gen), capacity),
    layer: new Uint8Array(buffer, at(o.layer), capacity),
    flags: new Uint8Array(buffer, at(o.flags), capacity),
    colony: new Uint8Array(buffer, at(o.colony), capacity),
    visual: new Uint8Array(buffer, at(o.visual), capacity),
    size: new Uint8Array(buffer, at(o.size), capacity),
    carried: new Uint8Array(buffer, at(o.carried), capacity),
  };
}

/** Views over a layout 5 slot (read-only helper for the frozen v5 fixtures). */
export function createSlotViewsV5(
  buffer: ArrayBufferLike,
  byteOffset: number,
  capacity: number,
): SlotViewsV5 {
  const o = slotColumnOffsetsV5(capacity);
  const at = (rel: number): number => byteOffset + rel;
  return {
    capacity,
    header: new Uint32Array(buffer, at(0), HEADER_WORDS),
    aggregates: new Int32Array(buffer, at(AGGREGATE_OFFSET), AGGREGATE_WORDS),
    posX: new Int32Array(buffer, at(o.posX), capacity),
    posY: new Int32Array(buffer, at(o.posY), capacity),
    heading: new Uint16Array(buffer, at(o.heading), capacity),
    gen: new Uint16Array(buffer, at(o.gen), capacity),
    layer: new Uint8Array(buffer, at(o.layer), capacity),
    flags: new Uint8Array(buffer, at(o.flags), capacity),
    colony: new Uint8Array(buffer, at(o.colony), capacity),
    visual: new Uint8Array(buffer, at(o.visual), capacity),
    size: new Uint8Array(buffer, at(o.size), capacity),
    carried: new Uint8Array(buffer, at(o.carried), capacity),
  };
}

/** Layout 4 slot views (512 aggregate words); for the frozen v4 fixtures. */
export type SlotViewsV4 = SlotViewsV5;

/** Views over a layout 4 slot (read-only helper for the frozen v4 fixtures). */
export function createSlotViewsV4(
  buffer: ArrayBufferLike,
  byteOffset: number,
  capacity: number,
): SlotViewsV4 {
  const o = slotColumnOffsetsV4(capacity);
  const at = (rel: number): number => byteOffset + rel;
  return {
    capacity,
    header: new Uint32Array(buffer, at(0), HEADER_WORDS),
    aggregates: new Int32Array(buffer, at(AGGREGATE_OFFSET), AGGREGATE_WORDS_V4),
    posX: new Int32Array(buffer, at(o.posX), capacity),
    posY: new Int32Array(buffer, at(o.posY), capacity),
    heading: new Uint16Array(buffer, at(o.heading), capacity),
    gen: new Uint16Array(buffer, at(o.gen), capacity),
    layer: new Uint8Array(buffer, at(o.layer), capacity),
    flags: new Uint8Array(buffer, at(o.flags), capacity),
    colony: new Uint8Array(buffer, at(o.colony), capacity),
    visual: new Uint8Array(buffer, at(o.visual), capacity),
    size: new Uint8Array(buffer, at(o.size), capacity),
    carried: new Uint8Array(buffer, at(o.carried), capacity),
  };
}

/** Views over a layout 3 slot (read-only helper for the frozen v3 fixtures). */
export function createSlotViewsV3(
  buffer: ArrayBufferLike,
  byteOffset: number,
  capacity: number,
): SlotViewsV3 {
  const o = slotColumnOffsetsV4(capacity);
  const at = (rel: number): number => byteOffset + rel;
  return {
    capacity,
    header: new Uint32Array(buffer, at(0), HEADER_WORDS),
    aggregates: new Int32Array(buffer, at(AGGREGATE_OFFSET), AGGREGATE_WORDS_V4),
    posX: new Int32Array(buffer, at(o.posX), capacity),
    posY: new Int32Array(buffer, at(o.posY), capacity),
    heading: new Uint16Array(buffer, at(o.heading), capacity),
    gen: new Uint16Array(buffer, at(o.gen), capacity),
    layer: new Uint8Array(buffer, at(o.layer), capacity),
    flags: new Uint8Array(buffer, at(o.flags), capacity),
    colony: new Uint8Array(buffer, at(o.colony), capacity),
    visual: new Uint8Array(buffer, at(o.visual), capacity),
    size: new Uint8Array(buffer, at(o.size), capacity),
  };
}

/** Views over a layout 2 slot (read-only helper for old fixtures; the writer no longer exists). */
export function createSlotViewsV2(
  buffer: ArrayBufferLike,
  byteOffset: number,
  capacity: number,
): SlotViewsV2 {
  const b = ENTITY_COLUMNS_OFFSET_V2;
  const c = capacity;
  const at = (rel: number): number => byteOffset + rel;
  return {
    capacity,
    header: new Uint32Array(buffer, at(0), HEADER_WORDS),
    aggregates: new Int32Array(buffer, at(AGGREGATE_OFFSET), AGGREGATE_WORDS_V2),
    posX: new Int32Array(buffer, at(b), c),
    posY: new Int32Array(buffer, at(b + 4 * c), c),
    heading: new Uint16Array(buffer, at(b + 8 * c), c),
    gen: new Uint16Array(buffer, at(b + 10 * c), c),
    layer: new Uint8Array(buffer, at(b + 12 * c), c),
    flags: new Uint8Array(buffer, at(b + 13 * c), c),
    colony: new Uint8Array(buffer, at(b + 14 * c), c),
    visual: new Uint8Array(buffer, at(b + 15 * c), c),
  };
}

export function createControlView(buffer: SharedArrayBuffer | ArrayBuffer): Int32Array {
  return new Int32Array(buffer, 0, CONTROL_WORDS);
}

// PAIR word: bits 0-3 latest slot, bits 4-7 previous slot (15 = none), bits 8-31 sequence.
export function packPair(seq: number, latest: number, prev: number): number {
  return ((seq & 0xffffff) << 8) | (prev << 4) | latest;
}
export function pairLatest(pair: number): number {
  return pair & 15;
}
export function pairPrev(pair: number): number {
  return (pair >> 4) & 15;
}
/** Publish sequence, 0..2^24-1 (the word is a signed Int32; this is the unsigned field). */
export function pairSeq(pair: number): number {
  return pair >>> 8;
}
/** Sequence of the next publish: wraps at 24 bits. */
export function nextPairSeq(pair: number): number {
  return (pairSeq(pair) + 1) & 0xffffff;
}
/** Bitmask of the slots named by a PAIR word (latest and, if any, previous). */
export function pairMask(pair: number): number {
  const prev = pairPrev(pair);
  return (1 << pairLatest(pair)) | (prev === NO_SLOT ? 0 : 1 << prev);
}
/** Lowest zero bit among the low SLOT_COUNT bits of `busy`, or -1 if none. */
export function lowestFreeSlot(busy: number): number {
  for (let s = 0; s < SLOT_COUNT; s++) if ((busy & (1 << s)) === 0) return s;
  return -1;
}

/** Initial PAIR word: nothing published yet, sequence 0. */
export const PAIR_EMPTY = packPair(0, NO_SLOT, NO_SLOT);
