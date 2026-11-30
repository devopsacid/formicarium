/**
 * Alarm pheromone behaviour (ADR-011 section 3.2): sensing, RESPOND and RAID steering, and the
 * sorties of idle nest ants. The alarm field is per colony (`PheromoneType.Alarm` = 2); fighting
 * ants deposit into it (combat.ts). Steering uses the antenna comparison and the sigmoid table
 * of the M0 FOLLOW behaviour.
 */
import { ANTENNA_BAM, atan2Bam, dispX, dispY, headingDiff } from '../detmath/angle.ts';
import { SIGMOID_Q16 } from '../generated/tables.ts';
import { decisionDraw } from '../ants.ts';
import { systemKey, SystemId } from '../rng.ts';
import { due } from '../scheduler.ts';
import { Flag, Kind } from '../store.ts';
import { Task } from '../tasks.ts';
import { ID_SCALE, type WarEnv } from './env.ts';
import { NestWar, WarTask } from './tasks.ts';
import { WarCol } from './state.ts';

export class Alarm {
  readonly #env: WarEnv;
  readonly #key = systemKey(SystemId.WAR, 0);
  readonly #u = new Uint32Array(2);
  readonly #lr = new Float64Array(2);
  readonly #ringX = new Int32Array(8);
  readonly #ringY = new Int32Array(8);
  #ringK = 0;

  constructor(env: WarEnv) {
    this.#env = env;
    const reach = env.tuning.ant.recruitSenseRadiusPu * 16;
    for (let k = 0; k < 8; k++) {
      this.#ringX[k] = dispX(reach, k * 8192);
      this.#ringY[k] = dispY(reach, k * 8192);
    }
  }

  #sense(field: number, x: number, y: number, h: number, tick: number): void {
    const reach = this.#env.tuning.ant.antennaReachUnits;
    const hl = (h - ANTENNA_BAM) & 0xffff;
    const hr = (h + ANTENNA_BAM) & 0xffff;
    const f = this.#env.fields;
    this.#lr[0] = f.sample(field, x + dispX(reach, hl), y + dispY(reach, hl), tick);
    this.#lr[1] = f.sample(field, x + dispX(reach, hr), y + dispY(reach, hr), tick);
  }

  /** Strongest alarm of `colony` on the eight probe points around (x, y); direction in `ringK`. */
  #ringBest(colony: number, x: number, y: number, tick: number): number {
    const env = this.#env;
    const field = env.alarmField[colony] as number;
    let best = 0;
    let bestK = 0;
    if (field >= 0 && env.fields.fieldChunkCount(field) > 0) {
      for (let k = 0; k < 8; k++) {
        const v = env.fields.sample(
          field,
          x + (this.#ringX[k] as number),
          y + (this.#ringY[k] as number),
          tick,
        );
        if (v > best) {
          best = v;
          bestK = k;
        }
      }
    }
    this.#ringK = bestK;
    return best;
  }

  /** RESPOND: climb the own alarm gradient; give up below the detection level; turn RAID near an enemy entrance. */
  respond(i: number, dt: number, tick: number): void {
    const env = this.#env;
    const { cols, rt, tuning, tables, fields } = env;
    const a = tuning.ant;
    const col = cols.colony[i] as number;
    const x = cols.posX[i] as number;
    const y = cols.posY[i] as number;
    let h = cols.heading[i] as number;
    const id = (cols.gen[i] as number) * ID_SCALE + i;
    decisionDraw(env.seed, this.#key, tick, id, this.#u);
    const u0 = this.#u[0] as number;
    const u1 = this.#u[1] as number;
    const field = env.alarmField[col] as number;
    let conc = 0;
    let l = 0;
    let r = 0;
    if (field >= 0 && fields.fieldChunkCount(field) > 0) {
      this.#sense(field, x, y, h, tick);
      l = this.#lr[0] as number;
      r = this.#lr[1] as number;
      conc = l > r ? l : r;
    }
    let timer = cols.taskTimer[i] as number;
    if (conc >= rt.alarm.detect) timer = 0;
    else {
      timer += dt;
      if (timer >= rt.alarm.giveUpTicks) {
        cols.task[i] = Task.RETURN_EMPTY;
        cols.taskState[i] = 0;
        cols.taskTimer[i] = 0;
        return;
      }
    }
    cols.taskTimer[i] = timer > 65_535 ? 65_535 : timer;
    for (let e = 0, n = tables.entranceCount; e < n; e++) {
      if (tables.entranceColony[e] === col) continue;
      const dx = (tables.entranceX[e] as number) - x;
      const dy = (tables.entranceY[e] as number) - y;
      if (dx * dx + dy * dy <= rt.raid.r2) {
        cols.task[i] = WarTask.RAID;
        cols.taskTarget[i] = e + 1;
        cols.taskTimer[i] = 0;
        return;
      }
    }
    const gap = l > r ? l - r : r - l;
    // on a plateau (both antennae in the same paint) the ant keeps its heading instead of flipping a coin
    if (conc >= rt.alarm.detect && gap * 8 >= l + r) {
      const sum = l + r;
      let si = Math.floor(Math.fround(((a.followGain * (l - r)) / sum) * 64)) + 512;
      si = si < 0 ? 0 : si > 1023 ? 1023 : si;
      const p = sum > 0 ? (SIGMOID_Q16[si] as number) : 32_768;
      let turn = a.followTurnBam * dt;
      if (turn > 16_384) turn = 16_384;
      h += (u1 & 0xffff) < p ? -turn : turn;
    }
    const tri = (u0 & 0xffff) + (u0 >>> 16) - 65_535;
    h += (((tri * a.followNoiseBam) >> 16) * (a.sqrtDtQ8[dt] as number)) >> 8;
    cols.heading[i] = h & 0xffff;
  }

  /**
   * Recruiting outside the nest: a free EXPLORE or RETURN_EMPTY ant samples its own colony's alarm
   * under its antennas every `checkPeriodTicks`; at or above the detection level it switches to
   * RESPOND with probability `recruitProb`.
   */
  recruit(i: number, dt: number, tick: number): void {
    const env = this.#env;
    const { cols, rt, fields } = env;
    if (!due(i, tick, dt, rt.alarm.checkPeriod)) return;
    const field = env.alarmField[cols.colony[i] as number] as number;
    if (field < 0 || fields.fieldChunkCount(field) === 0) return;
    const h = cols.heading[i] as number;
    this.#sense(field, cols.posX[i] as number, cols.posY[i] as number, h, tick);
    const l = this.#lr[0] as number;
    const r = this.#lr[1] as number;
    if ((l > r ? l : r) < rt.alarm.detect) return;
    decisionDraw(env.seed, this.#key, tick, (cols.gen[i] as number) * ID_SCALE + i, this.#u);
    if ((this.#u[0] as number) >>> 16 >= rt.alarm.recruitQ16) return;
    cols.task[i] = WarTask.RESPOND;
    cols.taskState[i] = 0;
    cols.taskTimer[i] = 0;
    cols.taskTarget[i] = 0;
  }

  /** Bounded turn of the heading toward the vector (dx, dy), plus noise. */
  steerTo(i: number, dt: number, tick: number, dx: number, dy: number): void {
    const env = this.#env;
    const a = env.tuning.ant;
    const cols = env.cols;
    const id = (cols.gen[i] as number) * ID_SCALE + i;
    decisionDraw(env.seed, this.#key, tick, id, this.#u);
    const u0 = this.#u[0] as number;
    let h = cols.heading[i] as number;
    if (dx !== 0 || dy !== 0) {
      const diff = headingDiff(h, atan2Bam(dy, dx));
      let maxTurn = a.returnTurnMaxBam * dt;
      if (maxTurn > 16_384) maxTurn = 16_384;
      h += diff > maxTurn ? maxTurn : diff < -maxTurn ? -maxTurn : diff;
    }
    const tri = (u0 & 0xffff) + (u0 >>> 16) - 65_535;
    h += (((tri * a.returnNoiseBam) >> 16) * (a.sqrtDtQ8[dt] as number)) >> 8;
    cols.heading[i] = h & 0xffff;
  }

  /** RAID: walk to the target entrance; give up after a while or when that nest is gone. */
  raid(i: number, dt: number, tick: number): void {
    const env = this.#env;
    const { cols, tables, rt, state } = env;
    const e = (cols.taskTarget[i] as number) - 1;
    const enemy = e >= 0 && e < tables.entranceCount ? (tables.entranceColony[e] as number) : -1;
    let timer = (cols.taskTimer[i] as number) + dt;
    if (timer > 65_535) timer = 65_535;
    cols.taskTimer[i] = timer;
    if (
      enemy < 0 ||
      state.get(enemy, WarCol.NEST_STATE) === NestWar.RAIDED_OUT ||
      timer >= 3 * rt.alarm.giveUpTicks
    ) {
      cols.task[i] = Task.RETURN_EMPTY;
      cols.taskState[i] = 0;
      cols.taskTimer[i] = 0;
      return;
    }
    this.steerTo(
      i,
      dt,
      tick,
      (tables.entranceX[e] as number) - (cols.posX[i] as number),
      (tables.entranceY[e] as number) - (cols.posY[i] as number),
    );
  }

  /**
   * Nest sorties: when the colony's alarm at its entrance reaches the detection level, release up
   * to `nestSortieCount` IDLE ants as RESPOND (ascending slot order, each with a draw).
   */
  sortie(colony: number, tick: number): void {
    const env = this.#env;
    const { rt, tables } = env;
    const e = env.colonyEntrance[colony] as number;
    if (e < 0) return;
    const best = this.#ringBest(
      colony,
      tables.entranceX[e] as number,
      tables.entranceY[e] as number,
      tick,
    );
    if (best < rt.alarm.detect) return;
    this.release(colony, rt.alarm.sortieCount, tick, this.#ringK, true);
  }

  /** Release up to `max` IDLE ants of `colony` as RESPOND (all of them when `rolled` is false). */
  release(colony: number, max: number, tick: number, dir: number, rolled: boolean): void {
    const env = this.#env;
    const { cols, ants, rt } = env;
    let released = 0;
    for (let i = 0, n = ants.hwm; i < n && released < max; i++) {
      if (cols.task[i] !== Task.IDLE || cols.colony[i] !== colony || cols.kind[i] !== Kind.WORKER)
        continue;
      if (
        ((cols.flags[i] as number) & (Flag.ALIVE | Flag.DYING)) !== Flag.ALIVE ||
        cols.layer[i] !== 0
      )
        continue;
      const id = (cols.gen[i] as number) * ID_SCALE + i;
      decisionDraw(env.seed, this.#key, tick, id, this.#u);
      if (rolled && (this.#u[0] as number) >>> 16 >= rt.alarm.recruitQ16) continue;
      cols.task[i] = WarTask.RESPOND;
      cols.taskState[i] = 0;
      cols.taskTimer[i] = 0;
      cols.heading[i] = (dir * 8192 + ((this.#u[1] as number) & 0x7ff) - 1024) & 0xffff;
      released++;
    }
  }
}
