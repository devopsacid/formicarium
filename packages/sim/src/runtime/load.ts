/**
 * `loadRuntime`: the one place where data becomes simulation units (ADR-005 section 5). No
 * system reads a `@formicarium/data` object inside a tick.
 */
import { dataFilesFor, type DataFiles } from '@formicarium/data';
import { DEFAULT_DAYS_PER_SEASON } from '../time.ts';
import { timeBasis, type TimeBasis } from './convert.ts';
import { dataHashFor } from './data-hash.ts';
import { loadFoods, type RuntimeFoods } from './foods.ts';
import { loadMaterials, type RuntimeMaterials } from './materials.ts';
import { convertScenario, type RuntimeScenario } from './scenario.ts';
import {
  biomeScenario,
  biomeTuning,
  loadTerrainRuntime,
  pickSoilVariant,
  type RuntimeTerrain,
} from './terrain.ts';
import { loadSpecies, type RuntimeSpecies } from './species.ts';
import { loadPredatorRuntime, type RuntimePredators } from '../predators/runtime.ts';
import { loadTuning, type RuntimeTuning } from './tuning.ts';

export interface Runtime {
  readonly basis: TimeBasis;
  readonly tuning: RuntimeTuning;
  readonly foods: RuntimeFoods;
  /** Soil materials by id (ADR-006 3.1); read only by scenarios with a soil block. */
  readonly materials: RuntimeMaterials;
  /** The species the scenario uses (empty for toy scenarios), sorted by id. */
  readonly species: readonly RuntimeSpecies[];
  readonly scenario: RuntimeScenario;
  /**
   * The terrain tables, soil variant and biome of a biome scenario (ADR-012), else null. A biome
   * runtime belongs to one seed: the soil variant and the tuning overrides depend on it.
   */
  readonly terrain: RuntimeTerrain | null;
  /** The predators of a run with the flag on (ADR-015), else null. */
  readonly predators: RuntimePredators | null;
  /** `dataHashFor(scenarioId)`: the FLG1 header word of a run of this scenario. */
  readonly dataHash: number;
}

export interface LoadOptions {
  /** Game days per season (ADR-001); the default is the protocol's 7. */
  daysPerSeason?: number;
  /** The run seed; required for a scenario that names a biome (the soil variant is a function of it). */
  seed?: number;
  /** The run's predators flag (ADR-015): converts `predators.json` and hashes it. Needs a biome scenario. */
  predators?: boolean;
}

/**
 * Convert the data a scenario needs. Fails loudly, naming the field, when a conversion result
 * leaves its range (ADR-005 section 5 loader assertions).
 */
export function loadRuntime(
  bundle: DataFiles,
  scenarioId: string,
  options: LoadOptions = {},
): Runtime {
  const predatorsOn = options.predators === true;
  const declared = bundle.scenarios.find((s) => s.id === scenarioId);
  if (declared === undefined) throw new Error(`unknown scenario ${scenarioId}`);
  const basis = timeBasis(options.daysPerSeason ?? DEFAULT_DAYS_PER_SEASON);
  // a biome scenario resolves its soil variant from the seed first: the variant's tuning overrides
  // and soil block feed the conversion below (ADR-012 G6, G9)
  const biome =
    declared.biome === undefined ? undefined : bundle.biomes.find((b) => b.id === declared.biome);
  if (declared.biome !== undefined && biome === undefined)
    throw new Error(`scenario(${scenarioId}).biome: unknown ${declared.biome}`);
  if (predatorsOn && biome === undefined)
    throw new Error(`scenario(${scenarioId}): the predators flag needs a scenario with a biome`);
  if (biome !== undefined && options.seed === undefined)
    throw new Error(`scenario(${scenarioId}) names a biome: loadRuntime needs options.seed`);
  const variant = biome === undefined ? -1 : pickSoilVariant(options.seed as number, biome.soil);
  const scenario = biome === undefined ? declared : biomeScenario(declared, biome, variant);
  const tuningData =
    biome === undefined ? bundle.tuning : biomeTuning(bundle.tuning, biome, variant);
  let tuning = loadTuning(tuningData, basis);
  // the food-trail minimum load is an M2 rule (numbers file 20.2): a scenario without a soil block
  // or a biome keeps today's rule, so its behaviour and hashes stay
  if (scenario.soil === undefined && scenario.biome === undefined) {
    tuning = {
      ...tuning,
      ant: { ...tuning.ant, forageTrailMinLoadQ8: 0, nestFieldSteerCadenceTicks: 1 },
    };
  }
  const foods = loadFoods(bundle.foods);
  const materials = loadMaterials(
    bundle.materials,
    tuning.nest.climate.environmentPeriodTicks,
    biome === undefined ? undefined : bundle.materialsEnv,
  );
  const living = (scenario.colonyModel ?? 'toy') === 'living';
  const species: RuntimeSpecies[] = [];
  if (living) {
    const sp = bundle.species.find((x) => x.id === scenario.species);
    if (sp === undefined)
      throw new Error(`scenario(${scenarioId}).species: unknown ${scenario.species}`);
    species.push(
      loadSpecies(
        sp,
        0,
        basis,
        foods,
        tuning.colony.loadMultiplier,
        tuning.colony.physiologyPeriodTicks,
        tuning.colony.preyFreshPerDryRatio,
        tuning.colony.larvaFeedPortionNg,
      ),
    );
  }
  const rs = convertScenario(scenario, living ? 0 : -1, foods, basis);
  return {
    basis,
    tuning,
    foods,
    materials,
    species,
    scenario: rs,
    terrain:
      biome === undefined
        ? null
        : loadTerrainRuntime(
            bundle,
            tuningData,
            biome,
            options.seed as number,
            variant,
            tuning.colony.physiologyPeriodTicks,
          ),
    predators:
      predatorsOn && biome !== undefined
        ? loadPredatorRuntime(bundle.predators, biome, bundle.surfaces)
        : null,
    dataHash: dataHashFor(scenarioId, bundle, predatorsOn ? { predators: true } : {}),
  };
}

/** `loadRuntime` over the shipped data (the M2 bundle for the M2 nest scenarios). */
export function loadDefaultRuntime(scenarioId: string, options: LoadOptions = {}): Runtime {
  return loadRuntime(dataFilesFor(scenarioId), scenarioId, options);
}
