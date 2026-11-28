import { describe, expect, it } from 'vitest';
import {
  CorpseVisual,
  KindCode,
  LarvaVisual,
  WorkerVisual,
  decodeVisual,
  isCarryingVisual,
} from '@formicarium/protocol';
import { hex16 } from './hash.ts';
import { loadDefaultRuntime, type Runtime } from './runtime/index.ts';
import { createScenarioSim, type Colony } from './scenario.ts';
import { Kind } from './store.ts';
import {
  Carried,
  ForageState,
  IdleState,
  TaskId,
  TaskRegistry,
  type TaskHandler,
} from './tasks.ts';
import { NestStores } from './stores.ts';

const base = loadDefaultRuntime('m1-colony');
const CM = 256;

/** One worker, no queen or brood, one sugar pile `pileCm` east of the entrance. */
function tiny(over: { workers?: number; pileCm?: number; pileRadiusCm?: number } = {}): Runtime {
  const p = base.scenario.piles[0]!;
  const ex = 300 * CM;
  const ey = 300 * CM;
  return {
    ...base,
    scenario: {
      ...base.scenario,
      founders: {
        ...base.scenario.founders!,
        queens: 0,
        workers: over.workers ?? 1,
        eggs: 0,
        larvae: 0,
        pupae: 0,
      },
      piles: [
        {
          ...p,
          xPu: ex + (over.pileCm ?? 20) * CM,
          yPu: ey,
          radiusPu: (over.pileRadiusCm ?? 15) * CM,
          renewNgPerTickQ8: 0,
        },
      ],
    },
  };
}

function colonyOf(rt: Runtime, seed = 1): Colony {
  const c = createScenarioSim({ seed, scenario: 'm1-colony', runtime: rt });
  c.sim.step(); // commit the founders
  return c;
}
const hashOf = (c: Colony): string => {
  const l = c.sim.hash();
  return hex16(l[0] as number, l[1] as number);
};

describe('task registry', () => {
  it('runs the leave hook of the old task, then the enter hook of the new one', () => {
    const c = colonyOf(tiny());
    const log: string[] = [];
    const reg = new TaskRegistry(c.sim.world.ants.cols);
    const mk = (id: number): TaskHandler => ({
      task: id,
      enter: (_i, state) => void log.push(`enter${id}:${state}`),
      leave: () => void log.push(`leave${id}`),
      decide: () => {},
      visual: () => WorkerVisual.IDLE,
    });
    reg.register(mk(TaskId.FORAGE));
    reg.register(mk(TaskId.NURSE));
    expect(() => reg.register(mk(TaskId.NURSE))).toThrow(/already/);
    reg.setTask(0, TaskId.FORAGE, ForageState.LEAVE);
    reg.setTask(0, TaskId.NURSE, 2);
    expect(log).toEqual(['enter1:0', 'leave1', 'enter2:2']);
    const cols = c.sim.world.ants.cols;
    expect([cols.task[0], cols.taskState[0], cols.taskTimer[0]]).toEqual([TaskId.NURSE, 2, 0]);
  });

  it('a living colony has FORAGE registered and a temporary rule that is off by default', () => {
    const c = colonyOf(tiny());
    expect(c.tasks).not.toBeNull();
    expect(c.tasks!.handler(TaskId.FORAGE)).toBeDefined();
    expect(c.tasks!.temporaryRuleEnabled).toBe(false);
  });

  it('a toy colony has no task registry', () => {
    const c = createScenarioSim({ seed: 1, scenario: 'trail-toy' });
    expect(c.tasks).toBeNull();
  });
});

describe('visual codes', () => {
  const c = colonyOf(tiny({ workers: 3 }));
  const cols = c.sim.world.ants.cols;
  const reg = c.tasks!;
  const dec = (i: number) => decodeVisual(reg.visualCode(i));

  it('a resting worker is an idle worker', () => {
    expect(dec(0)).toEqual({ kind: KindCode.WORKER, detail: WorkerVisual.IDLE });
    expect(cols.taskState[0]).toBe(IdleState.REST);
  });

  it('forager states map to outbound, carrying sugar or prey, and returning empty', () => {
    const cases: [number, number, number, number][] = [
      [ForageState.LEAVE, Carried.NONE, 2, WorkerVisual.FORAGE_OUTBOUND],
      [ForageState.SEARCH, Carried.NONE, 0, WorkerVisual.FORAGE_OUTBOUND],
      [ForageState.FOLLOW, Carried.NONE, 0, WorkerVisual.FORAGE_OUTBOUND],
      [ForageState.RETURN_LOAD, Carried.SUGAR_LOAD, 0, WorkerVisual.CARRYING_SUGAR],
      [ForageState.RETURN_LOAD, Carried.PREY_LOAD, 0, WorkerVisual.CARRYING_PREY],
      [ForageState.UNLOAD, Carried.SUGAR_LOAD, 2, WorkerVisual.CARRYING_SUGAR],
      [ForageState.RETURN_EMPTY, Carried.NONE, 0, WorkerVisual.RETURNING_EMPTY],
    ];
    for (const [state, carried, layer, want] of cases) {
      reg.setTask(1, TaskId.FORAGE, state);
      cols.carriedType[1] = carried;
      cols.layer[1] = layer;
      const d = dec(1);
      expect(d, `state ${state}`).toEqual({ kind: KindCode.WORKER, detail: want });
      expect(isCarryingVisual(reg.visualCode(1))).toBe(
        want === WorkerVisual.CARRYING_SUGAR || want === WorkerVisual.CARRYING_PREY,
      );
    }
  });

  it('a task with no handler falls back to idle; other kinds use their own codes', () => {
    cols.task[2] = 5;
    expect(dec(2).detail).toBe(WorkerVisual.IDLE);
    cols.kind[2] = Kind.QUEEN;
    expect(dec(2).kind).toBe(KindCode.QUEEN);
    cols.kind[2] = Kind.BROOD;
    cols.broodStage[2] = 0;
    expect(dec(2).kind).toBe(KindCode.EGG);
    cols.broodStage[2] = 1;
    expect(dec(2).kind).toBe(KindCode.LARVA);
    cols.broodStage[2] = 2;
    expect(dec(2).kind).toBe(KindCode.PUPA);
    cols.kind[2] = Kind.CORPSE;
    expect(dec(2)).toEqual({ kind: KindCode.CORPSE, detail: CorpseVisual.FRESH });
    void LarvaVisual;
  });
});

describe('store interface', () => {
  it('adds a load to the sugar or prey store by the nutrient of the food', () => {
    const c = colonyOf(tiny());
    const store = new NestStores(c.nests, base.foods);
    store.deposit(0, 2, 100_000); // sugar
    store.deposit(0, 3, 40_000); // prey
    expect(c.nests.storeSugar[0]).toBe(100_000);
    expect(c.nests.storePrey[0]).toBe(40_000);
  });
});

describe('determinism of the forage task', () => {
  const run = (seed: number, speed?: 1 | 3 | 10): string => {
    const c = createScenarioSim({ seed, scenario: 'm1-colony', runtime: tiny({ workers: 6 }) });
    c.tasks!.temporaryRuleEnabled = true;
    if (speed !== undefined) c.sim.applyIntent({ kind: 'speed', level: speed, tick: 0, seq: 1 });
    c.sim.run(1500);
    return hashOf(c);
  };
  it('same seed twice, 1x versus 3x, and a 10x replay agree', () => {
    expect(run(7)).toBe(run(7));
    expect(run(7, 3)).toBe(run(7, 1));
    expect(run(7, 10)).toBe(run(7, 10));
    expect(run(7)).not.toBe(run(8));
  });
});
