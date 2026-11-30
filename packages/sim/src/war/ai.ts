/**
 * The rule-based AI controller (ADR-011 section 4). It reads its own colony's knowledge only: its
 * census, its windows of deaths, kills and contacts, its ring of fight sites, and the public
 * entrances and piles. It never reads the enemy census, positions or fields. Its only output is a
 * brush stroke for its own colony applied through `FieldSet.applyBrush`, which is what the
 * player's brush does, with strength and radius inside the player's limits.
 */
import { PheromoneType, type BrushIntent } from '@formicarium/protocol';
import { isqrt } from '../detmath/fixed.ts';
import type { WarEnv } from './env.ts';
import { NestWar, WarControlCode } from './tasks.ts';
import { WarCol } from './state.ts';

export class WarAi {
  readonly #env: WarEnv;
  /** One reusable stroke per colony: its two points live in `Int32Array(4)`. */
  readonly strokes: BrushIntent[] = [];

  constructor(env: WarEnv) {
    this.#env = env;
    for (let c = 0; c < env.rt.colonyCount; c++)
      this.strokes.push({
        kind: 'brush',
        pheromone: PheromoneType.Alarm,
        colony: c,
        layer: 0,
        strength: env.rt.ai.strength,
        radiusCells: env.rt.ai.radiusCells,
        points: new Int32Array(4),
      });
  }

  /** Colony phase, after the WAR evaluation. */
  run(tick: number): void {
    const { rt, state } = this.#env;
    const ai = rt.ai;
    for (let c = 0; c < rt.colonyCount; c++) {
      if (rt.control[c] !== WarControlCode.AI) continue;
      if (tick % ai.windowTicks === 0 && tick > 0) {
        state.set(c, WarCol.DEATHS_PREV, state.get(c, WarCol.DEATHS_WIN));
        state.set(c, WarCol.KILLS_PREV, state.get(c, WarCol.KILLS_WIN));
        state.set(c, WarCol.CONTACTS_PREV, state.get(c, WarCol.CONTACTS_WIN));
        state.set(c, WarCol.DEATHS_WIN, 0);
        state.set(c, WarCol.KILLS_WIN, 0);
        state.set(c, WarCol.CONTACTS_WIN, 0);
      }
      const offset = Math.floor((ai.periodTicks * c) / rt.colonyCount);
      if (tick % ai.periodTicks !== offset) continue;
      state.set(c, WarCol.STROKES_PERIOD, 0);
      if (state.get(c, WarCol.NEST_STATE) === NestWar.RAIDED_OUT) continue;
      if (ai.maxStrokes > 0) this.#decide(c, tick);
    }
  }

  #stroke(
    c: number,
    pheromone: number,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    tick: number,
  ): void {
    const b = this.strokes[c] as BrushIntent;
    b.pheromone = pheromone as BrushIntent['pheromone'];
    b.points[0] = x0;
    b.points[1] = y0;
    b.points[2] = x1;
    b.points[3] = y1;
    this.#env.fields.applyBrush(b, tick);
    const { state } = this.#env;
    state.add(c, WarCol.STROKES_PERIOD, 1);
    state.set(c, WarCol.LAST_STROKE, tick);
  }

  #decide(c: number, tick: number): void {
    const env = this.#env;
    const { rt, state, tables } = env;
    const ai = rt.ai;
    const w = state.words;
    const own = env.colonyEntrance[c] as number;
    if (own < 0) return;
    const ox = tables.entranceX[own] as number;
    const oy = tables.entranceY[own] as number;
    const deaths = state.get(c, WarCol.DEATHS_WIN) + state.get(c, WarCol.DEATHS_PREV);
    const kills = state.get(c, WarCol.KILLS_WIN) + state.get(c, WarCol.KILLS_PREV);
    const site = state.latestSite(c);
    const sx = site < 0 ? 0 : (w[site] as number);
    const sy = site < 0 ? 0 : (w[site + 1] as number);
    // raid: ahead, strong enough, or grown past the profile's size ratio
    const alive = state.get(c, WarCol.ALIVE);
    const start = state.get(c, WarCol.START_ANTS);
    const prof = rt.colonyProfile[c] as number;
    // ahead in the recent window or over the whole battle: press the attack (the loser digs in)
    const totalKills = state.get(c, WarCol.KILLS);
    const totalDeaths = state.get(c, WarCol.DEATHS);
    const winning =
      (kills * 256 >= ai.raidKillQ8 * (deaths > 1 ? deaths : 1) ||
        totalKills * 256 >= ai.raidKillQ8 * (totalDeaths > 1 ? totalDeaths : 1)) &&
      alive >= ai.raidMin;
    const grown = start > 0 && alive * 256 >= (rt.profile.raidSizeQ8[prof] as number) * start;
    // 1. defend: a fight at the own entrance (a wave on its way is not recalled by a skirmish)
    const wave = site >= 0 && (winning || grown) && state.get(c, WarCol.FRONT_SET) > 0;
    if (site >= 0 && !wave) {
      const dx = sx - ox;
      const dy = sy - oy;
      if (dx * dx + dy * dy <= ai.defendR2) {
        this.#stroke(c, PheromoneType.Alarm, ox, oy, sx, sy, tick);
        return;
      }
    }
    // 2. raid
    if (site >= 0 && (winning || grown)) {
      let best = -1;
      let bestD = 0;
      for (let e = 0; e < tables.entranceCount; e++) {
        if (tables.entranceColony[e] === c) continue;
        const dx = (tables.entranceX[e] as number) - ox;
        const dy = (tables.entranceY[e] as number) - oy;
        const d = dx * dx + dy * dy;
        if (best < 0 || d < bestD) {
          best = e;
          bestD = d;
        }
      }
      if (best >= 0) {
        // The alarm path advances in segments from the own entrance toward the enemy entrance: a
        // uniform plateau has no direction, a fresh segment ahead of the old paint (which fades
        // behind it) has one. At the target it holds a few periods, then a new wave leaves.
        const ex = tables.entranceX[best] as number;
        const ey = tables.entranceY[best] as number;
        if (state.get(c, WarCol.FRONT_SET) === 0) {
          state.set(c, WarCol.FRONT_X, ox);
          state.set(c, WarCol.FRONT_Y, oy);
          state.set(c, WarCol.FRONT_SET, 1);
        }
        const fx = state.get(c, WarCol.FRONT_X);
        const fy = state.get(c, WarCol.FRONT_Y);
        const dx = ex - fx;
        const dy = ey - fy;
        const dist = isqrt(dx * dx + dy * dy);
        const seg = ai.segmentPu < dist ? ai.segmentPu : dist;
        const nx = dist === 0 ? ex : fx + Math.trunc((dx * seg) / dist);
        const ny = dist === 0 ? ey : fy + Math.trunc((dy * seg) / dist);
        this.#stroke(c, PheromoneType.Alarm, fx, fy, nx, ny, tick);
        state.set(c, WarCol.FRONT_X, nx);
        state.set(c, WarCol.FRONT_Y, ny);
        if (dist <= ai.segmentPu) {
          const held = state.get(c, WarCol.FRONT_SET);
          state.set(c, WarCol.FRONT_SET, held >= ai.holdPeriods ? 0 : held + 1);
        }
        return;
      }
    } else state.set(c, WarCol.FRONT_SET, 0);
    if (site < 0) return;
    // 3. contest: a fight at a pile that we are not losing
    if (kills >= deaths) {
      for (let p = 0; p < tables.pileCount; p++) {
        const dx = sx - (tables.pileX[p] as number);
        const dy = sy - (tables.pileY[p] as number);
        const r = (tables.pileRadiusPu[p] as number) + rt.combat.laRadiusPu;
        if (dx * dx + dy * dy <= r * r) {
          this.#stroke(
            c,
            PheromoneType.Alarm,
            ox,
            oy,
            tables.pileX[p] as number,
            tables.pileY[p] as number,
            tick,
          );
          return;
        }
      }
    }
    // 4. retreat: losing, so lay no-entry over the latest fight site (spec 8 step 2)
    if (deaths * 256 >= ai.retreatQ8 * (kills > 1 ? kills : 1) && deaths > 0)
      this.#stroke(c, PheromoneType.NoEntry, sx, sy, sx, sy, tick);
  }
}
