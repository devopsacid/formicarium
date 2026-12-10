/**
 * Ant task and state ids (`task` and `taskState` columns, ADR-003 section 2).
 *
 * `Task` and `ExploreState` are the TOY (M0) ids and stay as they were, so toy runs keep their
 * hash. Living colonies use `TaskId` (lane + 1, ADR-008 section e.1) with the per-task state
 * tables below; the two id spaces never meet in one run.
 */
import {
  BroodVisual,
  CorpseVisual,
  KindCode,
  WorkerVisual,
  packVisual,
} from '@formicarium/protocol';
import type { TickContext } from './scheduler.ts';
import { Flag, Kind, type AntColumns } from './store.ts';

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
  /** A nurse carries an egg, larva or pupa; `carriedAmount` is its entity id (ADR-006 10.3). */
  BROOD: 5,
  /** A digger carries a grain of soil (ADR-006 7.1). */
  SOIL: 6,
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
   * Switch of the response-threshold allocation (allocation.ts, S2-C). On by default; the
   * tests of lanes that need resting ants (physiology, brood) turn it off before the first step.
   * `onAllocationEnabled` lets the colony follow it: with nurses off, the brood and the queen draw
   * their protein from the store themselves again.
   */
  get allocationEnabled(): boolean {
    return this.#allocationEnabled;
  }
  set allocationEnabled(on: boolean) {
    this.#allocationEnabled = on;
    this.onAllocationEnabled?.(on);
  }
  onAllocationEnabled: ((on: boolean) => void) | null = null;
  #allocationEnabled = true;

  /**
   * Called when a forager finishes a trip (load unloaded, or back empty-handed). The default
   * sends it to rest (IDLE); `AllocationSystem` replaces it with the quit-or-continue decision of
   * ADR-008 section e.4 (`forageQuitProbPerTrip`, stimulus against threshold).
   */
  afterTrip: (i: number, ctx: TickContext | null) => void = (i, ctx) =>
    this.setTask(i, TaskId.IDLE, IdleState.REST, ctx);

  /**
   * Nutrient of the load that `afterTrip` is told about (0 sugar, 1 prey); set by the forage
   * handler just before it calls `afterTrip` for a delivery.
   */
  tripNutrient = 0;

  /**
   * Food-trail deposit weight per `colony * 2 + nutrient`, Q8 (ADR-008 a.5), owned by the
   * allocation state; null (full trails) when there is no allocation.
   */
  trailWeightQ8: Uint8Array | null = null;

  /**
   * Absolute need of each nutrient per `colony * 2 + nutrient`, Q8 (allocation state): a forager
   * at a pile takes it with probability `max(trailNeedFloor, need) / 255`. Null: always.
   */
  pickupNeedQ8: Uint8Array | null = null;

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
    if (kind === Kind.CORPSE) {
      const st = c.taskState[i] as number;
      return packVisual(
        KindCode.CORPSE,
        (c.flags[i] as number) & Flag.CARRIED
          ? CorpseVisual.CARRIED
          : st === 2
            ? CorpseVisual.AT_MIDDEN
            : st === 1
              ? CorpseVisual.CUE
              : CorpseVisual.FRESH,
      );
    }
    if (kind === Kind.BROOD) {
      const s = c.broodStage[i] as number;
      return packVisual(
        s === 0 ? KindCode.EGG : s === 1 ? KindCode.LARVA : KindCode.PUPA,
        (c.flags[i] as number) & Flag.CARRIED ? BroodVisual.CARRIED : 0,
      );
    }
    const h = this.#handlers[c.task[i] as number];
    return packVisual(KindCode.WORKER, h === undefined ? WorkerVisual.IDLE : h.visual(i));
  }
}
