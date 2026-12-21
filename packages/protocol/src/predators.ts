/**
 * Predator contract (ADR-015 and its addendum 2026-12-21, protocol 9, lane PRED-P): enums with
 * ids fixed forever, the per-run world flags, the `placePredator` intent and its FLG1 record
 * payload, the animal row codec of snapshot layout 6 and the predator panel (aggregate words
 * 656..673). Pure. No behaviour: the sim, the stub backend and the renderers build on it.
 */
import { ANIMAL_ROWS, ANIMAL_ROW_WORDS, Agg } from './snapshot-layout.ts';

/** Animal kinds, the `kind` byte of an animal row and the `animal` of `placePredator`. */
export const AnimalKind = {
  NONE: 0,
  WOLF_SPIDER: 1,
  JUMPING_SPIDER: 2,
  GROUND_BEETLE: 3,
  BIRD: 4,
  // 5 is reserved for Zodarion (slice 2), 6..15 for later kinds.
} as const;
export type AnimalKind = (typeof AnimalKind)[keyof typeof AnimalKind];
/** Highest kind id the formats allow (`kindId` in `predators.json` is 1..15). */
export const ANIMAL_KIND_MAX = 15;

/** The slice 1 kinds a player can drop. */
export function isPlaceAnimalKind(animal: number): boolean {
  return Number.isInteger(animal) && animal >= AnimalKind.WOLF_SPIDER && animal <= AnimalKind.BIRD;
}

/** Hunter state machine (addendum A); the `state` byte of an animal row. */
export const PredatorState = {
  SEARCH: 0,
  STALK: 1,
  STRIKE: 2,
  HANDLE: 3,
  SHELTER: 4,
  AMBUSH: 5,
  AREA_SEARCH: 6,
  HIDE: 7,
} as const;
export type PredatorState = (typeof PredatorState)[keyof typeof PredatorState];

/** Bird event state (`Agg.BIRD_STATE`). CIRCLING is the warning, STRIKING the visit. */
export const BirdState = { NONE: 0, CIRCLING: 1, STRIKING: 2, LEAVING: 3 } as const;
export type BirdState = (typeof BirdState)[keyof typeof BirdState];

/**
 * Per-run world flags (ADR-015 section 6.4): `init.predators`, FLG1 header byte 41 and the save
 * header @62 carry them. Bit 1 is free for a later "predator data loaded" flag. Other bits must
 * be 0; a reader refuses them as `version`.
 */
export const WorldFlag = { PREDATORS: 1 } as const;
export const WORLD_FLAGS_MASK = WorldFlag.PREDATORS;
export function isKnownWorldFlags(flags: number): boolean {
  return Number.isInteger(flags) && flags >= 0 && (flags & ~WORLD_FLAGS_MASK) === 0;
}

/** Why the last drop did nothing (`Agg.PRED_PLACE_REFUSED_WHY`, addendum F). */
export const PlaceRefusal = {
  NONE: 0,
  /** A blocked cell or water. */
  GROUND: 1,
  /** `maxAliveCount` placed walking predators. */
  LIMIT: 2,
  BIRD_ACTIVE: 3,
  /** Birds only. */
  NIGHT: 4,
  BIRD_COOLDOWN: 5,
} as const;
export type PlaceRefusal = (typeof PlaceRefusal)[keyof typeof PlaceRefusal];

/** Bits of aggregate word 656 (addendum G). */
export const PredEnabledBit = { ENABLED: 1, COLONY_SMALL: 2 } as const;

/** Animal row `flags` byte (row word 3, bits 24..31). */
export const AnimalRowFlag = { ALIVE: 1, PLACED: 2 } as const;

// --- placePredator intent -----------------------------------------------------------------

export interface PlacePredatorIntent {
  kind: 'placePredator';
  /** An `AnimalKind` (u8). */
  animal: number;
  /** Surface position, pu (i32). */
  x: number;
  y: number;
}

/** Log payload bytes of a `placePredator` record: u8 animal, u8 0, u16 0, i32 x, i32 y. */
export const PLACE_PREDATOR_PAYLOAD_BYTES = 12;

export function writePlacePredatorPayload(
  view: DataView,
  at: number,
  intent: PlacePredatorIntent,
): void {
  view.setUint8(at, intent.animal);
  view.setUint8(at + 1, 0);
  view.setUint16(at + 2, 0, true);
  view.setInt32(at + 4, intent.x, true);
  view.setInt32(at + 8, intent.y, true);
}

/** Read a payload; throws on non-zero pad bytes (the writer never produces them) and animal 0. */
export function readPlacePredatorPayload(
  view: DataView,
  at: number,
): { animal: number; x: number; y: number } {
  if (view.getUint8(at + 1) !== 0 || view.getUint16(at + 2, true) !== 0)
    throw new Error('placePredator record pad bytes are not zero');
  const animal = view.getUint8(at);
  if (animal === AnimalKind.NONE || animal > ANIMAL_KIND_MAX)
    throw new Error(`placePredator animal ${animal} is not a kind`);
  return { animal, x: view.getInt32(at + 4, true), y: view.getInt32(at + 8, true) };
}

// --- animal rows (snapshot layout 6) --------------------------------------------------------

export interface AnimalRow {
  /** pu. */
  posX: number;
  posY: number;
  /** Binary angle, u16. */
  heading: number;
  /** Generation, u16 (the renderer interpolates rows alive in both slots with an equal `gen`). */
  gen: number;
  /** `AnimalKind`, u8. */
  kind: number;
  /** `PredatorState`, u8. */
  state: number;
  /** Always 0 in slice 1. */
  layer: number;
  /** `AnimalRowFlag` bits. */
  flags: number;
  /** Lifetime kills. */
  kills: number;
  /** Ticks left in HANDLE or SHELTER (for the inspect card). */
  timer: number;
}

/** Row word indices. */
export const AnimalCol = {
  POS_X: 0,
  POS_Y: 1,
  /** heading in bits 0..15, gen in bits 16..31 */
  HEADING_GEN: 2,
  /** kind 0..7, state 8..15, layer 16..23, flags 24..31 */
  KIND_STATE: 3,
  KILLS: 4,
  TIMER: 5,
} as const;

function rowAt(index: number): number {
  if (!Number.isInteger(index) || index < 0 || index >= ANIMAL_ROWS)
    throw new RangeError(`animal row ${index} is outside 0..${ANIMAL_ROWS - 1}`);
  return index * ANIMAL_ROW_WORDS;
}

/** `words` is the slot's `animals` view (or any Int32Array of the block's words). */
export function readAnimalRow(words: Int32Array, index: number): AnimalRow {
  const at = rowAt(index);
  const hg = words[at + AnimalCol.HEADING_GEN] as number;
  const ks = words[at + AnimalCol.KIND_STATE] as number;
  return {
    posX: words[at + AnimalCol.POS_X] as number,
    posY: words[at + AnimalCol.POS_Y] as number,
    heading: hg & 0xffff,
    gen: (hg >>> 16) & 0xffff,
    kind: ks & 0xff,
    state: (ks >>> 8) & 0xff,
    layer: (ks >>> 16) & 0xff,
    flags: (ks >>> 24) & 0xff,
    kills: words[at + AnimalCol.KILLS] as number,
    timer: words[at + AnimalCol.TIMER] as number,
  };
}

export function writeAnimalRow(words: Int32Array, index: number, row: AnimalRow): void {
  const at = rowAt(index);
  words[at + AnimalCol.POS_X] = row.posX;
  words[at + AnimalCol.POS_Y] = row.posY;
  words[at + AnimalCol.HEADING_GEN] = ((row.gen & 0xffff) << 16) | (row.heading & 0xffff);
  words[at + AnimalCol.KIND_STATE] =
    (row.kind & 0xff) |
    ((row.state & 0xff) << 8) |
    ((row.layer & 0xff) << 16) |
    ((row.flags & 0xff) << 24);
  words[at + AnimalCol.KILLS] = row.kills;
  words[at + AnimalCol.TIMER] = row.timer;
}

// --- predator panel (aggregate words 656..673) -----------------------------------------------

export interface PredatorPanel {
  /** Bit 0 of word 656: the run's flag. */
  enabled: boolean;
  /** Bit 1 of word 656: the player colony is below `predationMinWorkersCount`. */
  colonySmall: boolean;
  /** Animal rows to scan, 0..64. */
  hwm: number;
  huntersAlive: number;
  placedAlive: number;
  killsHunterCum: number;
  killsBirdCum: number;
  birdState: number;
  birdKind: number;
  birdX: number;
  birdY: number;
  birdRadiusPu: number;
  birdPhaseTicks: number;
  birdEventsCum: number;
  placeRefusedCum: number;
  /** -1 = none. */
  lastKillTick: number;
  lastKillX: number;
  lastKillY: number;
  /** `PlaceRefusal`. */
  placeRefusedWhy: number;
}

export function readPredatorPanel(agg: Int32Array): PredatorPanel {
  const w = (i: number): number => agg[i] as number;
  const bits = w(Agg.PRED_ENABLED);
  return {
    enabled: (bits & PredEnabledBit.ENABLED) !== 0,
    colonySmall: (bits & PredEnabledBit.COLONY_SMALL) !== 0,
    hwm: Math.min(ANIMAL_ROWS, Math.max(0, w(Agg.PRED_HWM))),
    huntersAlive: w(Agg.PRED_HUNTERS_ALIVE),
    placedAlive: w(Agg.PRED_PLACED_ALIVE),
    killsHunterCum: w(Agg.PRED_KILLS_HUNTER_CUM),
    killsBirdCum: w(Agg.PRED_KILLS_BIRD_CUM),
    birdState: w(Agg.BIRD_STATE),
    birdKind: w(Agg.BIRD_KIND),
    birdX: w(Agg.BIRD_X),
    birdY: w(Agg.BIRD_Y),
    birdRadiusPu: w(Agg.BIRD_RADIUS_PU),
    birdPhaseTicks: w(Agg.BIRD_PHASE_TICKS),
    birdEventsCum: w(Agg.BIRD_EVENTS_CUM),
    placeRefusedCum: w(Agg.PRED_PLACE_REFUSED_CUM),
    lastKillTick: w(Agg.PRED_LAST_KILL_TICK),
    lastKillX: w(Agg.PRED_LAST_KILL_X),
    lastKillY: w(Agg.PRED_LAST_KILL_Y),
    placeRefusedWhy: w(Agg.PRED_PLACE_REFUSED_WHY),
  };
}

/** Writes words 656..673 only. */
export function writePredatorPanel(agg: Int32Array, p: PredatorPanel): void {
  agg[Agg.PRED_ENABLED] =
    (p.enabled ? PredEnabledBit.ENABLED : 0) | (p.colonySmall ? PredEnabledBit.COLONY_SMALL : 0);
  agg[Agg.PRED_HWM] = p.hwm;
  agg[Agg.PRED_HUNTERS_ALIVE] = p.huntersAlive;
  agg[Agg.PRED_PLACED_ALIVE] = p.placedAlive;
  agg[Agg.PRED_KILLS_HUNTER_CUM] = p.killsHunterCum;
  agg[Agg.PRED_KILLS_BIRD_CUM] = p.killsBirdCum;
  agg[Agg.BIRD_STATE] = p.birdState;
  agg[Agg.BIRD_KIND] = p.birdKind;
  agg[Agg.BIRD_X] = p.birdX;
  agg[Agg.BIRD_Y] = p.birdY;
  agg[Agg.BIRD_RADIUS_PU] = p.birdRadiusPu;
  agg[Agg.BIRD_PHASE_TICKS] = p.birdPhaseTicks;
  agg[Agg.BIRD_EVENTS_CUM] = p.birdEventsCum;
  agg[Agg.PRED_PLACE_REFUSED_CUM] = p.placeRefusedCum;
  agg[Agg.PRED_LAST_KILL_TICK] = p.lastKillTick;
  agg[Agg.PRED_LAST_KILL_X] = p.lastKillX;
  agg[Agg.PRED_LAST_KILL_Y] = p.lastKillY;
  agg[Agg.PRED_PLACE_REFUSED_WHY] = p.placeRefusedWhy;
}
