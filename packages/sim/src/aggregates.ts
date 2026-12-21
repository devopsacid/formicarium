/**
 * Aggregates for the host (ADR-004 section 6, words 0..199 are sim-owned). Layout version 1,
 * the same indices as protocol `Agg`:
 *
 *   0 ants alive          1 ants carrying        2 food delivered (cumulative, all colonies)
 *   3 food remaining      4 active field chunks  5 field deposits dropped (cumulative)
 *   6 spawns rejected     7 pile count           8..23 amount per pile (first 16 piles)
 *   24, 25 last checkpoint hash A and B          26 checkpoint tick (-1 = none yet)
 *
 * All Int32; instantaneous or cumulative, never per-tick deltas. Per-phase tick time is measured
 * by the host, not the sim. Words 27..199 are written as 0 (reserved) for a toy scenario.
 *
 * A living colony writes layout 2 (ADR-008 section i.2): words 0..26 as above with the pile
 * words in micrograms, and the colony panel block of colony 0 in words 27..199 exactly per
 * `Agg`. Nothing scans the entities here: the numbers are the census of the last colony-phase
 * window close (colony.ts), the ledger, the stores and the death counters. The stimulus and
 * policy words stay 0 until the allocation view is wired (`book.allocation`).
 */
import { writePredatorAggregates } from './predators/install.ts';
import {
  Agg,
  ColonyFlag,
  DEATH_CAUSE_COUNT,
  DeathCause,
  QueenState,
  writeColonyPanel,
  type ColonyPanel,
} from '@formicarium/protocol';
import { RoomFlag } from './climate.ts';
import { Census, DEATH_CAUSES, TICKS_PER_GAME_DAY } from './colony.ts';
import { InfectionState } from './disease.ts';
import { SOIL_HEADROOM } from './soil.ts';
import { EntranceFlag, MAX_ENTRANCES_PER_NEST } from './world.ts';
import { NO_ENTRANCE } from './nest.ts';
import type { Colony, LivingHandles } from './scenario.ts';
import { Carried } from './tasks.ts';
import { Flag, Kind } from './store.ts';
import { writeWarAggregates } from './war/aggregates.ts';

const INT32_MAX = 2_147_483_647;
/** ng to whole micrograms, saturating at Int32. */
const ug = (ng: number): number => {
  const v = Math.floor(ng / 1000);
  return v > INT32_MAX ? INT32_MAX : v;
};
const sum = (a: ArrayLike<number>, from: number, n: number): number => {
  let s = 0;
  for (let k = 0; k < n; k++) s += a[from + k] as number;
  return s;
};

export function writeAggregates(c: Colony, out: Int32Array, offset = 0): void {
  writeBaseAggregates(c, out, offset);
  writePredatorAggregates(c, out, offset);
}

function writeBaseAggregates(c: Colony, out: Int32Array, offset: number): void {
  if (c.living !== null) {
    writeLiving(c, c.living, out, offset);
    return;
  }
  const ants = c.sim.world.ants;
  const { flags, carriedType } = ants.cols;
  let carrying = 0;
  for (let i = 0, n = ants.hwm; i < n; i++) {
    if (((flags[i] as number) & Flag.ALIVE) !== 0 && carriedType[i] === Carried.FOOD) carrying++;
  }
  for (let k = 0; k < 200; k++) out[offset + k] = 0;
  out[offset + Agg.ANTS_ALIVE] = ants.liveCount;
  out[offset + Agg.ANTS_CARRYING] = carrying;
  out[offset + Agg.FOOD_DELIVERED] = c.stats.totalDelivered();
  out[offset + Agg.FOOD_REMAINING] = c.tables.foodRemaining();
  out[offset + Agg.ACTIVE_FIELD_CHUNKS] = c.fields.chunkCount;
  out[offset + Agg.FIELD_DEPOSITS_DROPPED] = c.fields.droppedDeposits;
  out[offset + Agg.SPAWNS_REJECTED] = ants.spawnsRejected;
  out[offset + Agg.PILE_COUNT] = c.tables.pileCount;
  const piles = Math.min(c.tables.pileCount, Agg.PILE_AMOUNT_LAST - Agg.PILE_AMOUNT_FIRST + 1);
  for (let p = 0; p < piles; p++)
    out[offset + Agg.PILE_AMOUNT_FIRST + p] = c.tables.pileAmount[p] as number;
  const last = c.sim.lastCheckpoint;
  out[offset + Agg.CHECKPOINT_HASH_A] = last.hashA | 0;
  out[offset + Agg.CHECKPOINT_HASH_B] = last.hashB | 0;
  out[offset + Agg.CHECKPOINT_TICK] = last.tick;
  if (c.war !== null) writeWarAggregates(c.war, c.stats, out, offset);
}

/** Food index of the first pile of a nutrient (else the first food of it), for the k words. */
function loadMultiplierOf(c: Colony, nutrient: number): number {
  const rt = c.runtime;
  if (rt === null) return 1;
  let food = -1;
  for (const p of rt.scenario.piles) {
    if (p.nutrient === nutrient) {
      food = p.food;
      break;
    }
  }
  for (let f = 0; food < 0 && f < rt.foods.count; f++)
    if (rt.foods.nutrient[f] === nutrient) food = f;
  const k = food < 0 ? 1 : (rt.tuning.colony.loadMultiplier[food] as number);
  return Math.round(k);
}

function writeLiving(c: Colony, l: LivingHandles, out: Int32Array, offset: number): void {
  const ants = c.sim.world.ants;
  const book = l.book;
  const ledger = l.ledger;
  const rt = c.runtime;
  if (rt === null) throw new Error('a living colony has a runtime');
  const g = (key: number): number => book.get(0, key);
  const tick = c.sim.nextTick;
  let loadsSugar = 0;
  let loadsPrey = 0;
  for (let n = 0; n < c.nests.count; n++) {
    if (c.nests.colony[n] !== 0) continue;
    loadsSugar += l.stores.loads[n * 2] as number;
    loadsPrey += l.stores.loads[n * 2 + 1] as number;
  }
  const d = book.deaths;
  const deathsCum = new Array<number>(DEATH_CAUSE_COUNT);
  const prevDeaths = new Array<number>(DEATH_CAUSE_COUNT);
  for (let k = 0; k < DEATH_CAUSE_COUNT; k++) {
    deathsCum[k] = (d.adultCum[k] as number) + (d.broodCum[k] as number);
    prevDeaths[k] = (d.adultPrev[k] as number) + (d.broodPrev[k] as number);
  }
  const qs = ledger.queenState[0] as number;
  const nestWorkers = g(Census.NEST_WORKERS);
  const cropCap = (rt.species[rt.scenario.speciesIndex]?.worker.cropCapNg as number) * nestWorkers;
  const queenCap = rt.tuning.colony.queenReserveCapNg;
  const a = book.allocation;
  const stimulusQ8 = new Array<number>(8).fill(0);
  const policyTarget = new Array<number>(7).fill(0);
  const biasEffQ8 = new Array<number>(8).fill(0);
  if (a !== null) {
    for (let k = 0; k < 8; k++) {
      stimulusQ8[k] = a.state.stimulus[k] as number;
      biasEffQ8[k] = (a.state.biasEffQ16[k] as number) >> 8;
    }
    for (let k = 0; k < 7; k++) policyTarget[k] = a.state.policy[k] as number;
  }
  const taskCount: number[] = [];
  for (let k = 0; k < 8; k++) taskCount.push(g(Census.TASK_FIRST + k));
  const ageBands = [0, 1, 2, 3].map((k) => g(Census.BAND_FIRST + k)) as ColonyPanel['ageBands'];
  const ageDecile: number[] = [];
  for (let k = 0; k < 10; k++) ageDecile.push(g(Census.DECILE_FIRST + k));

  for (let k = 0; k < 200; k++) out[offset + k] = 0;
  const o = out.subarray(offset, offset + 200);
  o[Agg.ANTS_ALIVE] = ants.liveCount;
  o[Agg.ANTS_CARRYING] = g(Census.CARRYING);
  o[Agg.FOOD_DELIVERED] = loadsSugar + loadsPrey;
  o[Agg.FOOD_REMAINING_UG] = ug(c.tables.foodRemaining());
  o[Agg.ACTIVE_FIELD_CHUNKS] = c.fields.chunkCount;
  o[Agg.FIELD_DEPOSITS_DROPPED] = c.fields.droppedDeposits;
  o[Agg.SPAWNS_REJECTED] = ants.spawnsRejected;
  o[Agg.PILE_COUNT] = c.tables.pileCount;
  const piles = Math.min(c.tables.pileCount, Agg.PILE_STOCK_UG_LAST - Agg.PILE_STOCK_UG_FIRST + 1);
  for (let p = 0; p < piles; p++)
    o[Agg.PILE_STOCK_UG_FIRST + p] = ug(c.tables.pileStock[p] as number);
  const last = c.sim.lastCheckpoint;
  o[Agg.CHECKPOINT_HASH_A] = last.hashA | 0;
  o[Agg.CHECKPOINT_HASH_B] = last.hashB | 0;
  o[Agg.CHECKPOINT_TICK] = last.tick;

  writeColonyPanel(o, {
    colony: 0,
    flags:
      ColonyFlag.LIVING_MODEL |
      (qs === QueenState.ALIVE ? ColonyFlag.QUEEN_ALIVE : 0) |
      (ledger.famine[0] !== 0 ? ColonyFlag.FAMINE : 0) |
      (book.orphan[0] !== 0 ? ColonyFlag.QUEEN_ABSENT : 0),
    gameDay: Math.floor(tick / TICKS_PER_GAME_DAY),
    workersOutside: g(Census.WORKERS_OUTSIDE),
    workers: g(Census.WORKERS),
    queens: g(Census.QUEENS),
    brood: g(Census.BROOD),
    corpses: g(Census.CORPSES),
    ageBands,
    taskCount,
    ageDecile,
    workersStarving: g(Census.WORKERS_STARVING),
    meanCropFillQ8: cropCap > 0 ? Math.floor((g(Census.NEST_CROP_NG) * 256) / cropCap) : 0,
    eggs: g(Census.EGGS),
    larvae: g(Census.LARVAE),
    pupae: g(Census.PUPAE),
    larvaeHungry: g(Census.LARVAE_HUNGRY),
    larvaeStalled: g(Census.LARVAE_STALLED),
    storeSugarUg: ug(l.stores.colonyTotal(0, 0)),
    storePreyUg: ug(l.stores.colonyTotal(0, 1)),
    cropsSugarUg: ug(g(Census.CROP_NG)),
    reservesSugarUg: ug(g(Census.RESERVE_NG)),
    carriedSugarUg: ug(g(Census.CARRIED_SUGAR_NG)),
    carriedPreyUg: ug(g(Census.CARRIED_PREY_NG)),
    broodPreyUg: ug(g(Census.BROOD_FED_NG)),
    queenPreyUg: ug(g(Census.QUEEN_FED_NG)),
    targetSugarUg: ug(g(Census.TARGET_SUGAR_NG)),
    targetPreyUg: ug(g(Census.TARGET_PREY_NG)),
    eggsLaidCum: ledger.eggsLaid[0] as number,
    eclosedCum: ledger.eclosed[0] as number,
    adultDeathsCum: sum(d.adultCum, 0, DEATH_CAUSES),
    broodDeathsCum: sum(d.broodCum, 0, DEATH_CAUSES),
    deathsCum,
    prevDay: {
      eggsLaid: book.prevLaid[0] as number,
      eclosed: book.prevEclosed[0] as number,
      adultDeaths: sum(d.adultPrev, 0, DEATH_CAUSES),
      broodDeaths: sum(d.broodPrev, 0, DEATH_CAUSES),
    },
    prevDayDeaths: prevDeaths,
    queen: {
      state: qs as QueenState,
      reserveQ8: queenCap > 0 ? Math.floor((g(Census.QUEEN_RESERVE_NG) * 256) / queenCap) : 0,
      satietyQ8: ledger.satietyQ16(0) >> 8,
      layRatePerGameDay: Math.floor(ledger.eggsPerGameDay(0)),
      ageGameDays: Math.floor(g(Census.QUEEN_AGE_TICKS) / TICKS_PER_GAME_DAY),
    },
    stimulusQ8,
    policyTarget,
    policyBiasEffQ8: biasEffQ8,
    corpsesCue: g(Census.CORPSES_CUE),
    corpsesMidden: g(Census.CORPSES_MIDDEN),
    corpsesSurface: g(Census.CORPSES_SURFACE),
    starveDeathsSurfaceCum: d.starveSurfaceCum[0] as number,
    loadsSugarCum: loadsSugar,
    loadsPreyCum: loadsPrey,
    loadMultiplierSugar: loadMultiplierOf(c, 0),
    loadMultiplierPrey: loadMultiplierOf(c, 1),
  });
  if (l.dig !== null) writeNestWords(c, l, out, offset);
  // ADR-006 section 8 and 11.4: the founding state, the cause the run ended with and the nanitics
  const f = l.founding;
  if (f !== null) {
    out[offset + Agg.FOUNDING_STATE] = f.stateWord(0);
    out[offset + Agg.RUN_END_CAUSE] = f.ended(0) ? f.endCause(0) : 0;
    out[offset + Agg.NANITICS_ECLOSED] = f.nanitics(0);
  }
}

/**
 * Words 448..470 (ADR-006 section 11.4) of a colony with a soil block: sums over the nests of
 * colony 0 from the nest counters, the derived rooms and climate, and one pass over the entity
 * columns for the three carrier and infection counts.
 */
function writeNestWords(c: Colony, l: LivingHandles, out: Int32Array, offset: number): void {
  for (let k = Agg.CELLS_DUG_CUM; k <= Agg.INFECTED_COUNT; k++) out[offset + k] = 0;
  const nests = c.nests;
  const nav = c.nav;
  const world = nests.world;
  const book = l.book;
  let dug = 0;
  let grains = 0;
  let marked = 0;
  let air = 0;
  let rooms = 0;
  let open = 0;
  let sealed = 0;
  let deepest = 0;
  let collapses = 0;
  let fallen = 0;
  let flooded = 0;
  let mound = 0;
  let co2 = 0;
  let main = -1;
  for (let n = 0; n < nests.count; n++) {
    if (nests.colony[n] !== 0 || nests.active[n] !== 1) continue;
    if (main < 0) main = n;
    dug += nests.cellsDug[n] as number;
    grains += nests.grainsToMound[n] as number;
    marked += l.dig?.markedFaceCells(n) ?? 0;
    air += nests.airCells(n);
    const deep = nests.airDeepest(n);
    if (deep > deepest) deepest = deep;
    collapses += nests.collapses[n] as number;
    fallen += nests.cellsCollapsed[n] as number;
    for (let k = 0; k < MAX_ENTRANCES_PER_NEST; k++) {
      const e = nests.entranceList[n * MAX_ENTRANCES_PER_NEST + k] as number;
      if (e === NO_ENTRANCE) continue;
      const f = world.entranceFlags[e] as number;
      if ((f & EntranceFlag.OPEN) !== 0) open++;
      else if ((f & EntranceFlag.SEALED) !== 0) sealed++;
      mound += world.entranceMound[e] as number;
    }
    if (nav !== null) {
      const rm = nav.rooms;
      const count = rm.count(n);
      rooms += count;
      for (let r = 1; r <= count; r++) {
        const v = nav.climate.co2Q8(n, r);
        if (v > co2) co2 = v;
        if ((nav.climate.roomFlags(n, r) & RoomFlag.FLOODED) !== 0) flooded += rm.cellCount(n, r);
      }
    }
    // mound cells: the solid cells of the headroom above the ground line, 8 grains each
    const soil = nests.soil;
    const plane = soil.soil(n);
    const w = soil.width(n);
    for (let y = 0; y < SOIL_HEADROOM; y++)
      for (let x = 0, at = y * soil.stride; x < w; x++) if (plane[at + x] !== 0) mound += 8;
  }
  out[offset + Agg.CELLS_DUG_CUM] = dug;
  out[offset + Agg.GRAINS_DUG_CUM] = grains;
  out[offset + Agg.GRAINS_ON_MOUND] = mound;
  out[offset + Agg.DIG_MARKED_CELLS] = marked;
  out[offset + Agg.AIR_CELLS] = air;
  out[offset + Agg.ROOM_COUNT] = rooms;
  out[offset + Agg.ENTRANCES_OPEN] = open;
  out[offset + Agg.ENTRANCES_SEALED] = sealed;
  out[offset + Agg.DEEPEST_CM] = deepest;
  out[offset + Agg.COLLAPSES_CUM] = collapses;
  out[offset + Agg.CELLS_COLLAPSED_CUM] = fallen;
  out[offset + Agg.BURIED_CUM] =
    (book.deaths.adultCum[DeathCause.BURIED] as number) +
    (book.deaths.broodCum[DeathCause.BURIED] as number);
  out[offset + Agg.FLOODED_CELLS] = flooded;
  if (main >= 0) out[offset + Agg.GROUNDWATER_DEPTH_CM] = (nests.groundwaterY[main] as number) >> 8;
  out[offset + Agg.RAIN_ACTIVE] = l.rain?.active ?? 0;
  out[offset + Agg.CO2_MAX_Q8] = co2;
  if (nav !== null && main >= 0) {
    const p = nav.climate.preferredBrood(main);
    out[offset + Agg.BROOD_ROOM_TEMPERATURE_CQ8] =
      p === 0 ? 0 : nav.climate.temperatureCQ8(main, p);
  }
  const ants = c.sim.world.ants;
  const { flags, carriedType, colony, infection, kind } = ants.cols;
  let soilCarriers = 0;
  let broodCarried = 0;
  let infected = 0;
  for (let i = 0, hwm = ants.hwm; i < hwm; i++) {
    if (((flags[i] as number) & Flag.ALIVE) === 0 || colony[i] !== 0) continue;
    const t = carriedType[i];
    if (t === Carried.SOIL) soilCarriers++;
    else if (t === Carried.BROOD) broodCarried++;
    const k = kind[i];
    if (
      (k === Kind.WORKER || k === Kind.QUEEN) &&
      ((infection[i] as number) & 3) === InfectionState.INFECTED
    )
      infected++;
  }
  out[offset + Agg.SOIL_CARRIERS] = soilCarriers;
  out[offset + Agg.BROOD_CARRIED] = broodCarried;
  out[offset + Agg.INFECTED_COUNT] = infected;
}
