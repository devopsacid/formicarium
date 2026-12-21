/**
 * Scenario loading: builds the world tables from data, registers the sim systems and hash
 * sections, and queues the initial ants. The result bundles everything a host or the adapter
 * reads (world tables, statistics).
 */
import {
  ALL_SCENARIOS,
  ENV_SCENARIOS,
  PREDATOR_SCENARIOS,
  NEST_SCENARIOS,
  TUNING,
  WAR,
  DATA_BUNDLE_BYTES,
  getScenario,
} from '@formicarium/data';
import type { ScenarioDef, Tuning, WarDef } from '@formicarium/data';
import { cosQ14At, sinQ14At } from './detmath/angle.ts';
import { isqrt } from './detmath/fixed.ts';
import { murmur3Bytes } from './murmur.ts';
import { rand, systemKey, SystemId } from './rng.ts';
import { AntSystem } from './ants.ts';
import { TaskRegistry } from './tasks.ts';
import { AllocationSystem, allocationSection } from './allocation.ts';
import { NestWalker } from './nest-walk.ts';
import { NestNavigation } from './flowfield.ts';
import { Moisture } from './climate.ts';
import { UndertakerTask } from './undertaker.ts';
import { RainState, type SoilMoisture, type WaterSystem } from './water.ts';
import type { CollapseSystem } from './collapse.ts';
import type { DigSystem } from './dig.ts';
import type { FoundingSystem } from './founding.ts';
import { installSoilSystems } from './soil-systems.ts';
import { IdleTask } from './idle.ts';
import { NurseTask, queenHooks, type NurseHooks } from './nurse.ts';
import { SPAWN_ROLE_LAID_EGG, initAdultWorker } from './newborn.ts';
import { FieldSet, installFields } from './fields.ts';
import { ScenarioEvents, eventsSection, eventsSystem } from './events.ts';
import { DeathSystem, deathSection } from './death.ts';
import { NO_ENTRANCE, NestTable, addLegacyNest, legacySection, nestsSection } from './nest.ts';
import { SoilGrid, soilSection } from './soil.ts';
import { BroodSystem, initLaidEgg } from './brood.ts';
import { DiseaseSystem } from './disease.ts';
import { PhysiologySystem } from './physiology.ts';
import { TrophCounters, TrophallaxisSystem, storeReachGate } from './trophallaxis.ts';
import { ColonyLedger, QueenSystem } from './queen.ts';
import { ColonyBook, ColonySystem, livingColonySection } from './colony.ts';
import { NestStores } from './stores.ts';
import { dataHashFor } from './runtime/data-hash.ts';
import { WorldFlag } from '@formicarium/protocol';
import { createPredators, installPredators, type PredatorHandles } from './predators/install.ts';
import { loadDefaultRuntime, type Runtime } from './runtime/load.ts';
import { NestMode, pileOf, type RuntimeNestM2 } from './runtime/scenario.ts';
import { TerrainSim } from './terrain/sim.ts';
import { RUNOFF_OFFSET_TICKS } from './terrain/constants.ts';
import { installTerrain } from './terrain/install.ts';
import { applySectionCap } from './terrain/cap.ts';
import { terrainSection } from './terrain/section.ts';
import type { TickPhase } from './scheduler.ts';
import { createSim, type Sim } from './sim.ts';
import { DeathCause, ZoneKind } from '@formicarium/protocol';
import { Kind, sizeTenthMm } from './store.ts';
import { ExploreState, Task } from './tasks.ts';
import { loadTuning, type RuntimeTuning } from './tuning.ts';
import { LayeredSpatialHash } from './spatial-hash.ts';
import { installWar, loadWarRuntime, type WarHandles } from './war/index.ts';
import {
  ColonyStats,
  EntranceFlag,
  PILE_RENEW_PERIOD,
  WorldTables,
  colonySection,
  worldSection,
} from './world.ts';

const PU_PER_CM = 256;
/** The environment period of the runoff pass (ADR-001: 50 ticks). */
const ENV_PERIOD_TICKS = 50;

/** murmur3_32 (seed 0) of the data bundle: the `dataHash` of FLG1 headers (ADR-004). */
export const DATA_HASH: number = murmur3Bytes(DATA_BUNDLE_BYTES, 0);

/**
 * Systems of a living scenario by phase, in the order they run (ADR-008 section h). S2-A installs
 * the kernel ones (events in `intents`, pile renewal in `env`, the layered hash in `sensing`,
 * and the fields); later work packages append theirs through `installLivingSystems`, in this
 * order. Each phase lists the ids; a test checks that what is registered follows it.
 */
export const LIVING_PHASE_ORDER: Readonly<Record<TickPhase, readonly SystemId[]>> = {
  intents: [SystemId.INTENTS, SystemId.SOIL],
  env: [SystemId.ENV],
  fields: [SystemId.FIELDS],
  sensing: [SystemId.SENSING],
  decision: [SystemId.TASKS, SystemId.DECISION],
  movement: [SystemId.MOVEMENT],
  interactions: [SystemId.INTERACT, SystemId.TROPH, SystemId.SOIL],
  physiology: [SystemId.DISEASE, SystemId.PHYSIO, SystemId.BROOD, SystemId.DEATH, SystemId.QUEEN],
  colony: [SystemId.COLONY],
  population: [],
  commit: [],
  publish: [],
};

export interface ScenarioSimOptions {
  seed: number;
  /** Scenario id from the data package, or a definition. */
  scenario: string | ScenarioDef;
  /** Entity slots; defaults to the scenario's `capacityAnts`. */
  capacity?: number;
  /** Initial ants; defaults to the scenario's `antCount`. */
  antCount?: number;
  /** Override tunables (tests); defaults to the data file. */
  tuning?: Tuning;
  /** Field chunk pool size; defaults to the tuning's `chunkCap` (1,024). */
  maxFieldChunks?: number;
  /**
   * The converted data of a living scenario (`loadRuntime`). Defaults to `loadDefaultRuntime`
   * of the scenario id; required when `scenario` is a definition object that is not shipped.
   */
  runtime?: Runtime;
  /** Override the war data (tests); defaults to `war.json`. */
  war?: WarDef;
  /**
   * Run the disease system (M2-H). Default: on in M2 scenarios (a `soil` block), off in every
   * other scenario, whose data and hashes stay as they were.
   */
  disease?: boolean;
  /**
   * Diagnostics only (the paired bench control): run a biome scenario with its soil, tuning and
   * piles but without the terrain systems, so the cost of the terrain alone can be measured. The
   * run differs from the real one and has no TERRAIN section.
   */
  noTerrain?: boolean;
  /**
   * The run's predators flag (ADR-015): needs a biome scenario. Off by default; every flag-off run
   * is unchanged. The flag is part of the run's identity (data hash, input log, saves).
   */
  predators?: boolean;
}

/** A sim with a scenario loaded. */
export interface Colony {
  /** `toy` runs the M0 systems only; `living` runs the M1 colony (ADR-008 section b.7). */
  readonly model: 'toy' | 'living';
  readonly sim: Sim;
  readonly scenario: ScenarioDef;
  readonly tuning: RuntimeTuning;
  readonly tables: WorldTables;
  readonly stats: ColonyStats;
  /** Pheromone fields: deposit, sample, host chunk-read API. */
  readonly fields: FieldSet;
  /** Layered spatial hash, rebuilt each tick (query API). */
  readonly hash: LayeredSpatialHash;
  /** Nest chambers, zones, portals and stores; empty (`count` 0) in toy scenarios. */
  readonly nests: NestTable;
  /** Rooms, flow fields and climate of the nests (ADR-006 sections 6.2, 10), null in toy scenarios. */
  readonly nav: NestNavigation | null;
  /** Task registry (handlers, `setTask`, visual codes) of a living scenario, else null. */
  readonly tasks: TaskRegistry | null;
  /** Scenario events of a living scenario, else null. */
  readonly events: ScenarioEvents | null;
  /** The death path and its counters (S2-C) of a living scenario, else null. */
  readonly death: DeathSystem | null;
  /** Response-threshold allocation, stimuli and policy state (S2-C) of a living scenario. */
  readonly allocation: AllocationSystem | null;
  /** Converted data of a living scenario, else null. */
  readonly runtime: Runtime | null;
  /** Shared state and systems of a living colony (stores, ledger, brood, queen), else null. */
  readonly living: LivingHandles | null;
  /** The war of a two-colony war scenario (ADR-011), else null. */
  readonly war: WarHandles | null;
  /** The terrain of a biome scenario (ADR-012), else null; `terrain.view()` is the worker's read-only accessor. */
  readonly terrain: TerrainSim | null;
  /** The predators of a run with the flag on (ADR-015), else null. */
  readonly predators: PredatorHandles | null;
  /** `WorldFlag` bits of the run (0 or `WorldFlag.PREDATORS`): the input log and save header word. */
  readonly worldFlags: number;
}

/**
 * What the living systems share and what later work packages hook into: the nest stores, the
 * per-colony ledger (queen state, satiety, counters), the brood system (`feedLarva`, `hungry`,
 * `directFeeding`, `famineCannibalism`) and the queen system (`directFeeding`).
 */
export interface LivingHandles {
  readonly stores: NestStores;
  readonly ledger: ColonyLedger;
  readonly brood: BroodSystem;
  readonly queen: QueenSystem;
  /** Census, day windows, orphan flag and death counters (S1-D). */
  readonly book: ColonyBook;
  /** The colony phase system: `recount`, famine cannibalism. */
  readonly colonySystem: ColonySystem;
  /** Phase 8 physiology (the store-drinking fallback gate `storeAccess`). */
  readonly physiology: PhysiologySystem;
  /** Phase 7 trophallaxis (S2-D): exchange hook and counters (`book.troph`). */
  readonly trophallaxis: TrophallaxisSystem;
  /** The ant systems (decision, movement, interactions); set when the living systems install. */
  ants: AntSystem | null;
  /** Disease (M2-H); null when the scenario runs without it. */
  disease: DiseaseSystem | null;
  /** The rain clock (M2-G); null in a scenario without a soil block. */
  rain: RainState | null;
  /** Collapse (M2-G, ADR-006 section 9.1); null without a soil block. */
  collapse: CollapseSystem | null;
  /** The moisture class of a cell (M2-G); null without a soil block. */
  moisture: SoilMoisture | null;
  /** Groundwater, perched water and drowning (M2-G); null without a soil block. */
  water: WaterSystem | null;
  /** Digging, the mound, fills and the blueprint intent (M2-G); null without a soil block. */
  dig: DigSystem | null;
  /** The founding phase (M2-F, ADR-006 section 8); null unless the scenario starts with a founding queen. */
  founding: FoundingSystem | null;
}

const isLiving = (s: ScenarioDef): boolean => s.colonyModel === 'living';

function runtimeFor(
  scenario: ScenarioDef,
  options: Pick<ScenarioSimOptions, 'runtime' | 'seed' | 'predators'>,
): Runtime {
  if (options.runtime !== undefined) {
    if (options.runtime.terrain !== null && options.runtime.terrain.seed !== options.seed >>> 0)
      throw new Error(
        `the runtime of ${scenario.id} was loaded for seed ${options.runtime.terrain.seed}, not ${options.seed >>> 0}`,
      );
    return options.runtime;
  }
  if (
    !ALL_SCENARIOS.some((x) => x === scenario) &&
    !NEST_SCENARIOS.some((x) => x === scenario) &&
    !ENV_SCENARIOS.some((x) => x === scenario) &&
    !PREDATOR_SCENARIOS.some((x) => x === scenario)
  )
    throw new Error(`living scenario ${scenario.id} needs options.runtime (loadRuntime)`);
  // a biome scenario's soil variant and overrides are a function of the seed
  return loadDefaultRuntime(scenario.id, {
    seed: options.seed >>> 0,
    ...(options.predators === true ? { predators: true } : {}),
  });
}

/** Entities a living scenario spawns at tick 0, over all colonies. */
function founderTotal(rt: Runtime, colonyCount: number): number {
  const f = rt.scenario.founders;
  if (f === null) throw new Error(`living scenario ${rt.scenario.id} has no founders`);
  return colonyCount * (f.queens + f.workers + f.eggs + f.larvae + f.pupae);
}

export function createScenarioSim(options: ScenarioSimOptions): Colony {
  const scenario =
    typeof options.scenario === 'string' ? getScenario(options.scenario) : options.scenario;
  if (options.predators === true && !isLiving(scenario))
    throw new Error(`scenario(${scenario.id}): the predators flag needs a scenario with a biome`);
  const capacity = options.capacity ?? scenario.capacityAnts;
  let antCount = options.antCount ?? scenario.antCount;
  let dataHash = ALL_SCENARIOS.some((x) => x.id === scenario.id)
    ? dataHashFor(scenario.id)
    : DATA_HASH;
  let runtime: Runtime | undefined;
  if (isLiving(scenario)) {
    runtime = runtimeFor(scenario, options);
    antCount = founderTotal(runtime, scenario.colonyCount);
    dataHash = runtime.dataHash;
  }
  const sim = createSim({
    seed: options.seed,
    capacity,
    dataHash,
    spawnQueueCapacity: Math.max(4096, antCount),
  });
  return loadScenario(sim, scenario, runtime === undefined ? options : { ...options, runtime });
}

/**
 * Load `scenario` into a fresh sim (before its first step): world tables, hash sections and the
 * initial ants. Spawns are committed at the end of the first tick. `colonyModel: "toy"` is the
 * M0 loader, unchanged; `"living"` builds nests, the queen, founder workers and brood from the
 * runtime (ADR-008 section b.7).
 */
export function loadScenario(
  sim: Sim,
  scenario: ScenarioDef,
  options: Pick<
    ScenarioSimOptions,
    'antCount' | 'tuning' | 'maxFieldChunks' | 'runtime' | 'war' | 'noTerrain' | 'predators'
  > = {},
): Colony {
  if (isLiving(scenario))
    return loadLiving(
      sim,
      scenario,
      runtimeFor(scenario, { ...options, seed: sim.world.seed }),
      options,
    );
  const tuning = loadTuning(options.tuning ?? TUNING);
  const tables = new WorldTables(
    Math.round(scenario.worldWidthCm * PU_PER_CM),
    Math.round(scenario.worldHeightCm * PU_PER_CM),
  );
  for (const e of scenario.entrances)
    tables.addEntrance(Math.round(e.xCm * PU_PER_CM), Math.round(e.yCm * PU_PER_CM), 0, e.colony);
  for (const p of scenario.foodPiles)
    tables.addPile(
      Math.round(p.xCm * PU_PER_CM),
      Math.round(p.yCm * PU_PER_CM),
      0,
      Math.round(p.radiusCm * PU_PER_CM),
      p.amountUnits,
      p.qualityQ8,
    );
  const stats = new ColonyStats(scenario.colonyCount);
  sim.registerHashSection(worldSection(tables));
  sim.registerHashSection(colonySection(stats));
  const warRuntime =
    scenario.war === undefined
      ? null
      : loadWarRuntime(options.war ?? WAR, scenario, options.antCount);
  const fields = new FieldSet({
    widthPu: tables.widthPu,
    heightPu: tables.heightPu,
    colonyCount: scenario.colonyCount,
    tuning,
    ...(warRuntime === null ? {} : { extraTypes: [warRuntime.alarm.fieldType] }),
    ...(options.maxFieldChunks === undefined ? {} : { maxChunks: options.maxFieldChunks }),
    pendingCapacity: 5 * sim.world.ants.capacity + 1024,
  });
  installFields(sim, fields);
  const ants = new AntSystem(sim, tuning, tables, stats, fields);
  const colony: Colony = {
    model: 'toy',
    sim,
    scenario,
    tuning,
    tables,
    stats,
    fields,
    hash: ants.hash,
    nests: new NestTable(tables, new SoilGrid(0, 1, 1)),
    nav: null,
    tasks: null,
    events: null,
    death: null,
    allocation: null,
    runtime: null,
    living: null,
    war: null,
    terrain: null,
    predators: null,
    worldFlags: 0,
  };
  if (warRuntime !== null) {
    // a war scenario spawns its colonies itself, interleaved (ADR-011 section 3.2)
    return {
      ...colony,
      war: installWar({
        sim,
        scenario,
        tuning,
        tables,
        stats,
        fields,
        hash: ants.hash,
        war: options.war ?? WAR,
        rt: warRuntime,
      }),
    };
  }
  spawnInitialAnts(colony, options.antCount ?? scenario.antCount);
  return colony;
}

/**
 * Declare one nest row of an M2 scenario. A prebuilt nest is generated from the soil block,
 * carved and given its entrances now; a founding row stays inactive with no planes until the
 * queen founds it (M2-F, ADR-006 section 8).
 */
function addM2Nest(
  nests: NestTable,
  soil: SoilGrid,
  m2: RuntimeNestM2,
  def: ScenarioDef,
  colony: number,
  seed: number,
  terrain: TerrainSim | null,
): number {
  const prebuilt = m2.mode === NestMode.PREBUILT;
  const row = nests.count;
  const nest = nests.add({
    colony,
    active: prebuilt,
    sectionW: m2.sectionW,
    sectionD: m2.sectionD,
    anchorXPu: prebuilt ? m2.anchorXPu : 0,
    anchorYPu: prebuilt ? m2.anchorYPu : 0,
    axisBam: m2.axisBam,
    middenXPu: 0,
    middenYPu: 0,
  });
  nests.groundwaterY[nest] = m2.soil.groundwaterDepth * PU_PER_CM;
  if (!prebuilt) return nest;
  soil.generate(row, m2.sectionW, m2.sectionD, m2.soil, seed);
  // ADR-012 2.5: the stone cap and the wall footing under the surface kinds of the columns
  if (terrain !== null) applySectionCap(terrain, nests, row);
  for (const c of m2.carve) soil.carve(row, c.x, c.y, c.w, c.h, c.tag);
  m2.entranceX.forEach((cx, k) =>
    nests.registerEntrance(nest, cx, EntranceFlag.OPEN | (k === 0 ? EntranceFlag.MAIN : 0)),
  );
  const main = nests.entrance[nest] as number;
  const offX = Math.round((def.nest?.middenOffsetXCm ?? 0) * PU_PER_CM);
  const offY = Math.round((def.nest?.middenOffsetYCm ?? 0) * PU_PER_CM);
  nests.middenX[nest] =
    (main === NO_ENTRANCE ? m2.anchorXPu : (nests.world.entranceX[main] as number)) + offX;
  nests.middenY[nest] =
    (main === NO_ENTRANCE ? m2.anchorYPu : (nests.world.entranceY[main] as number)) + offY;
  return nest;
}

function loadLiving(
  sim: Sim,
  scenario: ScenarioDef,
  rt: Runtime,
  options: Pick<ScenarioSimOptions, 'maxFieldChunks' | 'disease' | 'noTerrain'>,
): Colony {
  const rs = rt.scenario;
  const nestDef = rs.nest;
  const nestM2 = rs.nestM2;
  if (nestDef === null && nestM2 === null)
    throw new Error(`living scenario ${scenario.id} has no nest`);
  const tuning = rt.tuning;
  const tables = new WorldTables(
    Math.round(scenario.worldWidthCm * PU_PER_CM),
    Math.round(scenario.worldHeightCm * PU_PER_CM),
    2,
  );
  for (const e of scenario.entrances)
    tables.addEntrance(Math.round(e.xCm * PU_PER_CM), Math.round(e.yCm * PU_PER_CM), 0, e.colony);
  // ADR-012: a biome run generates its terrain first; the biome's pile rules supply the piles
  // unless the scenario lists its own
  const terrain = rt.terrain === null || options.noTerrain === true ? null : installTerrain(rt);
  const piles =
    terrain !== null && rs.piles.length === 0
      ? terrain.piles.map((p, i) =>
          pileOf(p, rt.foods, `biome(${rt.terrain?.biome.id}).pileRules[${i}]`),
        )
      : rs.piles;
  for (const p of piles)
    tables.addPile(p.xPu, p.yPu, 0, p.radiusPu, p.stockNg, p.qualityQ8, {
      nutrient: p.nutrient,
      food: p.food,
      cap: p.capNg,
      renewQ8: p.renewNgPerTickQ8,
    });
  // one nest row per colony (ADR-006 section 4.3 legacy carve, or the M2 section); the soil
  // planes are allocated here for every row the scenario may use
  const legacyDim = nestDef === null ? null : legacySection(nestDef.wPu, nestDef.hPu);
  const soil =
    nestM2 !== null
      ? new SoilGrid(
          Math.max(nestM2.maxNests, scenario.colonyCount),
          nestM2.sectionW,
          nestM2.sectionD,
        )
      : new SoilGrid(
          scenario.colonyCount,
          (legacyDim as { w: number }).w,
          (legacyDim as { d: number }).d,
        );
  const nests = new NestTable(tables, soil);
  // M2-N: rooms, flow fields and climate follow every topology commit (registered after the kernel's own)
  const moistThresholdQ8 = rt.tuning.nest.collapse.moistThresholdQ8;
  const nav = new NestNavigation(nests, rt.tuning.nest, {
    surfaceTempCQ8: Math.round(tuning.colony.m1TemperatureC * 256),
    moistureClass: () =>
      nestM2 !== null && nestM2.soil.moistureBaseQ8 < moistThresholdQ8
        ? Moisture.DRY
        : Moisture.MOIST,
  });
  for (let c = 0; c < scenario.colonyCount; c++) {
    if (nestM2 !== null) {
      addM2Nest(
        nests,
        soil,
        nestM2,
        rs.def,
        c,
        sim.world.seed,
        terrain === null ? null : terrain.sim,
      );
      continue;
    }
    const legacy = nestDef as NonNullable<typeof nestDef>;
    // the colony's first entrance
    let entrance = -1;
    for (let e = 0; e < tables.entranceCount && entrance < 0; e++)
      if (tables.entranceColony[e] === c) entrance = e;
    if (entrance < 0) throw new Error(`colony ${c} of ${scenario.id} has no entrance`);
    addLegacyNest(nests, {
      colony: c,
      entrance,
      widthPu: legacy.wPu,
      heightPu: legacy.hPu,
      portalXPu: legacy.portalXPu,
      middenOffsetXPu: legacy.middenOffsetXPu,
      middenOffsetYPu: legacy.middenOffsetYPu,
      zones: legacy.zones.map((z) => ({
        kind: z.kind,
        x0: z.xPu,
        y0: z.yPu,
        x1: z.xPu + z.wPu,
        y1: z.yPu + z.hPu,
      })),
    });
  }
  // rows the scenario may still use (`maxNests`) are declared inactive now: their planes and
  // bucket grids exist, so founding in the tick allocates nothing (ADR-006 section 3.3)
  while (nests.count < soil.rows)
    nests.add({
      colony: 0,
      active: false,
      sectionW: soil.maxW,
      sectionD: soil.maxD,
      anchorXPu: 0,
      anchorYPu: 0,
      axisBam: 0,
      middenXPu: 0,
      middenYPu: 0,
    });
  soil.commitTopology(); // derived tag boxes exist before the founders are placed
  const stats = new ColonyStats(scenario.colonyCount);
  const rain = nestM2 === null ? null : new RainState();
  const events = new ScenarioEvents(
    rs.events,
    { tables, nests, ants: sim.world.ants },
    rain === null ? {} : { rain, rainCheckTicks: rt.tuning.nest.collapse.rainCheckTicks },
  );
  // S2-C: the single death path, its counters (hashed) and the queen-removal event on top of it
  const death = new DeathSystem(
    {
      ants: sim.world.ants,
      nests,
      cueDelayTicks: tuning.colony.deathCueDelayTicks,
      decayTicks: tuning.colony.corpseDecayTicks,
      periodTicks: tuning.colony.physiologyPeriodTicks,
      clock: () => sim.nextTick,
      onQueenDeath: (row) => {
        if (nav.queenSeat !== null) nav.reseed(row);
      },
    },
    scenario.colonyCount,
  );
  events.onRemoveQueen = (i) => void death.die(i, DeathCause.REMOVED);
  sim.registerHashSection(deathSection(death.counters));
  sim.registerHashSection(worldSection(tables));
  sim.registerHashSection(nestsSection(nests));
  sim.registerHashSection(soilSection(soil));
  sim.registerHashSection(eventsSection(events, rain));
  if (terrain !== null) {
    terrain.sim.bindNests(nests);
    sim.registerHashSection(terrainSection(terrain.sim));
  }
  const fields = new FieldSet({
    widthPu: tables.widthPu,
    heightPu: tables.heightPu,
    colonyCount: scenario.colonyCount,
    tuning,
    ...(rt.predators === null ? {} : { extraTypes: [rt.predators.alarmField] }),
    ...(options.maxFieldChunks === undefined ? {} : { maxChunks: options.maxFieldChunks }),
    pendingCapacity: 5 * sim.world.ants.capacity + 1024,
  });
  const hash = new LayeredSpatialHash(
    nests.hashLayers(tables.widthPu, tables.heightPu),
    sim.world.ants.capacity,
  );
  // S1-C: the stores, the ledger (hash section) and the brood and queen systems
  const stores = new NestStores(nests, rt.foods);
  const ledger = new ColonyLedger(scenario.colonyCount);
  // S1-D: the colony bookkeeping; the COLONY hash section holds the stats, the ledger and the book
  const book = new ColonyBook(scenario.colonyCount);
  sim.registerHashSection(livingColonySection(stats, ledger, book, stores));
  const brood = new BroodSystem({ ants: sim.world.ants, rt, nests, stores, ledger });
  const living: LivingHandles = {
    stores,
    ledger,
    brood,
    queen: new QueenSystem(rt, nests, stores, ledger),
    book,
    colonySystem: new ColonySystem({
      ants: sim.world.ants,
      rt,
      nests,
      stores,
      ledger,
      book,
      brood,
    }),
    physiology: new PhysiologySystem(rt, nests, stores),
    ants: null,
    disease: null,
    rain,
    collapse: null,
    moisture: null,
    water: null,
    dig: null,
    founding: null,
    trophallaxis: new TrophallaxisSystem({
      hash,
      rt,
      nests,
      counters: new TrophCounters(scenario.colonyCount),
    }),
  };
  // S2-C: the task registry and the allocation (hashed state, policy intents)
  const tasks = new TaskRegistry(sim.world.ants.cols);
  const allocation = new AllocationSystem({
    ants: sim.world.ants,
    nests,
    stores,
    registry: tasks,
    rt,
    colonyCount: scenario.colonyCount,
    withDig: nestM2 !== null,
  });
  sim.registerHashSection(allocationSection(allocation.state));
  // `die()` is the only place deaths are counted: the bookkeeping reads its counters, and the
  // brood system's cannibalism goes through it too
  living.book.useDeathCounters(death.counters);
  living.book.allocation = allocation;
  living.brood.killBrood = (i) => void death.die(i, DeathCause.CANNIBALISED);
  book.troph = living.trophallaxis.counters; // S2-D
  let predators: PredatorHandles | null = null;
  if (rt.predators !== null) {
    if (terrain === null) throw new Error(`scenario(${scenario.id}): predators need the terrain`);
    predators = createPredators(
      {
        sim,
        scenario,
        tuning: rt.tuning,
        tables,
        fields,
        hash,
        nests,
        terrain: terrain.sim,
        death,
        book,
      },
      rt.predators,
    );
  }
  const colony: Colony = {
    model: 'living',
    sim,
    scenario,
    tuning,
    tables,
    stats,
    fields,
    hash,
    nests,
    nav,
    tasks,
    events,
    death,
    allocation,
    runtime: rt,
    living,
    war: null,
    terrain: terrain === null ? null : terrain.sim,
    predators,
    worldFlags: predators === null ? 0 : WorldFlag.PREDATORS,
  };
  installLivingSystems(colony, fields, options.disease ?? rs.nestM2 !== null);
  spawnFounders(colony);
  installPredators(colony);
  return colony;
}

/**
 * Register the systems of a living colony in `LIVING_PHASE_ORDER`. Later work packages append
 * their systems here, in phase order (ADR-008 section l, conflict note 2).
 */
function installLivingSystems(c: Colony, fields: FieldSet, withDisease: boolean): void {
  const { sim, tables, hash } = c;
  const events = c.events as ScenarioEvents;
  sim.register('intents', eventsSystem(events));
  const terrain = c.terrain;
  const rain = c.living?.rain ?? null;
  sim.register('env', {
    id: SystemId.ENV,
    run: (ctx) => {
      if (ctx.tick % PILE_RENEW_PERIOD === 0) tables.renewPiles();
      // the runoff pass, once per environment period at the fixed offset (ADR-012 2.4 item 5)
      if (terrain !== null && ctx.tick % ENV_PERIOD_TICKS === RUNOFF_OFFSET_TICKS)
        terrain.runoff(ctx.tick, rain);
    },
  });
  installFields(sim, fields);
  sim.register('sensing', {
    id: SystemId.SENSING,
    run: (_ctx, w) => hash.rebuild(w.ants.cols, w.ants.hwm, true),
  });
  // S1-B: physiology (phase 8, first of the physiology systems)
  const rt = c.runtime as Runtime;
  const living = c.living as LivingHandles;
  const stores = living.stores;
  const physiology = living.physiology;
  const death = c.death as DeathSystem;
  physiology.onDeath = (i, cause) => void death.die(i, cause);
  if (withDisease) {
    // M2-H: source counts first, then the per-ant visit inside physiology, contacts from trophallaxis
    const disease = new DiseaseSystem({
      ants: sim.world.ants,
      nests: c.nests,
      tuning: rt.tuning.nest.disease,
      hash,
      periodTicks: rt.tuning.colony.physiologyPeriodTicks,
      seed: sim.world.seed,
      clock: () => sim.nextTick,
      die: (i, cause) => death.die(i, cause),
    });
    living.disease = disease;
    physiology.visitHook = disease.visit;
    living.trophallaxis.onExchange = (donor, recipient) => disease.onContact(donor, recipient);
    sim.register('physiology', disease);
  }
  sim.register('physiology', physiology);
  // S2-C: task allocation (TASKS, before the ant systems), then S2-B: the ant systems (decision,
  // movement, interactions); FORAGE unloads through `StoreApi`, implemented by `NestStores`.
  const tasks = c.tasks as TaskRegistry;
  const allocation = c.allocation as AllocationSystem;
  sim.register('decision', allocation);
  sim.setIntentHandler('policy', (intent) => allocation.handleIntent(intent));
  // S2-C nest tasks: nurses carry the protein while the allocation is on, and the brood and the
  // queen stop drawing it from the store themselves
  const nav = c.nav as NestNavigation;
  living.queen.navigation = nav; // the queen lives in the preferred BROOD room of a nest with several rooms (S2)
  nav.queenSeat = (row) => living.queen.seatOf(row, sim.world.ants);
  const walker = new NestWalker(
    sim.world.ants.cols,
    c.tuning.ant,
    rt.species,
    rt.tuning.colony.starveSpeedQ8,
    systemKey(SystemId.TASKS, 0),
  );
  const nurseHooks: NurseHooks = {
    brood: living.brood,
    queen: queenHooks(sim.world.ants, rt, living.ledger, (layer) => {
      const row = c.nests.nestOfLayer(layer);
      return row >= 0 && nav.rooms.count(row) > 1;
    }),
  };
  allocation.nurse = nurseHooks;
  new NurseTask({
    ants: sim.world.ants,
    nests: c.nests,
    stores,
    registry: tasks,
    rt,
    hash,
    walker,
    hooks: nurseHooks,
    queenSlot: (colony) => allocation.queenSlot(colony),
    ledger: living.ledger,
    nav,
  });
  const idle = new IdleTask({
    ants: sim.world.ants,
    nests: c.nests,
    stores,
    registry: tasks,
    rt,
    walker,
    nav,
  });
  allocation.idle = idle;
  // food spreads through the colony: an empty crop is fed from the store only near the store zone;
  // farther idle ants walk there (IDLE FEED), the rest live on trophallaxis
  physiology.storeAccess = storeReachGate(c.nests, rt.tuning.colony.storeReachPu);
  new UndertakerTask({
    ants: sim.world.ants,
    nests: c.nests,
    registry: tasks,
    rt,
    ant: c.tuning.ant,
    hash,
    walker,
    nav,
  });
  const feedDirectly = (on: boolean): void => {
    living.brood.directFeeding = !on;
    living.queen.directFeeding = !on;
  };
  tasks.onAllocationEnabled = feedDirectly;
  feedDirectly(tasks.allocationEnabled);
  living.ants = new AntSystem(sim, c.tuning, tables, c.stats, fields, hash, {
    nests: c.nests,
    registry: tasks,
    store: stores,
    foods: rt.foods,
    species: rt.species,
    ledger: living.ledger,
    nav,
    terrain,
    panic: c.predators === null ? null : c.predators.panic,
  });
  // surface drowning of an ant caught in deep water (ADR-012 2.4 item 3)
  if (terrain !== null) {
    const seed = sim.world.seed;
    const cols = sim.world.ants.cols;
    physiology.surfaceGate = terrain.deepGate;
    physiology.surfaceGateWidth = terrain.envWidth;
    physiology.surfaceHook = (i, tick) =>
      terrain.drownVisit(
        cols.posX[i] as number,
        cols.posY[i] as number,
        tick,
        sim.world.ants.idOf(i),
        seed,
      );
  }
  // S2-D: trophallaxis follows the store interactions in the same phase
  sim.register('interactions', living.trophallaxis);
  // S1-C: brood (phase 8, after physiology), S2-C: corpse cue, decay and the day rollover of the
  // death counters, then S1-C's queen
  sim.register('physiology', living.brood);
  sim.register('physiology', death);
  sim.register('physiology', living.queen);
  // S1-D: the colony phase (census, famine, windows). Famine cannibalism moved here from brood;
  // eaten brood is counted through the death counters.
  living.brood.selfCannibalism = false;
  const eat = living.brood.killBrood;
  living.brood.killBrood = (i, colony, tick) => {
    eat(i, colony, tick);
    living.book.fallback?.recordBrood(colony, DeathCause.CANNIBALISED);
  };
  sim.register('colony', living.colonySystem);
  // ADR-006 section 12: one topology commit per changed nest at the end of each phase that can
  // change the planes (intents now, interactions); the consumers are the derived tag boxes here
  // and rooms, fields and climate from M2-N. Registered last so it runs after the phase's systems.
  const soil = c.nests.soil;
  const commit = {
    id: SystemId.SOIL,
    run: (): void => {
      if (soil.topologyPending) soil.commitTopology();
    },
  };
  // the environment cadence of the climate (ADR-006 section 10.2: every `environmentPeriodTicks`,
  // staggered by nest row) runs after the intents-phase commit; it only reads hashed state
  const envPeriod = rt.tuning.nest.climate.environmentPeriodTicks;
  sim.register('intents', {
    id: SystemId.SOIL,
    run: (ctx): void => {
      if (soil.topologyPending) soil.commitTopology();
      for (let row = 0; row < soil.rows; row++)
        if ((ctx.tick + row) % envPeriod === 0) {
          c.living?.water?.environment(row, ctx.tick); // M2-G: groundwater and ponds, then the climate
          nav.environment(row);
          c.living?.collapse?.refreshUnstable(row, nav.rooms, nav.climate); // RoomFlag.UNSTABLE
        }
    },
  });
  sim.register('interactions', commit);
  installSoilSystems(c, walker); // M2-G: collapse, digging and water of a scenario with a soil block
}

/** Spawn roles in `spawnArgs[q * 4]` of a living scenario. */
const Role = { QUEEN: 1, WORKER: 2, EGG: 3, LARVA: 4, PUPA: 5 } as const;

/**
 * Queue the founders of every colony (queen, workers, eggs, larvae, pupae) in the nest chamber
 * (ADR-008 sections k and c.2). Worker ages and brood progress are spread evenly. Founders start
 * with crops 60 % full and full reserves (ADR-008 a.4); workers rest (`task` 0).
 */
function spawnFounders(c: Colony): void {
  const { sim, nests } = c;
  const rt = c.runtime as Runtime;
  const f = rt.scenario.founders as NonNullable<typeof rt.scenario.founders>;
  const sp = rt.species[rt.scenario.speciesIndex];
  if (sp === undefined) throw new Error('living scenario without a species');
  const col = rt.tuning.colony;
  const ants = sim.world.ants;
  const seed = sim.world.seed;
  const world = systemKey(SystemId.WORLDGEN, 0);
  const pt = new Int32Array(2);
  const speciesIndex = rt.scenario.speciesIndex;

  ants.onSpawn = (i, q) => {
    const k = ants.spawnArgs[q * 4 + 1] as number;
    const count = ants.spawnArgs[q * 4 + 2] as number;
    const role = ants.spawnArgs[q * 4] as number;
    const cols = ants.cols;
    const id = ants.idOf(i);
    const nest = cols.nest[i] as number;
    cols.species[i] = speciesIndex;
    if (nests.nestOfLayer(cols.layer[i] as number) >= 0 && nests.entrance[nest] !== NO_ENTRANCE) {
      // inside a nest: the home vector points at its main entrance (a founding queen on the surface has none)
      cols.homeX[i] = (nests.portalX[nest] as number) - (cols.posX[i] as number);
      cols.homeY[i] = (nests.portalY[nest] as number) - (cols.posY[i] as number);
    }
    if (role === SPAWN_ROLE_LAID_EGG) {
      // founding brood (M2-F): the size column marks it, and it develops faster (brood.ts `NaniticHooks`)
      const marker = ants.spawnArgs[q * 4 + 2] as number;
      initLaidEgg(
        cols,
        i,
        id,
        sp,
        seed,
        ants.spawnArgs[q * 4 + 1] as number,
        marker === 0 ? 256 : sp.founding.broodDurationQ8,
      );
      if (marker !== 0) cols.size[i] = marker;
    } else if (role === Role.QUEEN) {
      cols.size[i] = sizeTenthMm(sp.queen.size005Mm);
      cols.birthTick[i] = 0;
      cols.lifespanTicks[i] = sp.queen.lifespanTicks;
      cols.crop[i] = col.queenCropCapNg;
      cols.reserve[i] = col.queenReserveCapNg;
      if (rt.scenario.nestM2?.mode === NestMode.FOUNDING) {
        // a founding queen carries the reserves she raises her first brood from (ADR-006 section 8),
        // counted as the initial stock of the energy ledger: all sugar in the reserve, no crop
        cols.crop[i] = 0;
        cols.reserve[i] = sp.founding.reserveNg;
        cols.broodFed[i] = sp.founding.proteinNg;
      }
    } else if (role === Role.WORKER) {
      const age =
        count > 1
          ? f.workerAgeMinTicks +
            Math.floor((k * (f.workerAgeMaxTicks - f.workerAgeMinTicks)) / (count - 1))
          : f.workerAgeMinTicks;
      cols.birthTick[i] = -age; // uint32 modular: age = (tick - birthTick) >>> 0
      initAdultWorker(cols, i, sp, col, seed, id, Math.floor((sp.worker.cropCapNg * 153) / 256));
    } else {
      const stage = role - Role.EGG; // 0 egg, 1 larva, 2 pupa
      const ticks =
        stage === 0 ? sp.brood.eggTicks : stage === 1 ? sp.brood.larvaTicks : sp.brood.pupaTicks;
      const progress = Math.floor((k * 65_536) / count);
      cols.broodStage[i] = stage;
      cols.broodProgress[i] = progress;
      cols.lifespanTicks[i] = ticks;
      cols.birthTick[i] = -Math.floor((progress * ticks) / 65_536);
      // protein already received: a larva is fed in proportion to its progress, a pupa fully
      const need = sp.brood.proteinPerWorkerNg;
      cols.broodFed[i] =
        stage === 1 ? Math.floor((progress * need) / 65_536) : stage === 2 ? need : 0;
    }
  };

  const queue = (role: number, k: number, count: number, nest: number, ord: number): void => {
    const kind = role === Role.QUEEN ? Kind.QUEEN : role === Role.WORKER ? Kind.WORKER : Kind.BROOD;
    const w0 = rand(seed, world, 0, ord, 0);
    const heading = rand(seed, world, 0, ord, 1) >>> 16;
    const m2 = rt.scenario.nestM2;
    if (role === Role.QUEEN && m2 !== null && nests.active[nest] === 0) {
      // a founding colony: the queen lands on the surface at the scenario's point (ADR-006 s8)
      const q = ants.spawn(
        Kind.QUEEN,
        m2.landingXPu,
        m2.landingYPu,
        0,
        heading,
        0,
        nests.colony[nest] as number,
        nest,
      );
      if (q >= 0) {
        ants.spawnArgs[q * 4] = role;
        ants.spawnArgs[q * 4 + 1] = k;
        ants.spawnArgs[q * 4 + 2] = count;
      }
      return;
    }
    if (role === Role.QUEEN) {
      if (!nests.zoneCentre(nest, ZoneKind.QUEEN, pt)) nests.pointInChamber(nest, w0, pt);
    } else if (role === Role.WORKER) {
      nests.pointInChamber(nest, w0, pt);
    } else if (!nests.pointInZone(nest, ZoneKind.BROOD, w0, pt)) {
      nests.pointInChamber(nest, w0, pt);
    }
    const speed = role === Role.WORKER ? sp.worker.speedUnits : 0;
    const q = ants.spawn(
      kind,
      pt[0] as number,
      pt[1] as number,
      nests.layer[nest] as number,
      heading,
      speed,
      nests.colony[nest] as number,
    );
    if (q >= 0) {
      ants.spawnArgs[q * 4] = role;
      ants.spawnArgs[q * 4 + 1] = k;
      ants.spawnArgs[q * 4 + 2] = count;
    }
  };

  let ord = 0;
  // one nest row per colony; rows beyond are spare rows of the scenario's `maxNests`
  for (let n = 0; n < c.scenario.colonyCount; n++) {
    for (let k = 0; k < f.queens; k++) queue(Role.QUEEN, k, f.queens, n, ord++);
    for (let k = 0; k < f.workers; k++) queue(Role.WORKER, k, f.workers, n, ord++);
    for (let k = 0; k < f.eggs; k++) queue(Role.EGG, k, f.eggs, n, ord++);
    for (let k = 0; k < f.larvae; k++) queue(Role.LARVA, k, f.larvae, n, ord++);
    for (let k = 0; k < f.pupae; k++) queue(Role.PUPA, k, f.pupae, n, ord++);
  }
}

/** Queue the initial workers, spread over the entrances in turn of their colony. */
function spawnInitialAnts(c: Colony, count: number): void {
  const { sim, tables, scenario, tuning } = c;
  const ants = sim.world.ants;
  const seed = sim.world.seed;
  const key = systemKey(SystemId.WORLDGEN, 0);
  const scatterPu = Math.round(scenario.spawn.scatterRadiusCm * PU_PER_CM);
  const scatter = scenario.spawn.mode === 'scatter' && scatterPu > 0;
  ants.onSpawn = (i, q) => {
    const cols = ants.cols;
    const e = ants.spawnArgs[q * 4] as number;
    if (scatter) {
      cols.task[i] = Task.EXPLORE;
      cols.taskState[i] = ExploreState.SEARCH;
      cols.homeX[i] = (tables.entranceX[e] as number) - (cols.posX[i] as number);
      cols.homeY[i] = (tables.entranceY[e] as number) - (cols.posY[i] as number);
    }
  };
  for (let k = 0; k < count; k++) {
    const e = k % tables.entranceCount;
    let x = tables.entranceX[e] as number;
    let y = tables.entranceY[e] as number;
    if (scatter) {
      const r = isqrt(
        Math.floor((rand(seed, key, 0, k, 0) * (scatterPu * scatterPu)) / 4294967296),
      );
      const a = rand(seed, key, 0, k, 1) >>> 20; // 12-bit angle index
      x += (r * cosQ14At(a) + 8192) >> 14;
      y += (r * sinQ14At(a) + 8192) >> 14;
      x = x < 0 ? 0 : x >= tables.widthPu ? tables.widthPu - 1 : x;
      y = y < 0 ? 0 : y >= tables.heightPu ? tables.heightPu - 1 : y;
    }
    const heading = rand(seed, key, 0, k, 2) >>> 16;
    const q = ants.spawn(
      Kind.WORKER,
      x,
      y,
      0,
      heading,
      tuning.ant.speedUnits,
      tables.entranceColony[e] as number,
    );
    if (q >= 0) ants.spawnArgs[q * 4] = e;
  }
}
