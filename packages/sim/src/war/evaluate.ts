/**
 * The WAR systems (ADR-011 section 3.2): corpse decay (physiology phase) and, every 10 ticks in
 * the colony phase, census, raid pressure and breach (section 3.5), the battle end (3.6) and the
 * optional reinforcement.
 */
import { due } from '../scheduler.ts';
import { rand, systemKey, SystemId } from '../rng.ts';
import { Flag, Kind } from '../store.ts';
import { Task } from '../tasks.ts';
import { Carried } from '../tasks.ts';
import type { WarEnv } from './env.ts';
import type { Alarm } from './alarm.ts';
import { NO_COLONY, NestWar, WarEnd, WarPhase, WarTask } from './tasks.ts';
import { WarCol, WarHeader } from './state.ts';

/** Ticks between census, raid and outcome evaluations. */
export const EVAL_PERIOD = 10;

export class WarEvaluator {
  readonly #env: WarEnv;
  readonly #alarm: Alarm;
  readonly #attackers: Int32Array;
  readonly #defenders: Int32Array;
  readonly #spawnKey = systemKey(SystemId.WAR_SPAWN, 0);

  constructor(env: WarEnv, alarm: Alarm) {
    this.#env = env;
    this.#alarm = alarm;
    this.#attackers = new Int32Array(env.rt.colonyCount);
    this.#defenders = new Int32Array(env.rt.colonyCount);
  }

  /** Physiology phase: free corpses older than `corpseDecayS`, staggered. */
  decay(tick: number): void {
    const { cols, ants, rt } = this.#env;
    const { kind, task, deathTick, flags } = cols;
    for (let i = 0, n = ants.hwm; i < n; i++) {
      if (kind[i] !== Kind.CORPSE || task[i] !== WarTask.CORPSE) continue;
      if (((flags[i] as number) & (Flag.ALIVE | Flag.DYING)) !== Flag.ALIVE) continue;
      if (!due(i, tick, 1, EVAL_PERIOD)) continue;
      if (tick - (deathTick[i] as number) >= rt.corpses.decayTicks) ants.kill(i);
    }
  }

  /** Colony phase, every `EVAL_PERIOD` ticks. */
  colonyPhase(tick: number): void {
    // tick 0 runs before the first spawns are committed
    if (tick % EVAL_PERIOD !== 0 || tick === 0) return;
    this.#census();
    this.#raid(tick);
    this.#outcome(tick);
    this.#reinforce(tick);
  }

  #census(): void {
    const { cols, ants, state, rt } = this.#env;
    const { kind, flags, task, colony, injury } = cols;
    const w = state.words;
    for (let c = 0; c < rt.colonyCount; c++) {
      const b = state.base(c);
      w[b + WarCol.ALIVE] = 0;
      w[b + WarCol.INSIDE] = 0;
      w[b + WarCol.FIGHTING] = 0;
      w[b + WarCol.INJURED] = 0;
    }
    for (let i = 0, n = ants.hwm; i < n; i++) {
      if (kind[i] !== Kind.WORKER) continue;
      if (((flags[i] as number) & (Flag.ALIVE | Flag.DYING)) !== Flag.ALIVE) continue;
      const b = state.base(colony[i] as number);
      w[b + WarCol.ALIVE] = (w[b + WarCol.ALIVE] as number) + 1;
      const t = task[i];
      if (t === Task.IDLE) w[b + WarCol.INSIDE] = (w[b + WarCol.INSIDE] as number) + 1;
      else if (t === WarTask.FIGHT) w[b + WarCol.FIGHTING] = (w[b + WarCol.FIGHTING] as number) + 1;
      if (injury[i] !== 0) w[b + WarCol.INJURED] = (w[b + WarCol.INJURED] as number) + 1;
    }
  }

  #raid(tick: number): void {
    const env = this.#env;
    const { cols, ants, state, rt, tables } = env;
    const n = rt.colonyCount;
    const att = this.#attackers;
    const def = this.#defenders;
    att.fill(0);
    def.fill(0);
    const { kind, flags, task, colony, posX, posY, layer, carriedType } = cols;
    for (let i = 0, m = ants.hwm; i < m; i++) {
      if (kind[i] !== Kind.WORKER || task[i] === Task.IDLE || layer[i] !== 0) continue;
      if (((flags[i] as number) & (Flag.ALIVE | Flag.DYING)) !== Flag.ALIVE) continue;
      for (let c = 0; c < n; c++) {
        const e = env.colonyEntrance[c] as number;
        if (e < 0) continue;
        const dx = (tables.entranceX[e] as number) - (posX[i] as number);
        const dy = (tables.entranceY[e] as number) - (posY[i] as number);
        if (dx * dx + dy * dy > rt.raid.r2) continue;
        if (colony[i] === c) def[c] = (def[c] as number) + 1;
        else if (carriedType[i] === Carried.NONE) att[c] = (att[c] as number) + 1;
      }
    }
    for (let c = 0; c < n; c++) {
      const ns = state.get(c, WarCol.NEST_STATE);
      if (ns === NestWar.RAIDED_OUT) continue;
      const a = att[c] as number;
      const d = def[c] as number;
      let p = state.get(c, WarCol.RAID_PRESSURE);
      if (a >= rt.raid.minAttackers && a * 256 >= rt.raid.dominanceQ8 * (d > 1 ? d : 1)) {
        p += a - d > 0 ? a - d : 1;
        if (p > rt.raid.breach) p = rt.raid.breach;
      } else if (p > 0) {
        const drop = (p * rt.raid.decayQ8) >> 8;
        p -= drop > 0 ? drop : 1;
      }
      state.set(c, WarCol.RAID_PRESSURE, p);
      let next = ns;
      if (p >= rt.raid.breach) {
        if (ns !== NestWar.BREACHED) state.set(c, WarCol.BREACH_TICK, tick);
        next = NestWar.BREACHED;
      } else if (ns === NestWar.BREACHED) {
        if (p * 2 < rt.raid.breach) next = p > 0 ? NestWar.UNDER_ATTACK : NestWar.OK;
      } else next = p > 0 ? NestWar.UNDER_ATTACK : NestWar.OK;
      if (next === NestWar.BREACHED) {
        // the defenders pour out
        this.#alarm.release(c, ants.capacity, tick, 0, false);
        // held while the raiders still dominate the few defenders left around the nest
        const held = a > 0 && a * 256 >= rt.raid.dominanceQ8 * d;
        if (held && state.get(c, WarCol.INSIDE) === 0) {
          const hold = state.get(c, WarCol.HOLD_TICKS) + EVAL_PERIOD;
          state.set(c, WarCol.HOLD_TICKS, hold);
          if (hold >= rt.raid.holdTicks) next = NestWar.RAIDED_OUT;
        } else state.set(c, WarCol.HOLD_TICKS, 0);
      } else state.set(c, WarCol.HOLD_TICKS, 0);
      state.set(c, WarCol.NEST_STATE, next);
    }
  }

  #outcome(tick: number): void {
    const { state, rt } = this.#env;
    if (state.phase === WarPhase.ENDED) return;
    const n = rt.colonyCount;
    let remaining = 0;
    let survivor = NO_COLONY;
    let lastOut = -1;
    let lastOutTick = -1;
    for (let c = 0; c < n; c++) {
      const out =
        state.get(c, WarCol.ALIVE) === 0 || state.get(c, WarCol.NEST_STATE) === NestWar.RAIDED_OUT;
      if (out) {
        if (state.get(c, WarCol.OUT_TICK) < 0) state.set(c, WarCol.OUT_TICK, tick);
        const t = state.get(c, WarCol.OUT_TICK);
        if (t >= lastOutTick) {
          lastOutTick = t;
          lastOut = c;
        }
      } else {
        remaining++;
        survivor = c;
      }
    }
    const w = state.words;
    if (remaining <= 1) {
      w[WarHeader.STATE] = WarPhase.ENDED;
      w[WarHeader.END_TICK] = tick;
      w[WarHeader.WINNER] = remaining === 1 ? survivor : NO_COLONY;
      w[WarHeader.REASON] =
        state.get(lastOut, WarCol.ALIVE) === 0 ? WarEnd.ELIMINATION : WarEnd.RAIDED_OUT;
    } else if (tick >= rt.outcome.maxTicks) {
      let best = 0;
      let second = 0;
      let bestC = NO_COLONY;
      for (let c = 0; c < n; c++) {
        const a = state.get(c, WarCol.ALIVE);
        if (a > best) {
          second = best;
          best = a;
          bestC = c;
        } else if (a > second) second = a;
      }
      w[WarHeader.STATE] = WarPhase.ENDED;
      w[WarHeader.END_TICK] = tick;
      w[WarHeader.REASON] = WarEnd.TIMEOUT;
      w[WarHeader.WINNER] =
        best * 256 >= rt.outcome.winRatioQ8 * second && best > second ? bestC : NO_COLONY;
    }
  }

  #reinforce(tick: number): void {
    const env = this.#env;
    const { ants, state, rt, stats, tables } = env;
    const eco = rt.economy;
    if (eco.reinforceUnits <= 0) return;
    for (let c = 0; c < rt.colonyCount; c++) {
      if (state.get(c, WarCol.NEST_STATE) === NestWar.RAIDED_OUT) continue;
      if (state.get(c, WarCol.REINFORCED) >= eco.reinforceMax) continue;
      if (state.foodStore(c, stats) < eco.reinforceUnits) continue;
      const e = env.colonyEntrance[c] as number;
      if (e < 0) continue;
      const heading =
        rand(env.seed, this.#spawnKey, tick, c * 65_536 + state.get(c, WarCol.REINFORCED), 0) >>>
        16;
      const speed = rt.profile.speedUnits[rt.colonyProfile[c] as number] as number;
      const q = ants.spawn(
        Kind.WORKER,
        tables.entranceX[e] as number,
        tables.entranceY[e] as number,
        0,
        heading,
        speed,
        c,
      );
      if (q < 0) continue;
      ants.spawnArgs[q * 4] = e;
      state.add(c, WarCol.SPENT, eco.reinforceUnits);
      state.add(c, WarCol.REINFORCED, 1);
    }
  }
}
