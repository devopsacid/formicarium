/**
 * Ant task and state ids (`task` and `taskState` columns, ADR-003 section 2).
 *
 * `Task` and `ExploreState` are the TOY (M0) ids and stay as they were, so toy runs keep their
 * hash. Living colonies use `TaskId` (lane + 1, ADR-008 section e.1) with the per-task state
 * tables below; the two id spaces never meet in one run.
 */
import { KindCode, WorkerVisual, packVisual } from '@formicarium/protocol';
import type { NestTable } from './nest.ts';
import { rand, systemKey, SystemId } from './rng.ts';
import { due, type System, type TickContext } from './scheduler.ts';
import type { World } from './sim.ts';
import { Kind, type AntColumns } from './store.ts';

export const Task = {
  /** Inside the nest at the entrance; waits for a leave decision. Zero after spawn. */
  IDLE: 0,
  /** Out of the nest looking for food (state SEARCH or FOLLOW). */
  EXPLORE: 1,
  /** Carrying food home (RETURN). */
  RETURN_FOOD: 2,
  /** Going home without food (search timed out or the pile was empty). */
  RETURN_EMPTY: 3,
} as const;

/** `taskState` while `task === Task.EXPLORE`. */
export const ExploreState = {
  /** Correlated random walk; lays the home marker. */
  SEARCH: 0,
  /** Out-bound on a food trail. */
  FOLLOW: 1,
} as const;

/** `carriedType` values. */
export const Carried = {
  NONE: 0,
  /** The M0 name of SUGAR_LOAD. */
  FOOD: 1,
  SUGAR_LOAD: 1,
  PREY_LOAD: 2,
  PREY_PORTION: 3,
  CORPSE: 4,
} as const;

/** `taskTarget` for a pile or entrance table row: `TARGET_TABLE + index`. */
export const TARGET_TABLE = 0x80000000;

/** Living task ids: lane + 1, fixed forever (ADR-008 section e.1). 0 is IDLE. */
export const TaskId = {
  IDLE: 0,
  FORAGE: 1,
  NURSE: 2,
  UNDERTAKE: 3,
  GUARD: 4,
  DIG: 5,
  STORE: 6,
  SCOUT: 7,
} as const;

/** `taskState` while `task === TaskId.IDLE`. */
export const IdleState = { REST: 0, MILL: 1, FEED: 2 } as const;

/** `taskState` while `task === TaskId.FORAGE` (ADR-008 section e.1). */
export const ForageState = {
  /** In the nest, walking to the portal. */
  LEAVE: 0,
  /** On the surface, correlated random walk. */
  SEARCH: 1,
  /** On the surface, out-bound on a food trail. */
  FOLLOW: 2,
  /** Drinking at a sugar source (S1-B, section a.5); not entered by S2-B. */
  FEED_AT_SOURCE: 3,
  /** On the surface, carrying a load home. */
  RETURN_LOAD: 4,
  /** On the surface, going home without a load. */
  RETURN_EMPTY: 5,
  /** In the nest, walking the load to the store zone. */
  UNLOAD: 6,
} as const;

/**
 * One task's behaviour. The shared kernel (`AntSystem`) calls these per ant and phase; lanes add
 * their task with `TaskRegistry.register`. All methods must be allocation free.
 */
export interface TaskHandler {
  readonly task: number;
  /** After `setTask` switched an ant to this task (columns already written). */
  enter?(i: number, state: number, ctx: TickContext | null): void;
  /** Before `setTask` switches an ant away from this task (columns still the old ones). */
  leave?(i: number, ctx: TickContext | null): void;
  /** Decision phase: steer and change state. `dt` is the ant's step (1..5), `id` its entity id. */
  decide(i: number, dt: number, id: number, ctx: TickContext): void;
  /** Interactions phase: crossings, pickups, deliveries. */
  interact?(i: number, ctx: TickContext): void;
  /** Detail nibble of a worker doing this task (`WorkerVisual`). */
  visual(i: number): number;
}

/**
 * The task registry of a living colony: task id to handler, the one place where an ant's task
 * changes (`setTask`, which runs the leave and enter hooks) and the visual code.
 */
export class TaskRegistry {
  /**
   * TEMPORARY (S2-B): while true, a built-in rule sends resting workers out foraging at the
   * M0 `idleLeaveProb` (see `temporaryForageRule`). Off by default so that lanes that test
   * resting ants (physiology, brood) are not disturbed; a host or test that wants foraging
   * traffic before the response-threshold allocation of lane S2-C exists sets it true before the
   * first step. S2-C replaces the rule and removes this switch.
   */
  temporaryRuleEnabled = false;

  /**
   * Switch of the response-threshold allocation (allocation.ts, S2-C). On by default; the
   * tests of lanes that need resting ants (physiology, brood) turn it off before the first step.
   */
  allocationEnabled = true;

  /**
   * Called when a forager finishes a trip (load unloaded, or back empty-handed). The default
   * sends it to rest (IDLE). Lane S2-C replaces it with the quit-or-continue decision of
   * ADR-008 section e.4 (`forageQuitProbPerTrip`, stimulus against threshold).
   */
  afterTrip: (i: number, ctx: TickContext | null) => void = (i, ctx) =>
    this.setTask(i, TaskId.IDLE, IdleState.REST, ctx);

  readonly #cols: AntColumns;
  readonly #handlers: (TaskHandler | undefined)[] = [];

  constructor(cols: AntColumns) {
    this.#cols = cols;
  }

  register(h: TaskHandler): void {
    if (this.#handlers[h.task] !== undefined) throw new Error(`task ${h.task} already registered`);
    this.#handlers[h.task] = h;
  }

  handler(task: number): TaskHandler | undefined {
    return this.#handlers[task];
  }

  /**
   * Put ant `i` on `task` in `state`: leave hook of the old task, columns (`taskTimer` and
   * `taskTarget` reset), enter hook of the new one. `ctx` is null outside a tick (tests, loaders).
   */
  setTask(i: number, task: number, state: number, ctx: TickContext | null = null): void {
    const c = this.#cols;
    const old = this.#handlers[c.task[i] as number];
    if (old !== undefined && c.task[i] !== task) old.leave?.(i, ctx);
    c.task[i] = task;
    c.taskState[i] = state;
    c.taskTimer[i] = 0;
    c.taskTarget[i] = 0;
    this.#handlers[task]?.enter?.(i, state, ctx);
  }

  /** Protocol visual byte (`kind << 4 | detail`, ADR-008 section i.3) of entity `i`. */
  visualCode(i: number): number {
    const c = this.#cols;
    const kind = c.kind[i] as number;
    if (kind === Kind.QUEEN) return packVisual(KindCode.QUEEN, 0);
    if (kind === Kind.MALE) return packVisual(KindCode.MALE, 0);
    if (kind === Kind.GYNE) return packVisual(KindCode.GYNE, 0);
    if (kind === Kind.CORPSE) return packVisual(KindCode.CORPSE, 0);
    if (kind === Kind.BROOD) {
      const s = c.broodStage[i] as number;
      return packVisual(s === 0 ? KindCode.EGG : s === 1 ? KindCode.LARVA : KindCode.PUPA, 0);
    }
    const h = this.#handlers[c.task[i] as number];
    return packVisual(KindCode.WORKER, h === undefined ? WorkerVisual.IDLE : h.visual(i));
  }
}

/**
 * TEMPORARY allocation rule (S2-B, replaced by the response-threshold allocation of S2-C): every
 * tenth tick a resting worker on a nest layer leaves to forage with probability `leaveQ16` / 65536
 * (the M0 `idleLeaveProb`). No stimulus, no thresholds, no age bias. Registered as the TASKS system;
 * switched off with `TaskRegistry.temporaryRuleEnabled`.
 */
export function temporaryForageRule(
  reg: TaskRegistry,
  nests: NestTable,
  leaveQ16: number,
): System<World> {
  const key = systemKey(SystemId.TASKS, 0);
  return {
    id: SystemId.TASKS,
    run(ctx, w) {
      if (!reg.temporaryRuleEnabled) return;
      const c = w.ants.cols;
      for (let i = 0, n = w.ants.hwm; i < n; i++) {
        const dt = c.stepDt[i] as number;
        if (dt === 0 || c.task[i] !== TaskId.IDLE || c.kind[i] !== Kind.WORKER) continue;
        if (nests.nestOfLayer(c.layer[i] as number) < 0 || !due(i, ctx.tick, dt, 10)) continue;
        const id = (c.gen[i] as number) * 262_144 + i;
        if (rand(ctx.seed, key, ctx.tick, id, 0) >>> 16 < leaveQ16)
          reg.setTask(i, TaskId.FORAGE, ForageState.LEAVE, ctx);
      }
    },
  };
}
