/**
 * The combat adapter for the M0 toy agents (ADR-011 section 3.1): task switches, speeds, corpses
 * and the walk home. Also runs the decision and interactions systems of the war (COMBAT).
 */
import { DeathCause } from '@formicarium/protocol';
import { atan2Bam } from '../detmath/angle.ts';
import { becomeCorpse } from '../physiology.ts';
import { Flag, Kind } from '../store.ts';
import { Carried, Task } from '../tasks.ts';
import type { System, TickContext } from '../scheduler.ts';
import { SystemId } from '../rng.ts';
import type { World } from '../sim.ts';
import { Alarm } from './alarm.ts';
import { CombatCore, type CombatAdapter } from './combat.ts';
import type { WarEnv } from './env.ts';
import { NestWar, FLED_STATE, WarTask } from './tasks.ts';
import { WarCol } from './state.ts';

export class ToyWar implements CombatAdapter {
  readonly core: CombatCore;
  readonly alarm: Alarm;
  readonly #env: WarEnv;
  #tick = 0;

  constructor(env: WarEnv) {
    this.#env = env;
    this.core = new CombatCore(env, this, WarTask.FIGHT);
    this.alarm = new Alarm(env);
  }

  eligible(i: number, task: number): boolean {
    if (task === Task.RETURN_EMPTY) return this.#env.cols.taskState[i] !== FLED_STATE;
    return (
      task === Task.EXPLORE ||
      task === Task.RETURN_FOOD ||
      task === WarTask.RESPOND ||
      task === WarTask.RAID
    );
  }

  aggressionQ8(i: number, task: number, homeGround: boolean): number {
    const { cols, rt } = this.#env;
    const p = rt.colonyProfile[cols.colony[i] as number] as number;
    let a =
      task === WarTask.RESPOND || task === WarTask.RAID
        ? rt.alarm.respondQ8
        : homeGround
          ? (rt.profile.homeQ8[p] as number)
          : (rt.profile.neutralQ8[p] as number);
    if (cols.carriedType[i] !== Carried.NONE) a = (a * rt.combat.carrierEngageQ8) >> 8;
    return a;
  }

  onEngage(i: number, targetId: number): void {
    const { cols, state } = this.#env;
    if (cols.carriedType[i] !== Carried.NONE) {
      if (cols.carriedType[i] === Carried.FOOD)
        state.add(cols.colony[i] as number, WarCol.FOOD_LOST, cols.carriedAmount[i] as number);
      cols.carriedType[i] = Carried.NONE;
      cols.carriedAmount[i] = 0;
    }
    cols.task[i] = WarTask.FIGHT;
    cols.taskTarget[i] = targetId;
    cols.taskState[i] = 0;
    cols.taskTimer[i] = 0;
  }

  onRelease(i: number, fled: boolean): void {
    const cols = this.#env.cols;
    cols.taskTarget[i] = 0;
    cols.taskTimer[i] = 0;
    if (fled) {
      cols.task[i] = Task.RETURN_EMPTY;
      cols.taskState[i] = FLED_STATE;
    } else {
      cols.task[i] = WarTask.RESPOND;
      cols.taskState[i] = 0;
    }
  }

  onDeath(i: number, _killerColony: number): void {
    const cols = this.#env.cols;
    becomeCorpse(cols, i, DeathCause.COMBAT, this.#tick);
    cols.hp[i] = 0;
    cols.task[i] = WarTask.CORPSE;
  }

  onCorpse(i: number, corpse: number): boolean {
    const { cols, ants, rt } = this.#env;
    const t = cols.task[i];
    if (cols.carriedType[i] !== Carried.NONE) return false;
    if (t !== Task.EXPLORE && t !== Task.RETURN_EMPTY && t !== WarTask.RESPOND) return false;
    ants.kill(corpse);
    cols.task[i] = WarTask.CARRY;
    cols.taskState[i] = 0;
    cols.taskTimer[i] = 0;
    cols.taskTarget[i] = 0;
    cols.carriedType[i] = Carried.CORPSE;
    cols.carriedAmount[i] = rt.corpses.foodUnits;
    return true;
  }

  baseSpeed(i: number): number {
    const { cols, rt } = this.#env;
    return rt.profile.speedUnits[rt.colonyProfile[cols.colony[i] as number] as number] as number;
  }

  /** Settle an ant inside the nest: snap to the entrance and go idle (as the toy `#enterNest`). */
  #enterNest(i: number): void {
    const c = this.#env.cols;
    c.posX[i] = (c.posX[i] as number) + (c.homeX[i] as number);
    c.posY[i] = (c.posY[i] as number) + (c.homeY[i] as number);
    c.homeX[i] = 0;
    c.homeY[i] = 0;
    c.task[i] = Task.IDLE;
    c.taskState[i] = 0;
    c.taskTimer[i] = 0;
    c.taskTarget[i] = 0;
    c.lastTrail[i] = 0;
  }

  /** The decision-phase system: contacts, steering, sorties, speeds. Registered after the toy decision. */
  decisionSystem(): System<World> {
    return {
      id: SystemId.COMBAT,
      run: (ctx, w) => this.#decide(ctx, w),
    };
  }

  /** The interactions-phase system: damage and arrivals. */
  interactionSystem(): System<World> {
    return {
      id: SystemId.COMBAT,
      run: (ctx, w) => this.#interact(ctx, w),
    };
  }

  #decide(ctx: TickContext, w: World): void {
    const { cols, rt } = this.#env;
    const tick = ctx.tick;
    this.#tick = tick;
    const core = this.core;
    core.recount();
    const period = rt.alarm.checkPeriod;
    for (let c = 0; c < rt.colonyCount; c++)
      if ((tick + c) % period === 0) this.alarm.sortie(c, tick);
    const { task, flags, kind, stepDt, homeX, homeY } = cols;
    for (let i = 0, n = w.ants.hwm; i < n; i++) {
      if (
        ((flags[i] as number) & (Flag.ALIVE | Flag.DYING)) !== Flag.ALIVE ||
        kind[i] !== Kind.WORKER
      )
        continue;
      const dt = stepDt[i] as number;
      if (dt === 0) continue;
      const tk = task[i] as number;
      if (tk === Task.IDLE) continue;
      if (tk === WarTask.FIGHT) core.fight(i, dt, tick);
      else if (tk === WarTask.CARRY)
        this.alarm.steerTo(i, dt, tick, homeX[i] as number, homeY[i] as number);
      else {
        if (
          (tk === Task.EXPLORE || (tk === Task.RETURN_EMPTY && cols.taskState[i] !== FLED_STATE)) &&
          dt > 0
        )
          this.alarm.recruit(i, dt, tick);
        if (task[i] === WarTask.RESPOND && tk !== WarTask.RESPOND) {
          // recruited this tick: steer from the next tick
        } else if (tk === WarTask.RESPOND) this.alarm.respond(i, dt, tick);
        else if (tk === WarTask.RAID) this.alarm.raid(i, dt, tick);
        const now = task[i] as number;
        if (now !== Task.IDLE) core.contact(i, now, dt, tick);
      }
    }
    core.speeds();
  }

  #interact(ctx: TickContext, w: World): void {
    const { cols, rt, tables, tuning, state, stats } = this.#env;
    const tick = ctx.tick;
    this.#tick = tick;
    this.core.damage(tick);
    const rad2 = tuning.ant.entranceRadiusPu * tuning.ant.entranceRadiusPu;
    const { task, flags, kind, stepDt, homeX, homeY, posX, posY, colony, taskTarget } = cols;
    for (let i = 0, n = w.ants.hwm; i < n; i++) {
      const tk = task[i] as number;
      if (tk !== WarTask.CARRY && tk !== WarTask.RAID) continue;
      if (
        ((flags[i] as number) & (Flag.ALIVE | Flag.DYING)) !== Flag.ALIVE ||
        kind[i] !== Kind.WORKER
      )
        continue;
      if ((stepDt[i] as number) === 0) continue;
      const c = colony[i] as number;
      if (tk === WarTask.CARRY) {
        const hx = homeX[i] as number;
        const hy = homeY[i] as number;
        if (hx * hx + hy * hy > rad2) continue;
        if (cols.carriedType[i] === Carried.CORPSE) {
          state.add(c, WarCol.CORPSE_FOOD, cols.carriedAmount[i] as number);
          state.add(c, WarCol.CORPSES_RETRIEVED, 1);
        } else state.add(c, WarCol.LOOT_IN, cols.carriedAmount[i] as number);
        cols.carriedType[i] = Carried.NONE;
        cols.carriedAmount[i] = 0;
        this.#enterNest(i);
      } else {
        // a raider at the entrance of a breached nest takes loot from its store
        const e = (taskTarget[i] as number) - 1;
        if (e < 0 || e >= tables.entranceCount) continue;
        const enemy = tables.entranceColony[e] as number;
        if (state.get(enemy, WarCol.NEST_STATE) !== NestWar.BREACHED) continue;
        const dx = (tables.entranceX[e] as number) - (posX[i] as number);
        const dy = (tables.entranceY[e] as number) - (posY[i] as number);
        if (dx * dx + dy * dy > rad2) continue;
        const take = rt.raid.loot;
        if (take <= 0 || state.foodStore(enemy, stats) < take) continue;
        state.add(enemy, WarCol.LOOT_OUT, take);
        cols.carriedType[i] = Carried.FOOD;
        cols.carriedAmount[i] = take;
        cols.task[i] = WarTask.CARRY;
        cols.taskState[i] = 0;
        cols.taskTarget[i] = 0;
        cols.heading[i] = atan2Bam(homeY[i] as number, homeX[i] as number);
      }
    }
  }
}
