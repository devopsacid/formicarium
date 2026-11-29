/**
 * War panel (ADR-011 section 5): the colony table (aggregate words 512..639, 8 rows of 16) and the
 * war header (640..655) of snapshot layout 5, with a pure reader and writer. The sim writes the
 * words (`war/aggregates.ts`); the stub and the fixtures use `writeWarPanel`. A scenario without
 * a war has all of them zero (`WAR_STATE` 0, so `readWarPanel` reports `state: NONE`).
 */
import { Agg } from './snapshot-layout.ts';

/** Colony rows in the table. */
export const WAR_MAX_COLONIES = 8;
/** `WAR_PLAYER_COLONY` and `WAR_WINNER` value: observer mode, or draw / none yet. */
export const WAR_NONE_COLONY = 255;

/** `Agg.WAR_STATE`. */
export const WarState = { NONE: 0, RUNNING: 1, ENDED: 2 } as const;
export type WarState = (typeof WarState)[keyof typeof WarState];

/** `Agg.WAR_END_REASON`. */
export const WarEndReason = { NONE: 0, ELIMINATION: 1, RAIDED_OUT: 2, TIMEOUT: 3 } as const;
export type WarEndReason = (typeof WarEndReason)[keyof typeof WarEndReason];

/** Colony row word `NEST_STATE`. */
export const NestWarState = { OK: 0, UNDER_ATTACK: 1, BREACHED: 2, RAIDED_OUT: 3 } as const;
export type NestWarState = (typeof NestWarState)[keyof typeof NestWarState];

/** Colony row word `CONTROL`. */
export const WarControl = { NONE: 0, PLAYER: 1, AI: 2 } as const;
export type WarControl = (typeof WarControl)[keyof typeof WarControl];

/** Colony row word `PROFILE_ID`; fixed forever. */
export const WarProfileId = { GENERIC: 0, LASIUS_NIGER: 1, TETRAMORIUM_CAESPITUM: 2 } as const;
export type WarProfileId = (typeof WarProfileId)[keyof typeof WarProfileId];

/** Offsets inside a colony row (word `Agg.COLONY_TABLE_FIRST + 16 * colony + offset`). */
export const WarCol = {
  ALIVE: 0,
  INSIDE: 1,
  FIGHTING: 2,
  INJURED: 3,
  DEAD_CUM: 4,
  KILLS_CUM: 5,
  FOOD_STORE: 6,
  FOOD_DELIVERED_CUM: 7,
  CORPSES_RETRIEVED_CUM: 8,
  RAID_PRESSURE_Q8: 9,
  NEST_STATE: 10,
  CONTROL: 11,
  PROFILE_ID: 12,
  START_ANTS: 13,
  // 14..15 reserved
} as const;

/** First and last word of the layout 5 war block (colony table plus war header and reserve). */
export const WAR_WORD_FIRST = Agg.COLONY_TABLE_FIRST;
export const WAR_WORD_LAST = 655;
export const WAR_WORDS = WAR_WORD_LAST - WAR_WORD_FIRST + 1; // 144

export interface WarColonyRow {
  alive: number;
  inside: number;
  fighting: number;
  injured: number;
  deadCum: number;
  killsCum: number;
  foodStore: number;
  foodDeliveredCum: number;
  corpsesRetrievedCum: number;
  /** Pressure x 255 / `breachUnits`. */
  raidPressureQ8: number;
  nestState: number;
  control: number;
  profileId: number;
  startAnts: number;
}

export interface WarPanel {
  state: number;
  colonyCount: number;
  /** `WAR_NONE_COLONY` (255) = observer. */
  playerColony: number;
  /** 255 = draw or none yet. */
  winner: number;
  endReason: number;
  endTick: number;
  maxTick: number;
  /** Exactly `colonyCount` rows (rows beyond it are zero in the buffer and not returned). */
  colonies: WarColonyRow[];
}

function rowBase(colony: number): number {
  return Agg.COLONY_TABLE_FIRST + Agg.COLONY_ROW_WORDS * colony;
}

/** Row `colony` (0..7) of the table; a row beyond the written ones reads as zeros. */
export function readWarColonyRow(agg: Int32Array, colony: number): WarColonyRow {
  if (!Number.isInteger(colony) || colony < 0 || colony >= WAR_MAX_COLONIES)
    throw new RangeError(`war colony ${colony} out of range 0..${WAR_MAX_COLONIES - 1}`);
  const b = rowBase(colony);
  const w = (k: number): number => agg[b + k] as number;
  return {
    alive: w(WarCol.ALIVE),
    inside: w(WarCol.INSIDE),
    fighting: w(WarCol.FIGHTING),
    injured: w(WarCol.INJURED),
    deadCum: w(WarCol.DEAD_CUM),
    killsCum: w(WarCol.KILLS_CUM),
    foodStore: w(WarCol.FOOD_STORE),
    foodDeliveredCum: w(WarCol.FOOD_DELIVERED_CUM),
    corpsesRetrievedCum: w(WarCol.CORPSES_RETRIEVED_CUM),
    raidPressureQ8: w(WarCol.RAID_PRESSURE_Q8),
    nestState: w(WarCol.NEST_STATE),
    control: w(WarCol.CONTROL),
    profileId: w(WarCol.PROFILE_ID),
    startAnts: w(WarCol.START_ANTS),
  };
}

/** Read the war header and the first `colonyCount` rows (clamped to 0..8, so a bad word is safe). */
export function readWarPanel(agg: Int32Array): WarPanel {
  const w = (i: number): number => agg[i] as number;
  const colonyCount = Math.max(0, Math.min(WAR_MAX_COLONIES, w(Agg.WAR_COLONY_COUNT)));
  const colonies: WarColonyRow[] = [];
  for (let c = 0; c < colonyCount; c++) colonies.push(readWarColonyRow(agg, c));
  return {
    state: w(Agg.WAR_STATE),
    colonyCount,
    playerColony: w(Agg.WAR_PLAYER_COLONY),
    winner: w(Agg.WAR_WINNER),
    endReason: w(Agg.WAR_END_REASON),
    endTick: w(Agg.WAR_END_TICK),
    maxTick: w(Agg.WAR_MAX_TICK),
    colonies,
  };
}

/**
 * Write the header and rows (for the stub and fixtures). Clears the whole war block first, so rows
 * at or beyond `colonyCount` and the reserved words are zero. Throws if there are more than 8
 * rows or `colonyCount` differs from `colonies.length`.
 */
export function writeWarPanel(agg: Int32Array, p: WarPanel): void {
  if (p.colonies.length > WAR_MAX_COLONIES)
    throw new RangeError(`war panel has ${p.colonies.length} colonies, the table holds 8`);
  if (p.colonyCount !== p.colonies.length)
    throw new RangeError('war panel colonyCount differs from colonies.length');
  agg.fill(0, WAR_WORD_FIRST, WAR_WORD_LAST + 1);
  agg[Agg.WAR_STATE] = p.state;
  agg[Agg.WAR_COLONY_COUNT] = p.colonyCount;
  agg[Agg.WAR_PLAYER_COLONY] = p.playerColony;
  agg[Agg.WAR_WINNER] = p.winner;
  agg[Agg.WAR_END_REASON] = p.endReason;
  agg[Agg.WAR_END_TICK] = p.endTick;
  agg[Agg.WAR_MAX_TICK] = p.maxTick;
  p.colonies.forEach((r, c) => {
    const b = rowBase(c);
    agg[b + WarCol.ALIVE] = r.alive;
    agg[b + WarCol.INSIDE] = r.inside;
    agg[b + WarCol.FIGHTING] = r.fighting;
    agg[b + WarCol.INJURED] = r.injured;
    agg[b + WarCol.DEAD_CUM] = r.deadCum;
    agg[b + WarCol.KILLS_CUM] = r.killsCum;
    agg[b + WarCol.FOOD_STORE] = r.foodStore;
    agg[b + WarCol.FOOD_DELIVERED_CUM] = r.foodDeliveredCum;
    agg[b + WarCol.CORPSES_RETRIEVED_CUM] = r.corpsesRetrievedCum;
    agg[b + WarCol.RAID_PRESSURE_Q8] = r.raidPressureQ8;
    agg[b + WarCol.NEST_STATE] = r.nestState;
    agg[b + WarCol.CONTROL] = r.control;
    agg[b + WarCol.PROFILE_ID] = r.profileId;
    agg[b + WarCol.START_ANTS] = r.startAnts;
  });
}
