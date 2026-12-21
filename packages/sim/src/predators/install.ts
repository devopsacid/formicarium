/**
 * Build and install the predators of a run with the flag on (ADR-015 section 1.3): the animal
 * store, the ANIMALS section, the place-intent handler and the systems of each phase, appended
 * after the living colony's own. Also the rows and aggregate words the worker publishes.
 */
import {
  ANIMAL_ROWS,
  ANIMAL_ROW_WORDS,
  AnimalRowFlag,
  Agg,
  AnimalCol,
  BirdState,
  PredEnabledBit,
} from '@formicarium/protocol';
import type { Colony } from '../scenario.ts';
import type { ScenarioDef } from '@formicarium/data';
import type { RuntimeTuning } from '../runtime/tuning.ts';
import type { FieldSet } from '../fields.ts';
import type { LayeredSpatialHash } from '../spatial-hash.ts';
import type { NestTable } from '../nest.ts';
import type { TerrainSim } from '../terrain/sim.ts';
import type { DeathSystem } from '../death.ts';
import type { ColonyBook } from '../colony.ts';
import type { WorldTables } from '../world.ts';
import { HashTag, type Sim } from '../sim.ts';
import { SystemId } from '../rng.ts';
import type { RuntimePredators } from './runtime.ts';
import { PanicState } from './panic.ts';
import { PredatorSystem } from './system.ts';
import { AnimalFlag, createAnimalStore, type AnimalStore } from './store.ts';
import { BirdWord, Counter, PredatorWorld, animalsSection } from './world.ts';
import { Census } from '../colony.ts';

/** What a run with the predators flag holds (null on `Colony` without the flag). */
export interface PredatorHandles {
  readonly rt: RuntimePredators;
  readonly animals: AnimalStore;
  readonly world: PredatorWorld;
  readonly panic: PanicState;
  readonly system: PredatorSystem;
}

/** What `loadLiving` has built when the predators are created (before the ant systems). */
export interface PredatorParts {
  readonly sim: Sim;
  readonly scenario: ScenarioDef;
  readonly tuning: RuntimeTuning;
  readonly tables: WorldTables;
  readonly fields: FieldSet;
  readonly hash: LayeredSpatialHash;
  readonly nests: NestTable;
  readonly terrain: TerrainSim;
  readonly death: DeathSystem;
  readonly book: ColonyBook;
}

/** The state, the ANIMALS section and the system, before the ant systems exist (they need `panic`). */
export function createPredators(parts: PredatorParts, rt: RuntimePredators): PredatorHandles {
  const { sim } = parts;
  const animals = createAnimalStore();
  const world = new PredatorWorld();
  const panic = new PanicState(parts.scenario.colonyCount, rt.detectUnits);
  const system = new PredatorSystem({
    rt,
    sim,
    ants: sim.world.ants,
    animals,
    world,
    hash: parts.hash,
    tables: parts.tables,
    fields: parts.fields,
    terrain: parts.terrain,
    death: parts.death,
    book: parts.book,
    nests: parts.nests,
    panic,
    ant: parts.tuning.ant,
    colonyCount: parts.scenario.colonyCount,
  });
  animals.onSpawn = system.onSpawn;
  sim.registerHashSection(animalsSection(animals, world, HashTag.ANIMALS));
  return { rt, animals, world, panic, system };
}

/** Register the systems after the living ones, the intent handler and the founders' hooks. */
export function installPredators(c: Colony): void {
  const p = c.predators;
  if (p === null) return;
  const { sim } = c;
  const s = p.system;
  sim.setIntentHandler('placePredator', s.applyPlace);
  sim.register('env', { id: SystemId.BIRD, run: s.env });
  sim.register('sensing', { id: SystemId.PREDATOR_SPAWN, run: s.sensing });
  sim.register('decision', { id: SystemId.PREDATOR, run: s.decision });
  sim.register('movement', { id: SystemId.PREDATOR, run: s.movement });
  sim.register('interactions', { id: SystemId.PREDATOR, run: s.interactions });
  sim.register('physiology', { id: SystemId.PREDATOR, run: s.physiology });
  sim.register('population', { id: SystemId.PREDATOR, run: s.population });
  sim.register('commit', { id: SystemId.PREDATOR, run: s.commit });
  if (c.allocation !== null) c.allocation.nestHold = p.panic.nestHold;
  if (c.living !== null) c.living.physiology.hazardScaleQ16 = p.rt.hazardScaleQ16;
  s.spawnInitial();
}

/**
 * The animal rows of a snapshot (ADR-015 section 6.2): `rows` is the slot's `animals` view
 * (`ANIMAL_ROWS` x `ANIMAL_ROW_WORDS` Int32). Zero for a run without predators and beyond the
 * high-water mark.
 */
export function writeAnimalRows(c: Colony, rows: Int32Array): void {
  rows.fill(0, 0, ANIMAL_ROWS * ANIMAL_ROW_WORDS);
  const p = c.predators;
  if (p === null) return;
  const a = p.animals.cols;
  const n = Math.min(ANIMAL_ROWS, p.animals.hwm);
  for (let i = 0; i < n; i++) {
    const f = a.flags[i] as number;
    if ((f & AnimalFlag.ALIVE) === 0) continue;
    const at = i * ANIMAL_ROW_WORDS;
    rows[at + AnimalCol.POS_X] = a.posX[i] as number;
    rows[at + AnimalCol.POS_Y] = a.posY[i] as number;
    rows[at + AnimalCol.HEADING_GEN] =
      (((a.gen[i] as number) & 0xffff) << 16) | (a.heading[i] as number);
    const rf = AnimalRowFlag.ALIVE | ((f & AnimalFlag.PLACED) !== 0 ? AnimalRowFlag.PLACED : 0);
    rows[at + AnimalCol.KIND_STATE] =
      (a.kind[i] as number) |
      ((a.state[i] as number) << 8) |
      ((a.layer[i] as number) << 16) |
      (rf << 24);
    rows[at + AnimalCol.KILLS] = a.kills[i] as number;
    rows[at + AnimalCol.TIMER] = a.timer[i] as number;
  }
}

/** Words 656..673 of the aggregates (`writeAggregates` calls this); a run without the flag writes none. */
export function writePredatorAggregates(c: Colony, out: Int32Array, offset: number): void {
  const p = c.predators;
  if (p === null) return;
  const w = p.world;
  const a = p.animals.cols;
  let hunters = 0;
  let placed = 0;
  for (let i = 0, h = p.animals.hwm; i < h; i++) {
    const f = a.flags[i] as number;
    if ((f & AnimalFlag.ALIVE) === 0 || (f & AnimalFlag.DYING) !== 0) continue;
    hunters++;
    if ((f & AnimalFlag.PLACED) !== 0) placed++;
  }
  const small =
    c.living !== null &&
    c.living.book.get(0, Census.WORKERS) < p.rt.minWorkers &&
    c.sim.nextTick >= 100;
  const o = offset;
  out[o + Agg.PRED_ENABLED] = PredEnabledBit.ENABLED | (small ? PredEnabledBit.COLONY_SMALL : 0);
  out[o + Agg.PRED_HWM] = Math.min(ANIMAL_ROWS, p.animals.hwm);
  out[o + Agg.PRED_HUNTERS_ALIVE] = hunters;
  out[o + Agg.PRED_PLACED_ALIVE] = placed;
  out[o + Agg.PRED_KILLS_HUNTER_CUM] = w.counters[Counter.KILLS_HUNTER] as number;
  out[o + Agg.PRED_KILLS_BIRD_CUM] = w.counters[Counter.KILLS_BIRD] as number;
  const b = w.bird;
  const active = b[BirdWord.STATE] !== BirdState.NONE;
  out[o + Agg.BIRD_STATE] = b[BirdWord.STATE] as number;
  out[o + Agg.BIRD_KIND] = active ? (b[BirdWord.KIND] as number) : 0;
  out[o + Agg.BIRD_X] = active ? (b[BirdWord.X] as number) : 0;
  out[o + Agg.BIRD_Y] = active ? (b[BirdWord.Y] as number) : 0;
  out[o + Agg.BIRD_RADIUS_PU] = active ? (b[BirdWord.RADIUS_PU] as number) : 0;
  out[o + Agg.BIRD_PHASE_TICKS] = active ? (b[BirdWord.PHASE_TICKS] as number) : 0;
  out[o + Agg.BIRD_EVENTS_CUM] = b[BirdWord.EVENTS_CUM] as number;
  out[o + Agg.PRED_PLACE_REFUSED_CUM] = w.counters[Counter.PLACE_REFUSED] as number;
  out[o + Agg.PRED_LAST_KILL_TICK] = w.counters[Counter.LAST_KILL_TICK] as number;
  out[o + Agg.PRED_LAST_KILL_X] = w.counters[Counter.LAST_KILL_X] as number;
  out[o + Agg.PRED_LAST_KILL_Y] = w.counters[Counter.LAST_KILL_Y] as number;
  out[o + Agg.PRED_PLACE_REFUSED_WHY] = w.counters[Counter.REFUSED_WHY] as number;
}
