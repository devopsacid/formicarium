/**
 * Scenario loading: builds the world tables from data, registers the sim systems and hash
 * sections, and queues the initial ants. The result bundles everything a host or the adapter
 * reads (world tables, statistics).
 */
import { TUNING, DATA_BUNDLE_BYTES, getScenario } from '@formicarium/data';
import type { ScenarioDef, Tuning } from '@formicarium/data';
import { cosQ14At, sinQ14At } from './detmath/angle.ts';
import { isqrt } from './detmath/fixed.ts';
import { murmur3Bytes } from './murmur.ts';
import { rand, systemKey, SystemId } from './rng.ts';
import { AntSystem } from './ants.ts';
import { FieldSet, installFields } from './fields.ts';
import { createSim, type Sim } from './sim.ts';
import { Kind } from './store.ts';
import { ExploreState, Task } from './tasks.ts';
import { loadTuning, type RuntimeTuning } from './tuning.ts';
import type { LayeredSpatialHash } from './spatial-hash.ts';
import { ColonyStats, WorldTables, colonySection, worldSection } from './world.ts';

const PU_PER_CM = 256;

/** murmur3_32 (seed 0) of the data bundle: the `dataHash` of FLG1 headers (ADR-004). */
export const DATA_HASH: number = murmur3Bytes(DATA_BUNDLE_BYTES, 0);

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
}

/** A sim with a scenario loaded. */
export interface Colony {
  readonly sim: Sim;
  readonly scenario: ScenarioDef;
  readonly tuning: RuntimeTuning;
  readonly tables: WorldTables;
  readonly stats: ColonyStats;
  /** Pheromone fields: deposit, sample, host chunk-read API. */
  readonly fields: FieldSet;
  /** Spatial hash of moving ants, rebuilt each tick (query API). */
  readonly hash: LayeredSpatialHash;
}

export function createScenarioSim(options: ScenarioSimOptions): Colony {
  const scenario =
    typeof options.scenario === 'string' ? getScenario(options.scenario) : options.scenario;
  const capacity = options.capacity ?? scenario.capacityAnts;
  const antCount = options.antCount ?? scenario.antCount;
  const sim = createSim({
    seed: options.seed,
    capacity,
    dataHash: DATA_HASH,
    spawnQueueCapacity: Math.max(4096, antCount),
  });
  return loadScenario(sim, scenario, options);
}

/**
 * Load `scenario` into a fresh sim (before its first step): world tables, hash sections and the
 * initial ants. Spawns are committed at the end of the first tick.
 */
export function loadScenario(
  sim: Sim,
  scenario: ScenarioDef,
  options: Pick<ScenarioSimOptions, 'antCount' | 'tuning' | 'maxFieldChunks'> = {},
): Colony {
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
  const fields = new FieldSet({
    widthPu: tables.widthPu,
    heightPu: tables.heightPu,
    colonyCount: scenario.colonyCount,
    tuning,
    ...(options.maxFieldChunks === undefined ? {} : { maxChunks: options.maxFieldChunks }),
    pendingCapacity: 5 * sim.world.ants.capacity + 1024,
  });
  installFields(sim, fields);
  const ants = new AntSystem(sim, tuning, tables, stats, fields);
  const colony: Colony = { sim, scenario, tuning, tables, stats, fields, hash: ants.hash };
  spawnInitialAnts(colony, options.antCount ?? scenario.antCount);
  return colony;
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
