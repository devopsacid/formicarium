/** Helpers shared by the brood and queen tests: runtime variants and a fed living colony. */
import { loadDefaultRuntime, Nutrient, EventKind, type Runtime } from './runtime/index.ts';
import type { RuntimeEvent } from './runtime/scenario.ts';
import { createScenarioSim, type Colony } from './scenario.ts';
import { Kind } from './store.ts';

export const DAY = 7200;

export interface Variant {
  workers?: number;
  eggs?: number;
  larvae?: number;
  pupae?: number;
  events?: RuntimeEvent[];
}

/** `m1-colony` with other founders and events (a fresh runtime, nothing shared). */
export function variant(v: Variant = {}): Runtime {
  const rt = loadDefaultRuntime('m1-colony');
  const f = rt.scenario.founders as NonNullable<typeof rt.scenario.founders>;
  return {
    ...rt,
    scenario: {
      ...rt.scenario,
      founders: {
        ...f,
        workers: v.workers ?? f.workers,
        eggs: v.eggs ?? f.eggs,
        larvae: v.larvae ?? f.larvae,
        pupae: v.pupae ?? f.pupae,
      },
      events: v.events ?? [],
    },
  };
}

const base = { whenWorkersAtLeast: 0, colony: 0, pile: null } as const;
export const cutPrey = (atTick: number): RuntimeEvent => ({
  ...base,
  kind: EventKind.CUT_NUTRIENT,
  atTick,
  nutrient: Nutrient.PREY,
});
export const removeQueen = (atTick: number): RuntimeEvent => ({
  ...base,
  kind: EventKind.REMOVE_QUEEN,
  atTick,
  nutrient: Nutrient.SUGAR,
});

export function colonyOf(rt: Runtime, seed = 1): Colony {
  const c = createScenarioSim({ seed, scenario: 'm1-colony', runtime: rt });
  // the brood and queen tests need resting workers and a fed colony without foragers
  if (c.tasks !== null) c.tasks.allocationEnabled = false;
  // no allocation, no IDLE FEED walk: a nest worker drinks from the store wherever it stands
  if (c.living !== null) c.living.physiology.storeAccess = null;
  return c;
}

export const handles = (c: Colony): NonNullable<Colony['living']> => {
  if (c.living === null) throw new Error('not a living colony');
  return c.living;
};

/** Keep both nest stores at least `level` ng (no foraging yet: S2-B). */
export function topUp(c: Colony, sugar: boolean, prey: boolean, level = 1_000_000_000): void {
  const s = handles(c).stores;
  if (sugar) s.depositNutrient(0, Nutrient.SUGAR, level - s.amount(0, Nutrient.SUGAR));
  if (prey) s.depositNutrient(0, Nutrient.PREY, level - s.amount(0, Nutrient.PREY));
}

export function countKind(c: Colony, kind: number): number {
  const a = c.sim.world.ants;
  let n = 0;
  for (let i = 0; i < a.hwm; i++)
    if (a.cols.kind[i] === kind && (a.cols.flags[i] as number) & 1) n++;
  return n;
}
export const workersOf = (c: Colony): number => countKind(c, Kind.WORKER);
export const broodOf = (c: Colony): number => countKind(c, Kind.BROOD);

/**
 * Step `ticks` ticks, topping the stores up every 100 ticks (`prey` is checked per tick so a test
 * can stop it at a cut). `each(tick)` runs after every tick.
 */
export function run(
  c: Colony,
  ticks: number,
  opts: { prey?: (tick: number) => boolean; each?: (tick: number) => void } = {},
): void {
  for (let k = 0; k < ticks; k++) {
    const t = c.sim.nextTick;
    if (t % 100 === 0) topUp(c, true, opts.prey === undefined ? true : opts.prey(t));
    c.sim.step();
    opts.each?.(t);
  }
}
