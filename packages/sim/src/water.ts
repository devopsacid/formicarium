/**
 * Rain, groundwater and flooding (ADR-006 section 9.2) and the moisture class of a cell (9.1).
 * This part holds the rain state a `rain` scenario event drives; the water system follows.
 */

import { Moisture } from './climate.ts';
import type { NestNavigation } from './flowfield.ts';
import { UNREACHABLE } from './flowfield.ts';
import type { NestTable } from './nest.ts';
import { randCell, randTo, systemKey, SystemId } from './rng.ts';
import type { RuntimeNestTuning } from './runtime/nest-tuning.ts';
import type { RuntimeMaterials } from './runtime/materials.ts';
import { due, dueStart } from './scheduler.ts';
import type { System, TickContext } from './scheduler.ts';
import type { World } from './sim.ts';
import { Mark, Material, SOIL_HEADROOM } from './soil.ts';
import { Flag, Kind, type AntStore } from './store.ts';

/** The rain clock: hashed in the EVENTS section of a scenario with a soil block. */
export class RainState {
  /** 1 while it rains. */
  active = 0;
  /** Tick the current rain began, and the tick it stops (exclusive). */
  startTick = 0;
  endTick = 0;
  /** The strongest intensity of the current rain, Q8 (256 = 1). */
  intensityQ8 = 0;
}

export interface SoilMoistureOptions {
  nests: NestTable;
  rain: RainState;
  /** Cells within this depth of the ground are wet while it rains (`tuning.collapse.rainWetDepthCells`). */
  wetDepthCells: number;
  /** Class of a dry-weather cell: `Moisture.DRY` or `MOIST` (the soil block's base fraction). */
  baseClass: number;
  /** EXIT field cost of an air cell (2 per cell); cells within the wet depth of an open entrance by path are wet. */
  exitCost?: (row: number, cx: number, cy: number) => number;
}

/**
 * The moisture class of a cell (ADR-006 section 9.1): wet for a cell with the WET bit, at or below
 * the groundwater level, within `wetDepthCells` of the ground while it rains, or within that path
 * length of an open entrance (rain runs down the shaft); else the base class. A pure function of
 * the planes, the nest row's groundwater and the rain state.
 */
export class SoilMoisture {
  readonly #o: SoilMoistureOptions;
  readonly #nests: NestTable;

  constructor(o: SoilMoistureOptions) {
    this.#o = o;
    this.#nests = o.nests;
  }

  /** Class of the solid or air cell `(cx, cy)` of nest row `row`. */
  at(row: number, cx: number, cy: number): number {
    const soil = this.#nests.soil;
    if (((soil.mark(row)[(cy + SOIL_HEADROOM) * soil.stride + cx] as number) & Mark.WET) !== 0)
      return Moisture.WET;
    const gw = this.#nests.groundwaterY[row] as number;
    if (gw > 0 && cy * 256 >= gw) return Moisture.WET;
    const o = this.#o;
    if (o.rain.active !== 0) {
      if (cy < o.wetDepthCells) return Moisture.WET;
      if (o.exitCost !== undefined && o.exitCost(row, cx, cy + 1) <= 2 * o.wetDepthCells)
        return Moisture.WET;
    }
    return o.baseClass;
  }
}

export interface WaterOptions {
  nests: NestTable;
  nav: NestNavigation;
  materials: RuntimeMaterials;
  rain: RainState;
  tuning: RuntimeNestTuning['water'];
  /** Ticks between environment updates (`tuning.climate.environmentPeriodTicks`). */
  envPeriodTicks: number;
  /** Physiology period: adults and brood are checked for drowning once per period. */
  physiologyPeriodTicks: number;
  /** The soil block's water table, pu below the ground line (0 = no groundwater). */
  baseGroundwaterPu: number;
  ants: AntStore;
  /** Kill a drowned worker, queen or brood item (cause DROWNING). */
  drown: (i: number) => void;
  /**
   * The entrance puddles of a biome run (ADR-012 2.5): per nest row, the tick its puddle formed
   * and the tick it drained (0 = none). Absent in a legacy scenario, where only the rain wets.
   */
  puddles?: { readonly puddleStart: Int32Array; readonly puddleEnd: Int32Array };
}

const MAX_ROOM_SLOTS = 65;

/**
 * Groundwater, perched water and drowning (ADR-006 section 9.2).
 *
 * - **Groundwater** (`NestTable.groundwaterY`, hashed): while it rains it rises toward the base
 *   minus the rain rise scaled by the intensity, `groundwaterRisePuPerUpdate` per environment
 *   update; after rain it falls back at the mean drainage of the permeable cells between the level
 *   and the base.
 * - **Perched water** (the WET bit): a room that an open entrance reaches and whose floor is mostly
 *   CLAY is wet on its lowest `pondLevelRows(tick)` rows, a pure function of the rain state: up
 *   at `clayPondRowsPerGameHour` while it rains, down at the clay drainage after. The bit pass runs
 *   in the rain window and one update past it.
 * - **Drowning**: an adult or brood item in a WET cell or at or below the groundwater level dies
 *   with the per-visit hazard of the data.
 */
export class WaterSystem implements System<World> {
  readonly id = SystemId.SOIL;

  readonly #o: WaterOptions;
  readonly #key = systemKey(SystemId.SOIL, 1);
  readonly #qualifies = new Uint8Array(MAX_ROOM_SLOTS);
  readonly #claydrainPu: number;

  constructor(o: WaterOptions) {
    this.#o = o;
    this.#claydrainPu = o.materials.drainagePuPerUpdate[Material.CLAY] as number;
  }

  /**
   * Rows of perched water at `tick` (0 outside a rain and its drainage). With `row` on a biome
   * run, the level is the larger of the rain's and that nest's entrance puddle's (ADR-012 2.5):
   * the puddle is an interval with a start and an end tick, driven by the same clay rates.
   */
  pondLevelRows(tick: number, row = -1): number {
    const o = this.#o;
    const r = o.rain;
    const rain = this.#rows(tick, r.active !== 0, r.startTick, r.endTick);
    const p = o.puddles;
    if (p === undefined || row < 0) return rain;
    const start = p.puddleStart[row] as number;
    if (start === 0) return rain;
    const end = p.puddleEnd[row] as number;
    const puddle = this.#rows(tick, end === 0, start, end);
    return puddle > rain ? puddle : rain;
  }

  #rows(tick: number, active: boolean, startTick: number, endTick: number): number {
    const o = this.#o;
    const env = o.envPeriodTicks;
    const q = o.tuning.clayPondRowsPerUpdateQ16;
    if (active) return Math.floor(((tick - startTick) * q) / (env * 65_536));
    const peak = Math.floor(((endTick - startTick) * q) / (env * 65_536));
    if (peak <= 0) return 0;
    const drained = Math.floor(((tick - endTick) * this.#claydrainPu) / (env * 256));
    return peak > drained ? peak - drained : 0;
  }

  /** The environment cadence of nest row `row` (staggered by the caller, before the climate). */
  environment(row: number, tick: number): void {
    const nests = this.#o.nests;
    if (!nests.soil.isFilled(row) || nests.active[row] === 0) return;
    this.#groundwater(row);
    const lvl = this.pondLevelRows(tick, row);
    if (
      this.#o.rain.active === 0 &&
      lvl === 0 &&
      this.pondLevelRows(tick - this.#o.envPeriodTicks, row) === 0
    )
      return;
    this.#ponds(row, lvl);
  }

  #groundwater(row: number): void {
    const o = this.#o;
    const base = o.baseGroundwaterPu;
    if (base <= 0) return;
    const nests = o.nests;
    let gw = nests.groundwaterY[row] as number;
    if (o.rain.active !== 0) {
      let target = base - ((o.tuning.rainGroundwaterRisePu * o.rain.intensityQ8) >> 8);
      if (target < 256) target = 256;
      if (gw > target) {
        gw -= o.tuning.groundwaterRisePuPerUpdate;
        if (gw < target) gw = target;
      }
    } else if (gw < base) {
      gw += this.#meanDrainage(row, gw, base);
      if (gw > base) gw = base;
    }
    nests.groundwaterY[row] = gw;
  }

  /** Mean drainage (pu per update, at least 1) of the permeable cells between the level and the base. */
  #meanDrainage(row: number, gw: number, base: number): number {
    const o = this.#o;
    const soil = o.nests.soil;
    const plane = soil.soil(row);
    const w = soil.width(row);
    const d = soil.depth(row);
    const drain = o.materials.drainagePuPerUpdate;
    let y0 = gw >> 8;
    let y1 = (base >> 8) + 1;
    if (y0 < 0) y0 = 0;
    if (y1 > d) y1 = d;
    let sum = 0;
    let n = 0;
    for (let y = y0; y < y1; y++) {
      const at = (y + SOIL_HEADROOM) * soil.stride;
      for (let x = 0; x < w; x++) {
        const v = drain[(plane[at + x] as number) >> 4] as number;
        if (v > 0) {
          sum += v;
          n++;
        }
      }
    }
    const mean = n === 0 ? (drain[Material.TOPSOIL] as number) : Math.floor(sum / n);
    return mean < 1 ? 1 : mean;
  }

  /** Set the WET bit of exactly the cells of clay-floored, entrance-reached rooms' lowest `lvl` rows. */
  #ponds(row: number, lvl: number): void {
    const o = this.#o;
    const soil = o.nests.soil;
    const rooms = o.nav.rooms;
    const plane = soil.soil(row);
    const mark = soil.mark(row);
    const stride = soil.stride;
    const q = this.#qualifies;
    const list = rooms.cellList(row);
    const count = rooms.count(row);
    for (let r = 1; r <= count; r++) {
      q[r] = 0;
      if (lvl === 0 || rooms.exitDistance(row, r) === UNREACHABLE) continue;
      let floor = 0;
      let clay = 0;
      for (let k = rooms.listStart(row, r), e = k + rooms.cellCount(row, r); k < e; k++) {
        const cell = list[k] as number;
        const cx = cell & 0xffff;
        const cy = cell >> 16;
        const below = plane[(cy + 1 + SOIL_HEADROOM) * stride + cx] as number;
        if (below === 0) continue;
        floor++;
        if (below >> 4 === Material.CLAY) clay++;
      }
      if (floor > 0 && clay * 2 > floor) q[r] = 1;
    }
    const air = rooms.airList(row);
    for (let k = 0, n = rooms.airCount(row); k < n; k++) {
      const cell = air[k] as number;
      const cx = cell & 0xffff;
      const cy = cell >> 16;
      const room = rooms.roomAt(row, cx, cy);
      const want = room > 0 && q[room] === 1 && cy > rooms.maxY(row, room) - lvl;
      const at = (cy + SOIL_HEADROOM) * stride + cx;
      const has = ((mark[at] as number) & Mark.WET) !== 0;
      if (want !== has) soil.setMark(row, cx, cy, (mark[at] as number) ^ Mark.WET);
    }
  }

  /** True while some water can drown something in nest row `row` at `tick`. */
  #floodPossible(row: number, tick: number): boolean {
    const nests = this.#o.nests;
    if (nests.active[row] === 0) return false;
    const gw = nests.groundwaterY[row] as number;
    if (gw > 0 && gw < (nests.sectionD[row] as number) * 256) return true;
    const r = this.#o.rain;
    return (
      r.active !== 0 ||
      this.pondLevelRows(tick, row) > 0 ||
      this.pondLevelRows(tick - this.#o.envPeriodTicks, row) > 0
    );
  }

  /** Drowning: one check per physiology period of each living worker, queen and brood item. */
  run = (ctx: TickContext, w: World): void => {
    const o = this.#o;
    const nests = o.nests;
    const tick = ctx.tick;
    let any = false;
    for (let row = 0; row < nests.count && !any; row++) any = this.#floodPossible(row, tick);
    if (!any) return;
    const ants = w.ants;
    const c = ants.cols;
    const { flags, kind, stepDt, layer, posX, posY } = c;
    const soil = nests.soil;
    const period = o.physiologyPeriodTicks;
    const reduced = ctx.reducedDetail;
    const step = reduced ? 1 : period;
    for (let i = reduced ? 0 : dueStart(tick, period), hwm = ants.hwm; i < hwm; i += step) {
      if (((flags[i] as number) & (Flag.ALIVE | Flag.DYING)) !== Flag.ALIVE) continue;
      const k = kind[i] as number;
      if (k !== Kind.WORKER && k !== Kind.QUEEN && k !== Kind.BROOD) continue;
      const row = nests.nestOfLayer(layer[i] as number);
      if (row < 0) continue;
      const dt = stepDt[i] as number;
      if (dt === 0 || !due(i, tick, dt, period)) continue;
      const cx = (posX[i] as number) >> 8;
      const cy = (posY[i] as number) >> 8;
      if (cx < 0 || cy < 0 || cx >= soil.width(row) || cy >= soil.depth(row)) continue;
      const gw = nests.groundwaterY[row] as number;
      const flooded =
        ((soil.mark(row)[(cy + SOIL_HEADROOM) * soil.stride + cx] as number) & Mark.WET) !== 0 ||
        (gw > 0 && (posY[i] as number) >= gw);
      if (!flooded) continue;
      randTo(ctx.seed, this.#key, tick, ants.idOf(i), 0);
      const hazard = k === Kind.BROOD ? o.tuning.broodDrownPerVisitQ32 : o.tuning.drownPerVisitQ32;
      if ((randCell[0] as number) < hazard) o.drown(i);
    }
  };
}
