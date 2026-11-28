/**
 * Helpers of the nest-task tests (allocation, nurse, undertaker, death): runtime variants of
 * `m1-colony` with other founders and piles, and a living colony with the founders committed.
 */
import { hex16 } from './hash.ts';
import { loadDefaultRuntime, type Runtime } from './runtime/index.ts';
import { createScenarioSim, type Colony } from './scenario.ts';
import { Flag, Kind } from './store.ts';

export const CM = 256;
export const DAY = 7200;
export const base: Runtime = loadDefaultRuntime('m1-colony');

export interface Variant {
  workers?: number;
  queens?: number;
  eggs?: number;
  larvae?: number;
  pupae?: number;
  /** Keep the six default piles (true) or none (false, default for task tests). */
  piles?: boolean;
  /** Founder worker ages in real days (default 5..90 of the scenario). */
  ageMinTicks?: number;
  ageMaxTicks?: number;
}

/** `m1-colony` with other founders (a fresh runtime object, nothing shared). */
export function variant(v: Variant = {}): Runtime {
  const f = base.scenario.founders as NonNullable<typeof base.scenario.founders>;
  return {
    ...base,
    scenario: {
      ...base.scenario,
      founders: {
        ...f,
        queens: v.queens ?? f.queens,
        workers: v.workers ?? f.workers,
        eggs: v.eggs ?? f.eggs,
        larvae: v.larvae ?? f.larvae,
        pupae: v.pupae ?? f.pupae,
        workerAgeMinTicks: v.ageMinTicks ?? f.workerAgeMinTicks,
        workerAgeMaxTicks: v.ageMaxTicks ?? f.workerAgeMaxTicks,
      },
      piles: v.piles === false ? [] : base.scenario.piles,
    },
  };
}

/** A living colony with the founders committed (one step run). */
export function colonyOf(rt: Runtime, seed = 1): Colony {
  const c = createScenarioSim({ seed, scenario: 'm1-colony', runtime: rt });
  c.sim.step();
  return c;
}

export const hashOf = (c: Colony): string => {
  const l = c.sim.hash();
  return hex16(l[0] as number, l[1] as number);
};

export function slotsOf(c: Colony, kind: number): number[] {
  const a = c.sim.world.ants;
  const out: number[] = [];
  for (let i = 0; i < a.hwm; i++)
    if (a.cols.kind[i] === kind && ((a.cols.flags[i] as number) & Flag.ALIVE) !== 0) out.push(i);
  return out;
}

export const workersOf = (c: Colony): number[] => slotsOf(c, Kind.WORKER);

export function run(c: Colony, ticks: number): void {
  for (let t = 0; t < ticks; t++) c.sim.step();
}
