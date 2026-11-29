/**
 * The combat core (ADR-011 section 3.2): holder counts, engagement from the spatial hash,
 * flight, and the two-pass simultaneous damage. It sees ants only through `CombatAdapter`, so the
 * M1 colonies can plug in later (ADR-011 section 9).
 *
 * Damage is applied only after every attacker has dealt it: pass A adds into `dmg[victim]`, pass B
 * applies and kills in ascending slot order. The colony with lower slots therefore gets no first
 * strike. No allocation: every buffer is sized at construction.
 */
import { decisionDraw } from '../ants.ts';
import { due } from '../scheduler.ts';
import { systemKey, SystemId } from '../rng.ts';
import { Flag, Kind, idGen, idIndex } from '../store.ts';
import { Task } from '../tasks.ts';
import { ID_SCALE, type WarEnv } from './env.ts';
import { isHomeGround } from './territory.ts';
import { FLED_STATE } from './tasks.ts';
import { WarCol } from './state.ts';

/** How the core reaches an agent model (toy now, living in M4). */
export interface CombatAdapter {
  /** May the ant (running task `task`) engage now? */
  eligible(i: number, task: number): boolean;
  aggressionQ8(i: number, task: number, homeGround: boolean): number;
  onEngage(i: number, targetId: number): void;
  onRelease(i: number, fled: boolean): void;
  onDeath(i: number, killerColony: number): void;
  /** An enemy corpse is in reach of a free ant; true when the adapter took it. */
  onCorpse(i: number, corpse: number): boolean;
  baseSpeed(i: number): number;
}

export class CombatCore {
  /** FIGHT ants holding each victim, rebuilt at the start of the decision phase. */
  readonly holders: Uint8Array;
  readonly dmg: Int32Array;
  readonly lastHit: Uint8Array;
  readonly #env: WarEnv;
  readonly #adapter: CombatAdapter;
  readonly #fightTask: number;
  readonly #key = systemKey(SystemId.COMBAT, 0);
  readonly #u = new Uint32Array(2);

  constructor(env: WarEnv, adapter: CombatAdapter, fightTask: number) {
    this.#env = env;
    this.#adapter = adapter;
    this.#fightTask = fightTask;
    const cap = env.ants.capacity;
    this.holders = new Uint8Array(cap);
    this.dmg = new Int32Array(cap);
    this.lastHit = new Uint8Array(cap);
  }

  /** Pass H: recount holders per victim from the FIGHT ants' targets. */
  recount(): void {
    const { cols, ants } = this.#env;
    const { task, taskTarget, flags } = cols;
    const holders = this.holders;
    holders.fill(0, 0, ants.hwm);
    for (let i = 0, n = ants.hwm; i < n; i++) {
      if (
        task[i] !== this.#fightTask ||
        ((flags[i] as number) & (Flag.ALIVE | Flag.DYING)) !== Flag.ALIVE
      )
        continue;
      const j = idIndex(taskTarget[i] as number);
      if (j < holders.length) holders[j] = (holders[j] as number) + 1;
    }
  }

  /** Is `j` (index of the target id of `i`) a live enemy worker within reach? */
  #validTarget(i: number, id: number): number {
    const { cols, rt } = this.#env;
    const j = idIndex(id);
    if (j >= this.#env.ants.capacity || id === 0) return -1;
    if (((cols.flags[j] as number) & (Flag.ALIVE | Flag.DYING)) !== Flag.ALIVE) return -1;
    if (cols.gen[j] !== idGen(id) || cols.kind[j] !== Kind.WORKER) return -1;
    if (cols.colony[j] === cols.colony[i]) return -1;
    const dx = (cols.posX[j] as number) - (cols.posX[i] as number);
    const dy = (cols.posY[j] as number) - (cols.posY[i] as number);
    return dx * dx + dy * dy <= rt.combat.reachR2 ? j : -1;
  }

  /** Decision of a FIGHT ant: validate the target (else release), roll to flee when injured. */
  fight(i: number, dt: number, tick: number): void {
    const { cols, rt } = this.#env;
    if (this.#validTarget(i, cols.taskTarget[i] as number) < 0) {
      this.#adapter.onRelease(i, false);
      return;
    }
    if (
      cols.injury[i] === 0 ||
      !due(i, tick, dt, rt.combat.fleePeriod) ||
      (this.holders[i] as number) >= rt.combat.heldNoFlee
    )
      return;
    const col = cols.colony[i] as number;
    const prof = rt.colonyProfile[col] as number;
    let p = rt.combat.fleeQ16;
    const home = this.#home(i, col, tick);
    if (home) {
      const n = rt.profile.neutralQ8[prof] as number;
      const h = rt.profile.homeQ8[prof] as number;
      if (h > n) p = Math.floor((p * n) / h);
    }
    decisionDraw(this.#env.seed, this.#key, tick, this.#id(i), this.#u);
    if ((this.#u[1] as number) >>> 16 < p) this.#adapter.onRelease(i, true);
  }

  #id(i: number): number {
    return (this.#env.cols.gen[i] as number) * ID_SCALE + i;
  }

  #home(i: number, col: number, tick: number): boolean {
    const { cols, fields, homeField, rt } = this.#env;
    return isHomeGround(
      fields,
      homeField,
      col,
      cols.posX[i] as number,
      cols.posY[i] as number,
      tick,
      rt.combat.homeGroundMin,
    );
  }

  /**
   * Contact check of an eligible ant (when due): the first enemy worker within the contact radius
   * in `query3x3` order (at most `scanMax` entries), engaged with the profile's aggression; or,
   * with no enemy in reach, an enemy corpse for the adapter to pick up.
   */
  contact(i: number, task: number, dt: number, tick: number): void {
    const env = this.#env;
    const { cols, hash, rt } = env;
    if (!due(i, tick, dt, rt.combat.checkPeriod) || !this.#adapter.eligible(i, task)) return;
    const x = cols.posX[i] as number;
    const y = cols.posY[i] as number;
    const col = cols.colony[i] as number;
    const runs = hash.query3x3(0, x, y);
    const max = rt.combat.scanMax;
    const holdersMax = rt.combat.holdersMax;
    let scanned = 0;
    let enemy = -1;
    let corpse = -1;
    let done = false;
    for (let r = 0; r < runs && !done; r++) {
      for (let k = hash.rangeStart[r] as number, end = hash.rangeEnd[r] as number; k < end; k++) {
        if (scanned >= max) {
          done = true;
          break;
        }
        scanned++;
        const e = hash.entries[k] as number;
        if (e === i || cols.colony[e] === col) continue;
        if (((cols.flags[e] as number) & (Flag.ALIVE | Flag.DYING)) !== Flag.ALIVE) continue;
        const dx = (cols.posX[e] as number) - x;
        const dy = (cols.posY[e] as number) - y;
        const d2 = dx * dx + dy * dy;
        if (cols.kind[e] === Kind.WORKER) {
          if (d2 <= rt.combat.contactR2 && (this.holders[e] as number) < holdersMax) {
            enemy = e;
            done = true;
            break;
          }
        } else if (corpse < 0 && cols.kind[e] === Kind.CORPSE && d2 <= rt.corpses.pickupR2)
          corpse = e;
      }
    }
    if (enemy < 0) {
      if (corpse >= 0) this.#adapter.onCorpse(i, corpse);
      return;
    }
    const home = this.#home(i, col, tick);
    const agg = this.#adapter.aggressionQ8(i, task, home);
    decisionDraw(env.seed, this.#key, tick, this.#id(i), this.#u);
    if ((this.#u[0] as number) >>> 24 >= agg) return;
    this.#engage(i, enemy, tick);
  }

  #engage(i: number, e: number, tick: number): void {
    const { cols, rt, state } = this.#env;
    const ci = cols.colony[i] as number;
    const ce = cols.colony[e] as number;
    this.#adapter.onEngage(i, this.#id(e));
    this.holders[e] = (this.holders[e] as number) + 1;
    // the victim turns on its attacker unless it is fighting already or fleeing
    if (
      cols.task[e] !== this.#fightTask &&
      !(cols.task[e] === Task.RETURN_EMPTY && cols.taskState[e] === FLED_STATE) &&
      (this.holders[i] as number) < rt.combat.holdersMax
    ) {
      this.#adapter.onEngage(e, this.#id(i));
      this.holders[i] = (this.holders[i] as number) + 1;
    }
    const x = cols.posX[i] as number;
    const y = cols.posY[i] as number;
    state.add(ci, WarCol.CONTACTS_WIN, 1);
    state.add(ce, WarCol.CONTACTS_WIN, 1);
    state.recordSite(ci, x, y, tick);
    state.recordSite(ce, x, y, tick);
  }

  /** Speed pass: held and fighting ants stand still, the injured walk slower. */
  speeds(): void {
    const { cols, ants, rt } = this.#env;
    const { task, speed, injury, flags, kind } = cols;
    for (let i = 0, n = ants.hwm; i < n; i++) {
      if (
        ((flags[i] as number) & (Flag.ALIVE | Flag.DYING)) !== Flag.ALIVE ||
        kind[i] !== Kind.WORKER
      )
        continue;
      if (task[i] === this.#fightTask || (this.holders[i] as number) > 0) speed[i] = 0;
      else {
        const base = this.#adapter.baseSpeed(i);
        speed[i] = injury[i] === 0 ? base : (base * rt.combat.injuredSpeedQ8) >> 8;
      }
    }
  }

  /** Interactions: pass A (accumulate), pass B (apply, injure, kill). */
  damage(tick: number): void {
    const env = this.#env;
    const { cols, ants, rt, hash, fields, state } = env;
    const { task, flags, kind, stepDt, colony, taskTarget, posX, posY } = cols;
    const dmg = this.dmg;
    const prof = rt.colonyProfile;
    const atk = rt.profile.atkQ8;
    const armour = rt.profile.armourQ8;
    const cb = rt.combat;
    for (let i = 0, n = ants.hwm; i < n; i++) {
      if (task[i] !== this.#fightTask || kind[i] !== Kind.WORKER) continue;
      if (((flags[i] as number) & (Flag.ALIVE | Flag.DYING)) !== Flag.ALIVE) continue;
      const dt = stepDt[i] as number;
      if (dt === 0) continue;
      const j = this.#validTarget(i, taskTarget[i] as number);
      if (j < 0) continue;
      const x = posX[i] as number;
      const y = posY[i] as number;
      const ci = colony[i] as number;
      // local advantage: nestmates (self included) over enemies within the radius
      let own = 1;
      let foes = 0;
      const runs = hash.query3x3(0, x, y);
      let scanned = 0;
      let done = false;
      for (let r = 0; r < runs && !done; r++) {
        for (let k = hash.rangeStart[r] as number, end = hash.rangeEnd[r] as number; k < end; k++) {
          if (scanned >= cb.scanMax) {
            done = true;
            break;
          }
          scanned++;
          const e = hash.entries[k] as number;
          if (e === i || kind[e] !== Kind.WORKER) continue;
          if (((flags[e] as number) & (Flag.ALIVE | Flag.DYING)) !== Flag.ALIVE) continue;
          const dx = (posX[e] as number) - x;
          const dy = (posY[e] as number) - y;
          if (dx * dx + dy * dy > cb.laR2) continue;
          if (colony[e] === ci) own++;
          else foes++;
        }
      }
      const l = cb.laTable[
        (own > cb.laDim - 1 ? cb.laDim - 1 : own) * cb.laDim +
          (foes > cb.laDim - 1 ? cb.laDim - 1 : foes)
      ] as number;
      const pi = prof[ci] as number;
      const pj = prof[colony[j] as number] as number;
      let d = (((((atk[pi] as number) * (256 - (armour[pj] as number))) >> 8) * l) >> 8) * dt;
      if ((this.holders[i] as number) >= 2) d = (d * cb.heldOutputQ8) >> 8;
      if (d < 1) d = 1;
      dmg[j] = (dmg[j] as number) + d;
      this.lastHit[j] = ci;
      const f = env.alarmField[ci] as number;
      if (f >= 0) fields.queueDeposit(f, x, y, rt.alarm.depositPerTick * dt, tick);
    }
    const hp = cols.hp;
    for (let j = 0, n = ants.hwm; j < n; j++) {
      const d = dmg[j] as number;
      if (d === 0) continue;
      dmg[j] = 0;
      if (((flags[j] as number) & (Flag.ALIVE | Flag.DYING)) !== Flag.ALIVE) continue;
      const cj = colony[j] as number;
      const max = rt.profile.hp[rt.colonyProfile[cj] as number] as number;
      const before = hp[j] as number;
      if (before === max) {
        const f = env.alarmField[cj] as number;
        if (f >= 0)
          fields.queueDeposit(f, posX[j] as number, posY[j] as number, rt.alarm.burst, tick);
      }
      const loss = (d + 128) >> 8;
      if (loss >= before) {
        hp[j] = 0;
        const killer = this.lastHit[j] as number;
        state.add(cj, WarCol.DEATHS, 1);
        state.add(cj, WarCol.DEATHS_WIN, 1);
        state.add(killer, WarCol.KILLS, 1);
        state.add(killer, WarCol.KILLS_WIN, 1);
        state.recordSite(cj, posX[j] as number, posY[j] as number, tick);
        this.#adapter.onDeath(j, killer);
        continue;
      }
      hp[j] = before - loss;
      if ((before - loss) << 8 < max * rt.combat.injuredBelowQ8) cols.injury[j] = 1;
    }
  }
}
