/**
 * Digging (ADR-006 sections 7.1 to 7.5): the DIG task, the mound, fills and seals, the colony's
 * own marking, and the `blueprint` intent.
 *
 * `taskState` of a DIG worker (`DigState`): TO_FACE follows the DIG field to an air cell next to a
 * DIG_MARK cell (or onto a FILL_MARK cell); EXCAVATE stands beside the marked cell and, when the
 * material's dig time has run, removes one grain and carries it (`carriedType` SOIL); CARRY_OUT
 * follows the EXIT field and crosses at an entrance; DUMP walks to a point within `moundRadius` of
 * the entrance (one draw) and drops the grain on the entrance's `moundGrains` (every 8 grains one
 * LOOSE mound cell is placed in the headroom); RETURN walks the home vector back and crosses;
 * FILL (an addition to the ADR's five states) stands on a FILL_MARK air cell for eight grains'
 * worth of LOOSE dig time and then fills it, taking the grains from the load, the entrance's
 * `moundGrains` and, when those run short, from the mound's own cells.
 *
 * Grains are conserved: grains in the planes (the mound cells included) + grains carried + the
 * entrances' `moundGrains` is constant (a carrier's grain goes back to the mound when it dies or
 * leaves the task). `carriedAmount` of a SOIL load stays 0: the death path counts a carried load
 * as lost food by that field.
 */
import { BlueprintOp, WorkerVisual, ZoneKind } from '@formicarium/protocol';
import { TUNING } from '@formicarium/data';
import type { BlueprintIntent } from '@formicarium/protocol';
import { Field, UNREACHABLE, type NestNavigation } from './flowfield.ts';
import { NO_ENTRANCE, type NestTable } from './nest.ts';
import type { NestWalker } from './nest-walk.ts';
import { randCell, randTo, systemKey, SystemId } from './rng.ts';
import type { Runtime } from './runtime/load.ts';
import type { TickContext } from './scheduler.ts';
import { NestState } from './nest.ts';
import { Mark, Material, SOIL_HEADROOM, soilByte } from './soil.ts';
import { Moisture } from './climate.ts';
import { Census } from './colony.ts';
import type { ColonyBook } from './colony.ts';
import { Flag, Kind, type AntStore } from './store.ts';
import type { System } from './scheduler.ts';
import type { World } from './sim.ts';
import { Carried, IdleState, TaskId, type TaskHandler, type TaskRegistry } from './tasks.ts';
import { EntranceFlag, MAX_ENTRANCES, MAX_ENTRANCES_PER_NEST } from './world.ts';
import { syncEntranceFlags, type CollapseSystem } from './collapse.ts';
import type { SoilMoisture } from './water.ts';

export const DigState = {
  TO_FACE: 0,
  EXCAVATE: 1,
  CARRY_OUT: 2,
  DUMP: 3,
  RETURN: 4,
  FILL: 5,
} as const;

/** The colony whose nests the `blueprint` intent may edit (the single player colony). */
export const PLAYER_COLONY = 0;

const F_DIG = Field.DIG;
const F_EXIT = Field.EXIT;
const MARK_DIG = Mark.DIG;
const MARK_FILL = Mark.FILL;
const MARK_WET = Mark.WET;
/** Mark bit 3 (reserved in ADR-006 section 3.2): a DIG_MARK set by the colony's own rule, not the player. */
export const MARK_AUTO = 8;
const HEAD = SOIL_HEADROOM;
/** `carriedType` 6 SOIL (ADR-006 section 11.1; `Carried` of tasks.ts lists the M1 values only). */
const SOIL = 6;
/** Offsets of the dump point are packed as two 15-bit fields of `taskTarget` (below 2^30). */
const OFFSET_BITS = 15;
const OFFSET_MASK = (1 << OFFSET_BITS) - 1;
/** Grains in a whole cell. */
const CELL_GRAINS = 8;
/** A dumping digger drops its grain within this distance (pu) of the dump point. */
const DUMP_ARRIVE_PU = 256;
/** The colony phase closes a window every this many ticks (`colony.ts`). */
const WINDOW_TICKS = 10;
/** A digger that cannot reach any face gives the task up after this many ticks. */
const UNREACHABLE_QUIT_TICKS = 100;

/** What the allocation reads of the digging (`AllocationSystem.dig`). */
export interface DigHooks {
  /** DIG_MARK cells next to air plus FILL_MARK cells of nest row `nest` (derived, counted at the commit). */
  markedFaceCells(nest: number): number;
  /** `tuning.dig.cellsPerDigger`. */
  readonly cellsPerDigger: number;
}

export interface DigOptions {
  ants: AntStore;
  nests: NestTable;
  nav: NestNavigation;
  registry: TaskRegistry;
  rt: Runtime;
  walker: NestWalker;
  moisture: SoilMoisture;
  /** Buries what stands in solid cells after a fill (the collapse system's occupant pass). */
  collapse: CollapseSystem;
  /** The entrance radius of a crossing, pu (`tuning.ant.entranceRadiusPu`). */
  entranceRadiusPu: number;
  /** Census of the colonies (the colony's own marking reads the counts of the window just closed). */
  book: ColonyBook;
}

/** Sideways (or, for a side block, vertical) steps tried for a room block along the room's edge. */
const BLOCK_SHIFTS = [0, -1, 1, -2, 2, -3, 3] as const;

export class DigSystem implements DigHooks, System<World> {
  readonly id = SystemId.DIG;
  readonly cellsPerDigger: number;
  /** Cells opened by diggers, grains dumped, fills done since the start (diagnostics, not state). */
  cellsOpened = 0;
  grainsDumped = 0;
  fillsDone = 0;

  readonly #o: DigOptions;
  readonly #c: AntStore['cols'];
  readonly #face: Int32Array;
  /** Per row: colony-marked diggable solid cells with no air neighbour, a block still ahead of the diggers (S9a). */
  readonly #pending: Int32Array;
  /** Per row: solid cells marked for digging by the player (DIG without the AUTO bit). */
  readonly #player: Int32Array;
  readonly #roomCount = new Int32Array(66);
  /** Per room: the path distance to the QUEEN room (`#markBlockAny`). */
  readonly #roomDist = new Int32Array(66);
  /** Rooms `#autoMark` has tried this window (S8). */
  readonly #tried = new Uint8Array(66);
  readonly #areaQ16: number;
  readonly #expandQ16: number;
  readonly #autoPerWindow: number;
  readonly #autoMax: number;
  readonly #autoTunnel: number;
  readonly #roomMax: number;
  readonly #roomGap: number;
  readonly #roomMinW: number;
  readonly #roomMinCells: number;
  readonly #blockW: number;
  readonly #blockH: number;
  /** The marks a block and its tunnel overwrote, to undo a block that fails the span check. */
  readonly #undo: Uint8Array;
  readonly #key = systemKey(SystemId.DIG, 0);
  readonly #pt = new Int32Array(2);
  readonly #opt = { nest: 0, cellX: 0, flags: 0 };
  readonly #refSize: number;
  readonly #sizeMinQ8: number;
  readonly #sizeMaxQ8: number;
  readonly #moundRadiusPu: number;
  readonly #moundHalf: number;
  readonly #spacing: number;
  readonly #fillTicks: number;
  /** Planning classes (numbers file 14.1): the rain-wet layer, the groundwater a rain raises to, the base class. */
  readonly #wetDepth: number;
  readonly #gwWetPu: number;
  readonly #baseClass: number;
  readonly #ratioQ8: number;

  constructor(o: DigOptions) {
    this.#o = o;
    this.#c = o.ants.cols;
    const t = o.rt.tuning.nest;
    this.cellsPerDigger = t.dig.cellsPerDigger;
    this.#refSize = t.dig.refSizeTenthMm;
    this.#sizeMinQ8 = t.dig.sizeFactorMinQ8;
    this.#sizeMaxQ8 = t.dig.sizeFactorMaxQ8;
    this.#moundRadiusPu = t.dig.moundRadiusPu;
    this.#moundHalf = t.soil.moundHalfWidthCells;
    this.#spacing = t.soil.entranceMinSpacingCells;
    this.#fillTicks =
      CELL_GRAINS * Math.max(1, o.rt.materials.grainDigTicks[Material.LOOSE] as number);
    this.#face = new Int32Array(o.nests.soil.rows);
    this.#pending = new Int32Array(o.nests.soil.rows);
    this.#player = new Int32Array(o.nests.soil.rows);
    this.#areaQ16 = Math.round(TUNING.colony.nestAreaPerEntityCm2 * 65_536);
    this.#expandQ16 = t.dig.expandAboveQ16;
    this.#autoPerWindow = t.dig.autoMarkCellsPerWindow;
    this.#autoMax = t.dig.autoMarkCellsMax;
    this.#autoTunnel = t.dig.autoTunnelCells;
    this.#roomMax = t.dig.autoRoomMaxCells;
    this.#roomGap = t.dig.autoRoomGapCells;
    this.#roomMinW = t.soil.roomMinWidthCells;
    this.#roomMinCells = t.soil.roomMinCells;
    this.#blockW = t.dig.autoRoomBlockWidthCells;
    this.#blockH = t.dig.autoRoomBlockHeightCells;
    this.#undo = new Uint8Array(this.#blockW * this.#blockH + this.#autoTunnel);
    this.#wetDepth = t.collapse.rainWetDepthCells;
    const m2 = o.rt.scenario.nestM2;
    this.#baseClass =
      m2 !== null && m2.soil.moistureBaseQ8 < t.collapse.moistThresholdQ8
        ? Moisture.DRY
        : Moisture.MOIST;
    // the level a rain of intensity 1 raises the water table to (never above the first rows)
    const gwBase = m2 === null ? 0 : m2.soil.groundwaterDepth * 256;
    this.#gwWetPu = gwBase <= 0 ? 0 : Math.max(256, gwBase - t.water.rainGroundwaterRisePu);
    const species = o.rt.species[o.rt.scenario.speciesIndex];
    this.#ratioQ8 = species === undefined ? 256 : species.ceilingSpanQ8;
    o.nests.soil.onTopologyCommit((row) => this.#countFace(row));
    o.registry.register(this.#handler());
  }

  markedFaceCells(nest: number): number {
    return this.#face[nest] as number;
  }

  /** `#overspan` for a test of the ceiling-run rule (numbers file 20.3). */
  overspanAt(row: number, cx: number, cy: number, aboveMarked: boolean): boolean {
    return this.#overspan(row, cx, cy, aboveMarked);
  }

  /** Auto-marked cells not yet next to air: a block (and its tunnel) that is being dug (numbers file 19). */
  pendingBlockCells(nest: number): number {
    return this.#pending[nest] as number;
  }

  // ---- derived: the face count ----

  /** DIG_MARK solid cells next to an air cell, plus FILL_MARK air cells (ADR-006 section 7.1). */
  #countFace(row: number): void {
    const soil = this.#o.nests.soil;
    if (!soil.isFilled(row)) {
      this.#face[row] = 0;
      this.#pending[row] = 0;
      this.#player[row] = 0;
      return;
    }
    const m32 = soil.u32(row, 'mark');
    const mark = soil.mark(row);
    const plane = soil.soil(row);
    const stride = soil.stride;
    const w = soil.width(row);
    const d = soil.depth(row);
    const diggable = this.#o.rt.materials.diggable;
    let n = 0;
    let pending = 0;
    let player = 0;
    for (let k = 0, words = m32.length; k < words; k++) {
      if (m32[k] === 0) continue;
      for (let at = k << 2, e = at + 4; at < e; at++) {
        const m = mark[at] as number;
        if ((m & (MARK_DIG | MARK_FILL)) === 0) continue;
        const cy = ((at / stride) | 0) - HEAD;
        const cx = at - (cy + HEAD) * stride;
        if (cy < 0 || cy >= d || cx >= w) continue;
        const b = plane[at] as number;
        if (b !== 0 && (m & MARK_DIG) !== 0 && (m & MARK_AUTO) === 0) player++;
        if (b === 0) {
          if ((m & MARK_FILL) !== 0) n++;
        } else if ((m & MARK_DIG) !== 0 && (b & 15) !== 0 && diggable[b >> 4] === 1) {
          if (this.#airNeighbour(plane, stride, w, d, cx, cy)) n++;
          else if ((m & MARK_AUTO) !== 0) pending++;
        }
      }
    }
    this.#face[row] = n;
    this.#pending[row] = pending;
    this.#player[row] = player;
  }

  #airNeighbour(
    plane: Uint8Array,
    stride: number,
    w: number,
    d: number,
    cx: number,
    cy: number,
  ): boolean {
    const at = (cy + HEAD) * stride + cx;
    return (
      (cy > 0 && plane[at - stride] === 0) ||
      (cx > 0 && plane[at - 1] === 0) ||
      (cx + 1 < w && plane[at + 1] === 0) ||
      (cy + 1 < d && plane[at + stride] === 0)
    );
  }

  // ---- the blueprint intent (ADR-006 section 7.5) ----

  /**
   * Apply a validated blueprint (phase 1). The generic bounds were checked by `validateIntent`;
   * the scenario bounds are checked here, so a replay decides the same way: the nest row must be
   * active and the player colony's, and the rectangle inside the section (rows above the ground
   * line are not edited). An intent that fails is ignored. Returns the number of cells changed.
   */
  applyBlueprint = (b: BlueprintIntent): number => {
    const { nests } = this.#o;
    const soil = nests.soil;
    const row = b.nest;
    if (row >= nests.count || nests.active[row] !== 1 || nests.colony[row] !== PLAYER_COLONY)
      return 0;
    if (!soil.isFilled(row)) return 0;
    const w = soil.width(row);
    const d = soil.depth(row);
    if (b.x1 > w || b.y1 > d) return 0;
    const y0 = b.y0 < 0 ? 0 : b.y0;
    const materials = this.#o.rt.materials;
    const plane = soil.soil(row);
    const mark = soil.mark(row);
    const stride = soil.stride;
    let changed = 0;
    if (b.op === BlueprintOp.SEAL) {
      if (b.y0 !== 0 || !this.#isEntranceCell(row, b.x0)) return 0;
      for (let cy = 0; cy < 2 && cy < d; cy++) {
        const at = (cy + HEAD) * stride + b.x0;
        if (plane[at] !== 0 || ((mark[at] as number) & MARK_FILL) !== 0) continue;
        soil.setMark(row, b.x0, cy, (mark[at] as number) | MARK_FILL);
        changed++;
      }
      return changed;
    }
    if (b.op === BlueprintOp.TAG_ROOM) {
      const rooms = this.#o.nav.rooms;
      if (b.x0 < 0 || b.y0 < 0 || b.y0 >= d) return 0;
      const room = rooms.roomAt(row, b.x0, b.y0);
      if (room === 0) return this.#tagCell(row, b.x0, b.y0, b.tag) ? 1 : 0;
      const list = rooms.cellList(row);
      for (let k = rooms.listStart(row, room), e = k + rooms.cellCount(row, room); k < e; k++) {
        const cell = list[k] as number;
        if (this.#tagCell(row, cell & 0xffff, cell >> 16, b.tag)) changed++;
      }
      return changed;
    }
    for (let cy = y0; cy < b.y1; cy++) {
      for (let cx = b.x0; cx < b.x1; cx++) {
        const at = (cy + HEAD) * stride + cx;
        const sb = plane[at] as number;
        const m = mark[at] as number;
        let next = m;
        if (b.op === BlueprintOp.MARK_DIG) {
          if (sb !== 0 && (sb & 15) !== 0 && materials.diggable[sb >> 4] === 1)
            next = (b.tag << 4) | (m & 15) | MARK_DIG;
        } else if (b.op === BlueprintOp.UNMARK) {
          next = sb === 0 ? m & ~(MARK_DIG | MARK_FILL) : m & MARK_WET;
        } else if (b.op === BlueprintOp.TAG) {
          if (sb === 0) next = (b.tag << 4) | (m & 15);
        }
        if (next !== m) {
          soil.setMark(row, cx, cy, next);
          changed++;
        }
      }
    }
    return changed;
  };

  #tagCell(row: number, cx: number, cy: number, tag: number): boolean {
    const soil = this.#o.nests.soil;
    const at = (cy + HEAD) * soil.stride + cx;
    if (soil.soil(row)[at] !== 0) return false;
    const m = soil.mark(row)[at] as number;
    const next = (tag << 4) | (m & 15);
    if (next === m) return false;
    soil.setMark(row, cx, cy, next);
    return true;
  }

  #isEntranceCell(row: number, cx: number): boolean {
    const { nests } = this.#o;
    const base = row * MAX_ENTRANCES_PER_NEST;
    for (let k = 0; k < MAX_ENTRANCES_PER_NEST; k++) {
      const e = nests.entranceList[base + k] as number;
      if (e !== NO_ENTRANCE && nests.world.entranceCellX[e] === cx) return true;
    }
    return false;
  }

  // ---- entrances and the mound ----

  /** The entrance of `row` nearest to section column `cx` (any state), or `NO_ENTRANCE`. */
  #entranceNear(row: number, cx: number): number {
    const { nests } = this.#o;
    const base = row * MAX_ENTRANCES_PER_NEST;
    let best = NO_ENTRANCE;
    let bestD = 0;
    for (let k = 0; k < MAX_ENTRANCES_PER_NEST; k++) {
      const e = nests.entranceList[base + k] as number;
      if (e === NO_ENTRANCE) continue;
      const dx = (nests.world.entranceCellX[e] as number) - cx;
      const dd = dx < 0 ? -dx : dx;
      if (best === NO_ENTRANCE || dd < bestD) {
        best = e;
        bestD = dd;
      }
    }
    return best;
  }

  /** A row-0 cell was just opened from below: register it as an entrance, reopen one, or mark it for filling. */
  #opened(row: number, cx: number): void {
    const { nests } = this.#o;
    const world = nests.world;
    const base = row * MAX_ENTRANCES_PER_NEST;
    let count = 0;
    for (let k = 0; k < MAX_ENTRANCES_PER_NEST; k++) {
      const e = nests.entranceList[base + k] as number;
      if (e === NO_ENTRANCE) continue;
      count++;
      const ex = world.entranceCellX[e] as number;
      if (ex === cx) {
        syncEntranceFlags(nests, row);
        return;
      }
      const dx = ex - cx;
      if ((dx < 0 ? -dx : dx) < this.#spacing) return this.#refill(row, cx);
    }
    if (count >= MAX_ENTRANCES_PER_NEST || world.entranceCount >= MAX_ENTRANCES)
      return this.#refill(row, cx);
    nests.surfacePoint(row, cx * 256 + 128, this.#pt);
    const opt = this.#opt;
    opt.nest = row;
    opt.cellX = cx;
    opt.flags = EntranceFlag.OPEN;
    const e = world.addEntrance(
      this.#pt[0] as number,
      this.#pt[1] as number,
      0,
      nests.colony[row] as number,
      opt,
    );
    nests.linkEntrance(row, e, cx, EntranceFlag.OPEN);
  }

  /** The cell is not a legal entrance: the colony closes it again (FILL_MARK). */
  #refill(row: number, cx: number): void {
    const soil = this.#o.nests.soil;
    soil.setMark(row, cx, 0, soil.getMark(row, cx, 0) | MARK_FILL);
  }

  /** Height (cells) of the mound stack in headroom column `col`. */
  #moundHeight(plane: Uint8Array, stride: number, col: number): number {
    let h = 0;
    while (h < HEAD && plane[(HEAD - 1 - h) * stride + col] !== 0) h++;
    return h;
  }

  /**
   * One LOOSE cell of the mound for entrance `e` (ADR-006 section 7.2): the lowest free headroom
   * cell of the nearest column of `[cx - half, cx + half]` (the entrance column and its two
   * neighbours stay open) whose stack stays within one cell of both neighbours; ties go left.
   * False when the headroom has no such cell.
   */
  #placeMoundCell(e: number): boolean {
    const { nests } = this.#o;
    const row = nests.world.entranceNest[e] as number;
    const soil = nests.soil;
    const plane = soil.soil(row);
    const stride = soil.stride;
    const w = soil.width(row);
    const cx = nests.world.entranceCellX[e] as number;
    for (let dist = 2; dist <= this.#moundHalf; dist++) {
      for (let side = 0; side < 2; side++) {
        const col = side === 0 ? cx - dist : cx + dist;
        if (col < 0 || col >= w) continue;
        const h = this.#moundHeight(plane, stride, col);
        if (h >= HEAD) continue;
        let ok = true;
        for (let s = -1; s <= 1 && ok; s += 2) {
          const nb = col + s;
          if (nb < 0 || nb >= w) continue;
          const dn = nb - cx;
          if (dn >= -1 && dn <= 1) continue; // the crater
          if (h > this.#moundHeight(plane, stride, nb)) ok = false;
        }
        if (!ok) continue;
        soil.setSoil(row, col, -1 - h, soilByte(Material.LOOSE, CELL_GRAINS));
        soil.setMark(row, col, -1 - h, 0);
        return true;
      }
    }
    return false;
  }

  /** Take a grain out of the mound of `e` into its accumulator: the top cell of the tallest column. */
  #dismantleMound(e: number): boolean {
    const { nests } = this.#o;
    const world = nests.world;
    const row = world.entranceNest[e] as number;
    const soil = nests.soil;
    const plane = soil.soil(row);
    const stride = soil.stride;
    const w = soil.width(row);
    const cx = world.entranceCellX[e] as number;
    let bestCol = -1;
    let bestH = 0;
    for (let dist = 2; dist <= this.#moundHalf; dist++) {
      for (let side = 0; side < 2; side++) {
        const col = side === 0 ? cx - dist : cx + dist;
        if (col < 0 || col >= w) continue;
        const h = this.#moundHeight(plane, stride, col);
        if (h > bestH) {
          bestH = h;
          bestCol = col;
        }
      }
    }
    if (bestCol < 0) return false;
    const y = -bestH;
    const grains = (plane[(y + HEAD) * stride + bestCol] as number) & 15;
    soil.setSoil(row, bestCol, y, 0);
    soil.setMark(row, bestCol, y, 0);
    world.entranceMound[e] = (world.entranceMound[e] as number) + grains;
    return true;
  }

  /** Drop one grain on entrance `e`'s mound; every 8 grains place one mound cell. */
  #dumpGrain(e: number): void {
    const { nests } = this.#o;
    const world = nests.world;
    const row = world.entranceNest[e] as number;
    world.entranceMound[e] = (world.entranceMound[e] as number) + 1;
    nests.grainsToMound[row] = (nests.grainsToMound[row] as number) + 1;
    this.grainsDumped++;
    while ((world.entranceMound[e] as number) >= CELL_GRAINS && this.#placeMoundCell(e))
      world.entranceMound[e] = (world.entranceMound[e] as number) - CELL_GRAINS;
  }

  // ---- the founding queen's use of the mound and the dig clock (M2-F, ADR-006 section 8) ----

  /** The queen drops one grain at entrance `e`: it joins the accumulator, every 8 make a mound cell. */
  dumpGrainAt(e: number): void {
    this.#dumpGrain(e);
  }

  /**
   * Take `grains` out of the mound of entrance `e` (its accumulator, then mound cells taken apart)
   * for a fill. False, and nothing taken, when the entrance has fewer.
   */
  drawFromMound(e: number, grains: number): boolean {
    const world = this.#o.nests.world;
    while ((world.entranceMound[e] as number) < grains && this.#dismantleMound(e)) {
      /* grains move from the mound's cells to its accumulator */
    }
    if ((world.entranceMound[e] as number) < grains) return false;
    world.entranceMound[e] = (world.entranceMound[e] as number) - grains;
    return true;
  }

  /** Ticks a digger at `rateQ8` (256 = a reference worker) needs for one grain of plane index `at`. */
  grainTicksAt(row: number, at: number, rateQ8: number): number {
    return this.#grainTicks(row, at, rateQ8);
  }

  /** Ticks to fill one cell with LOOSE at `rateQ8`. */
  fillTicksAt(rateQ8: number): number {
    const t = Math.floor((this.#fillTicks * 256) / rateQ8);
    return t < 1 ? 1 : t;
  }

  /** The grain a dead or retired carrier held goes back on the mound of its nest's nearest entrance. */
  release(i: number): void {
    const c = this.#c;
    if (c.carriedType[i] !== SOIL) return;
    c.carriedType[i] = Carried.NONE;
    c.carriedAmount[i] = 0;
    const { nests } = this.#o;
    let row = nests.nestOfLayer(c.layer[i] as number);
    if (row < 0) row = nests.nestOfColony(c.colony[i] as number);
    if (row < 0) return;
    const e = this.#entranceNear(row, (c.posX[i] as number) >> 8);
    if (e === NO_ENTRANCE) return;
    nests.world.entranceMound[e] = (nests.world.entranceMound[e] as number) + 1;
  }

  // ---- the colony's own digging (ADR-006 section 7.3) ----

  /** The window close of the colony phase: every nest with an open state may mark cells. */
  run = (ctx: TickContext): void => {
    if (ctx.tick % WINDOW_TICKS !== WINDOW_TICKS - 1) return;
    const { nests } = this.#o;
    for (let row = 0; row < nests.count; row++) {
      if (nests.active[row] !== 1 || nests.state[row] !== NestState.OPEN) continue;
      this.#autoMark(row);
    }
  };

  /**
   * Entities (workers, queens, brood) per room of the nest layer, into `per`. A method of its own:
   * a loop over every ant is compiled by on-stack replacement through to the end of its function,
   * and the long rarely run decision code after it, without type feedback, made that code
   * deoptimise on every call.
   */
  #countCrowd(row: number, per: Int32Array): void {
    const { nests, nav } = this.#o;
    const rooms = nav.rooms;
    const c = this.#c;
    const layer = nests.layer[row] as number;
    const { layer: lay, flags, kind, posX, posY } = c;
    // `roomAt` read from the id plane, bounds hoisted
    const ids = rooms.ids(row);
    const soil = nests.soil;
    const w = soil.width(row);
    const d = soil.depth(row);
    const stride = soil.stride;
    for (let i = 0, hwm = this.#o.ants.hwm; i < hwm; i++) {
      if (lay[i] !== layer || ((flags[i] as number) & (Flag.ALIVE | Flag.DYING)) !== Flag.ALIVE)
        continue;
      const k = kind[i] as number;
      if (k !== Kind.WORKER && k !== Kind.QUEEN && k !== Kind.BROOD) continue;
      const cx = (posX[i] as number) >> 8;
      const cy = (posY[i] as number) >> 8;
      if (cx < 0 || cy < 0 || cx >= w || cy >= d) continue;
      const r = ids[(cy + SOIL_HEADROOM) * stride + cx] as number;
      if (r > 0) per[r] = (per[r] as number) + 1;
    }
  }

  /**
   * Crowding is the entities inside (workers on the nest layer, queens, brood) times
   * `nestAreaPerEntityCm2` over the air of the tagged rooms. Above `expandAboveRatio`, with fewer
   * than `autoMarkCellsMax` marked faces and no player marks, the colony marks up to
   * `autoMarkCellsPerWindow` solid cells on the boundary of its most crowded tagged room, deeper
   * first, with that room's tag, skipping cells that would make a ceiling run longer than the
   * span of the planned (rain-wet) moisture class (`#planned`, numbers file 14.1). A nest with no BROOD or no STORE room gets a block of that kind first.
   */
  #autoMark(row: number): void {
    const { nests, nav, book } = this.#o;
    if ((this.#player[row] as number) > 0 || (this.#face[row] as number) >= this.#autoMax) return;
    const colony = nests.colony[row] as number;
    const inside =
      book.get(colony, Census.NEST_WORKERS) +
      book.get(colony, Census.QUEENS) +
      book.get(colony, Census.BROOD);
    let tagged = 0;
    for (let t = 1; t < 16; t++) tagged += nests.tagCells(row, t);
    if (tagged === 0) return;
    if (Math.floor((inside * this.#areaQ16) / tagged) <= this.#expandQ16) return;
    // a missing kind is created first: its block waits for the marks already made
    const missing =
      nests.tagCells(row, ZoneKind.BROOD) === 0
        ? ZoneKind.BROOD
        : nests.tagCells(row, ZoneKind.STORE) === 0
          ? ZoneKind.STORE
          : 0;
    if (missing !== 0 && ((this.#pending[row] as number) > 0 || this.#markBlockAny(row, missing)))
      return;
    // the most crowded tagged room: entities per air cell, ties the lowest id
    const rooms = nav.rooms;
    const count = rooms.count(row);
    const per = this.#roomCount;
    per.fill(0, 0, count + 1);
    this.#countCrowd(row, per);
    // the most crowded room, and the most crowded one still under its size cap
    let best = 0;
    let open = 0;
    for (let r = 1; r <= count; r++) {
      if (rooms.dominantTag(row, r) === 0) continue;
      if (
        best === 0 ||
        (per[r] as number) * rooms.cellCount(row, best) >
          (per[best] as number) * rooms.cellCount(row, r)
      )
        best = r;
      if (
        rooms.cellCount(row, r) < this.#roomMax &&
        (open === 0 ||
          (per[r] as number) * rooms.cellCount(row, open) >
            (per[open] as number) * rooms.cellCount(row, r))
      )
        open = r;
    }
    if (best === 0) return;
    // a room at its size cap is not widened further: a separate room of its kind is dug beside it
    // (M2-DIG). While that block is being dug (marked faces left) the most crowded room under the
    // cap is widened meanwhile, and the colony waits only when every room is at the cap (numbers
    // file 17.6 S3). Where no block fits, the room under the cap is widened instead, and when
    // every room is at the cap the crowded one after all.
    if (rooms.cellCount(row, best) >= this.#roomMax) {
      if ((this.#pending[row] as number) > 0) {
        if (open === 0) return;
      } else if (this.#markBlock(row, rooms.dominantTag(row, best), best)) return;
      if (open !== 0) best = open;
    }
    if (this.#markBoundary(row, best, rooms.dominantTag(row, best)) > 0) return;
    if ((this.#pending[row] as number) > 0) return; // a block is being dug: the fall-through waits
    // S8 (numbers file 18.4): the chosen room is boxed in (the gap to a neighbour room, a ceiling
    // span, the water table): try the other rooms under the cap in crowding order, then a block
    // beside each tagged room, and stop at the first that marks a cell
    const tried = this.#tried;
    tried.fill(0, 0, count + 1);
    tried[best] = 1;
    for (;;) {
      let next = 0;
      for (let r = 1; r <= count; r++) {
        if (
          tried[r] === 1 ||
          rooms.dominantTag(row, r) === 0 ||
          rooms.cellCount(row, r) >= this.#roomMax
        )
          continue;
        if (
          next === 0 ||
          (per[r] as number) * rooms.cellCount(row, next) >
            (per[next] as number) * rooms.cellCount(row, r)
        )
          next = r;
      }
      if (next === 0) break;
      tried[next] = 1;
      if (this.#markBoundary(row, next, rooms.dominantTag(row, next)) > 0) return;
    }
    this.#markBlockAny(row, rooms.dominantTag(row, best));
  }

  /** Mark up to `autoMarkCellsPerWindow` cells around room `room`, bottom row first; returns how many. */
  #markBoundary(row: number, room: number, tag: number): number {
    const { nests, nav } = this.#o;
    const rooms = nav.rooms;
    const soil = nests.soil;
    const x0 = rooms.minX(row, room) - 1;
    const x1 = rooms.maxX(row, room) + 1;
    const y0 = rooms.minY(row, room) - 1;
    const y1 = rooms.maxY(row, room) + 1;
    const w = soil.width(row);
    const d = soil.depth(row);
    let left = this.#autoPerWindow;
    for (let cy = y1 < d - 3 ? y1 : d - 3; cy >= y0 && cy >= 1 && left > 0; cy--) {
      for (let cx = x0 < 1 ? 1 : x0; cx <= x1 && cx < w - 1 && left > 0; cx++) {
        if (
          rooms.roomAt(row, cx, cy - 1) !== room &&
          rooms.roomAt(row, cx, cy + 1) !== room &&
          rooms.roomAt(row, cx - 1, cy) !== room &&
          rooms.roomAt(row, cx + 1, cy) !== room
        )
          continue;
        if (this.#nearOtherRoom(row, room, cx, cy)) continue;
        if (this.#markable(row, cx, cy, tag)) left--;
      }
    }
    return this.#autoPerWindow - left;
  }

  /** An air cell of a room other than `room` lies within `autoRoomGapCm` of the cell (the rooms would merge). */
  #nearOtherRoom(row: number, room: number, cx: number, cy: number): boolean {
    const rooms = this.#o.nav.rooms;
    const g = this.#roomGap;
    for (let y = cy - g; y <= cy + g; y++)
      for (let x = cx - g; x <= cx + g; x++) {
        const r = rooms.roomAt(row, x, y);
        if (r !== 0 && r !== room) return true;
      }
    return false;
  }

  /** Mark one solid cell for the colony if it is diggable, dry, and keeps its ceiling inside the span. */
  #markable(row: number, cx: number, cy: number, tag: number): boolean {
    const soil = this.#o.nests.soil;
    const at = (cy + HEAD) * soil.stride + cx;
    const b = soil.soil(row)[at] as number;
    const m = soil.mark(row)[at] as number;
    if (b === 0 || (b & 15) === 0 || (m & (MARK_DIG | MARK_FILL)) !== 0) return false;
    if (this.#o.rt.materials.diggable[b >> 4] !== 1) return false;
    const gw = this.#o.nests.groundwaterY[row] as number;
    if (gw > 0 && (cy + 1) * 256 >= gw) return false;
    if (this.#overspan(row, cx, cy)) return false;
    soil.setMark(row, cx, cy, (tag << 4) | MARK_DIG | MARK_AUTO);
    return true;
  }

  /**
   * The moisture class a ceiling cell `(cx, ceilY)` of nest row `row` would have in a rain of
   * intensity 1, used whatever the weather (numbers file 14.1): WET within `rainWetDepthCells` of
   * the ground, within the rain path length of an open entrance (`SoilMoisture`'s metric: EXIT cost
   * of the air cell below at most 2 per wet cell; a cell not yet open takes its cheapest open
   * neighbour plus one step), or at or below the water table a rain raises; else the base class.
   */
  #planned(row: number, cx: number, ceilY: number): number {
    if (ceilY < this.#wetDepth) return Moisture.WET;
    const gw = this.#gwWetPu;
    if (gw > 0 && ceilY * 256 >= gw) return Moisture.WET;
    const { nests, nav } = this.#o;
    const limit = 2 * this.#wetDepth;
    const f = nav.fields;
    const ay = ceilY + 1;
    let cost = f.cost(row, F_EXIT, cx, ay);
    if (cost === UNREACHABLE) {
      const w = nests.soil.width(row);
      const d = nests.soil.depth(row);
      if (cx > 0) cost = Math.min(cost, f.cost(row, F_EXIT, cx - 1, ay) + 2);
      if (cx + 1 < w) cost = Math.min(cost, f.cost(row, F_EXIT, cx + 1, ay) + 2);
      if (ay + 1 < d) cost = Math.min(cost, f.cost(row, F_EXIT, cx, ay + 1) + 2);
    }
    return cost <= limit ? Moisture.WET : this.#baseClass;
  }

  /** The span of the material `above` at the planned class of the ceiling cell, in cells. */
  #plannedSpan(row: number, cx: number, ceilY: number, above: number): number {
    const m = this.#o.rt.materials;
    const cls = this.#planned(row, cx, ceilY);
    const mat = above >> 4;
    return cls === Moisture.DRY
      ? (m.spanDryCells[mat] as number)
      : cls === Moisture.MOIST
        ? (m.spanMoistCells[mat] as number)
        : (m.spanWetCells[mat] as number);
  }

  /**
   * True when opening `(cx, cy)` would give the ceiling run of row `cy - 1` over it a length above
   * its planned span: the smallest span of its cells at their planned class times the species
   * `ceilingSpanRatio` (cells already open or marked count as open). With `aboveMarked`, a ceiling
   * cell that is itself marked for digging counts as open too, and the run ends after it: a block's
   * tunnel row meets the block's own cells.
   */
  #overspan(row: number, cx: number, cy: number, aboveMarked = false): boolean {
    const soil = this.#o.nests.soil;
    const plane = soil.soil(row);
    const mark = soil.mark(row);
    const stride = soil.stride;
    const w = soil.width(row);
    const m = this.#o.rt.materials;
    if (cy < 1) return false; // the ground skin never falls
    let len = 0;
    let span = 255;
    for (let dir = -1; dir <= 1; dir += 2) {
      for (let x = dir === -1 ? cx : cx + 1; x >= 0 && x < w; x += dir) {
        const here = (cy + HEAD) * stride + x;
        const open = plane[here] === 0 || ((mark[here] as number) & MARK_DIG) !== 0 || x === cx;
        const above = plane[here - stride] as number;
        if (!open || above === 0 || (above & 15) === 0 || m.anchor[above >> 4] === 1) break;
        len++;
        const sp = this.#plannedSpan(row, x, cy - 1, above);
        if (sp < span) span = sp;
        // the first block cell counts in the run, then it ends (numbers file 20.3, S10c)
        if (aboveMarked && ((mark[here - stride] as number) & MARK_DIG) !== 0) break;
      }
    }
    return len > (span * this.#ratioQ8) >> 8;
  }

  /**
   * The widest block of `width` cells at column `bx`, air row `by` whose ceiling run stays inside
   * its planned span (at least 1): a block whose ceiling would be rain-wet is narrowed (the 6 wide
   * block of topsoil becomes 4 wide, numbers file 14.1).
   */
  #blockWidth(row: number, bx: number, by: number, width: number): number {
    const soil = this.#o.nests.soil;
    const m = this.#o.rt.materials;
    let span = 255;
    for (let x = bx; x < bx + width; x++) {
      const above = soil.getSoil(row, x, by - 1);
      if ((above & 15) === 0 || m.anchor[above >> 4] === 1) continue;
      const sp = this.#plannedSpan(row, x, by - 1, above);
      if (sp < span) span = sp;
    }
    const cap = (span * this.#ratioQ8) >> 8;
    return cap >= width ? width : cap < 1 ? 1 : cap;
  }

  /**
   * The block of a missing kind: beside the QUEEN room, or when nothing fits there (roots, stones,
   * another block in the way) beside the other tagged rooms by their path distance to the QUEEN
   * room (the QUEEN field; ties the lowest id; numbers file 17.6 S5). Room ids are renumbered
   * whenever the rooms are rebuilt, so the id order is not a stable choice.
   */
  #markBlockAny(row: number, tag: number): boolean {
    if (this.#markBlock(row, tag)) return true;
    const rooms = this.#o.nav.rooms;
    const n = rooms.count(row);
    const dist = this.#roomDist;
    const queen = this.#o.nav.fields.data(row, Field.QUEEN);
    const list = rooms.cellList(row);
    const stride = this.#o.nests.soil.stride;
    for (let r = 1; r <= n; r++) {
      let best = UNREACHABLE;
      const from = rooms.listStart(row, r);
      for (let k = from, e = from + rooms.cellCount(row, r); k < e; k++) {
        const cell = list[k] as number;
        const v = queen[((cell >> 16) + HEAD) * stride + (cell & 0xffff)] as number;
        if (v < best) best = v;
      }
      dist[r] = best;
    }
    let lastD = -1;
    let lastR = 0;
    for (;;) {
      let bd = UNREACHABLE + 1;
      let br = 0;
      for (let r = 1; r <= n; r++) {
        if (rooms.dominantTag(row, r) === 0) continue;
        const d = dist[r] as number;
        if (d < lastD || (d === lastD && r <= lastR) || d >= bd) continue;
        bd = d;
        br = r;
      }
      if (br === 0) return false;
      if (this.#markBlock(row, tag, br)) return true;
      lastD = bd;
      lastR = br;
    }
  }

  /** Lowest air row of `room` in column `cx` (-1 when the room has no cell there). */
  #roomBottom(row: number, room: number, cx: number): number {
    const rooms = this.#o.nav.rooms;
    for (let y = rooms.maxY(row, room); y >= rooms.minY(row, room); y--)
      if (rooms.roomAt(row, cx, y) === room) return y;
    return -1;
  }

  /** Outermost cell of `room` on row `cy`: the rightmost x when `right`, else the leftmost (-1: none). */
  #roomSide(row: number, room: number, cy: number, right: boolean): number {
    const rooms = this.#o.nav.rooms;
    if (right) {
      for (let x = rooms.maxX(row, room); x >= rooms.minX(row, room); x--)
        if (rooms.roomAt(row, x, cy) === room) return x;
    } else {
      for (let x = rooms.minX(row, room); x <= rooms.maxX(row, room); x++)
        if (rooms.roomAt(row, x, cy) === room) return x;
    }
    return -1;
  }

  /**
   * A block of `w x h` cells beside room `anchor` (0: the QUEEN room), joined by a tunnel of general
   * tag starting at the edge of that room: the block of a missing room kind, or the new room of a
   * kind whose room reached `autoRoomMaxCells`. The tunnel and the block must be diggable and
   * reach air of the anchor room, or nothing is marked (M2-DIG).
   */
  #markBlock(row: number, tag: number, anchor = 0): boolean {
    const { nests, nav } = this.#o;
    const rooms = nav.rooms;
    const soil = nests.soil;
    let queen = anchor;
    for (let r = 1; r <= rooms.count(row) && queen === 0; r++)
      if (rooms.dominantTag(row, r) === ZoneKind.QUEEN) queen = r;
    if (queen === 0) return false;
    const w = soil.width(row);
    const d = soil.depth(row);
    const bwFull = this.#blockW;
    const bh = this.#blockH;
    const gap = this.#autoTunnel;
    const diggable = this.#o.rt.materials.diggable;
    // directions in a fixed order: below, right, left; along the room's edge the block slides a
    // few cells when the first spot is blocked (a root, a stone, a wall too thin to build on)
    for (let dir = 0; dir < 3; dir++) {
      for (let si = 0; si < BLOCK_SHIFTS.length; si++) {
        const shift = BLOCK_SHIFTS[si] as number;
        // a side tunnel is shortened to the planned span of its ceiling (numbers file 15.3 R1)
        let gapSide = gap;
        const ty = rooms.minY(row, queen) + (bh >> 1) + (dir === 0 ? 0 : shift);
        if (ty > rooms.maxY(row, queen)) continue;
        // where the tunnel leaves the room: the room's own edge, not its bounding box
        const probe = rooms.minX(row, queen) + (bwFull >> 1) + shift;
        const edge =
          dir === 0
            ? probe > rooms.maxX(row, queen)
              ? -1
              : this.#roomBottom(row, queen, probe)
            : this.#roomSide(row, queen, ty, dir === 1);
        if (edge < 0) continue;
        if (dir !== 0) {
          const tx0 = dir === 1 ? edge + 1 : edge - gap;
          let spanMin = 255;
          if (ty >= 2 && tx0 >= 0 && tx0 + gap <= w)
            for (let x = tx0; x < tx0 + gap; x++) {
              const above = soil.getSoil(row, x, ty - 1);
              if (above === 0 || (above & 15) === 0 || diggable[above >> 4] !== 1) continue;
              const sp = this.#plannedSpan(row, x, ty - 1, above);
              if (sp < spanMin) spanMin = sp;
            }
          const cap = (spanMin * this.#ratioQ8) >> 8;
          // one cell short of the span: the first block cell opens the tunnel's ceiling run by one (S10d)
          gapSide = Math.min(gap, Math.max(1, cap - 1));
        }
        let bx = probe - (bwFull >> 1);
        let by = edge + 1 + gap;
        if (dir === 1) {
          bx = edge + 1 + gapSide;
          by = ty - (bh >> 1);
        } else if (dir === 2) {
          bx = edge - gapSide - bwFull;
          by = ty - (bh >> 1);
        }
        if (bx < 1 || by < 2 || bx + bwFull >= w || by + bh >= d - 1) continue;
        // narrowed at its right end; a block on the left keeps its edge at the tunnel
        const bw = this.#blockWidth(row, bx, by, bwFull);
        if (dir === 2) bx += bwFull - bw;
        if (bx < 1 || by < 2 || bx + bw >= w || by + bh >= d - 1) continue;
        // a block narrowed below the smallest room (3 wide, 16 cells) would never become one
        if (bw < this.#roomMinW || bw * bh < this.#roomMinCells) continue;
        const gw = nests.groundwaterY[row] as number;
        if (gw > 0 && (by + bh) * 256 >= gw) continue;
        let ok = true;
        for (let y = by; y < by + bh && ok; y++)
          for (let x = bx; x < bx + bw && ok; x++) {
            const b = soil.getSoil(row, x, y);
            if (b === 0 || diggable[b >> 4] !== 1) ok = false;
          }
        for (let x = bx; x < bx + bw && ok; x++) if (this.#overspan(row, x, by)) ok = false;
        if (!ok) continue;
        // the tunnel: from the edge of the queen room to the block, general tag
        const g2 = dir === 0 ? gap : gapSide;
        const tx = dir === 0 ? bx + (bw >> 1) : dir === 1 ? bx - g2 : bx + bw;
        const tyy = dir === 0 ? by - gap : ty;
        // a ROOT, stone or other undiggable cell in the tunnel makes the block unreachable: the
        // colony would mark it and wait for a digger that can never get there (M2-DIG)
        for (let k = 0; k < g2 && ok; k++) {
          const b = soil.getSoil(row, dir === 0 ? tx : tx + k, dir === 0 ? tyy + k : tyy);
          if (b !== 0 && (b & 15) !== 0 && diggable[b >> 4] !== 1) ok = false;
        }
        // the tunnel meets air of the room it leaves (a block is never marked beside a wall it cannot reach)
        if (
          soil.getSoil(
            row,
            dir === 0 ? tx : dir === 1 ? tx - 1 : tx + g2,
            dir === 0 ? tyy - 1 : tyy,
          ) !== 0
        )
          ok = false;
        if (!ok) continue;
        const undo = this.#undo;
        let u = 0;
        for (let y = by; y < by + bh; y++)
          for (let x = bx; x < bx + bw; x++) {
            undo[u++] = soil.getMark(row, x, y);
            soil.setMark(row, x, y, (tag << 4) | MARK_DIG | MARK_AUTO);
          }
        const u0 = u;
        for (let k = 0; k < g2; k++) {
          const x = dir === 0 ? tx : tx + k;
          const y = dir === 0 ? tyy + k : tyy;
          const b = soil.getSoil(row, x, y);
          undo[u++] = soil.getMark(row, x, y);
          if (b !== 0 && (b & 15) !== 0 && diggable[b >> 4] === 1)
            soil.setMark(row, x, y, MARK_DIG | MARK_AUTO);
        }
        if (dir !== 0) {
          // every tunnel cell the colony marks keeps its ceiling inside the span, the block counted
          let fits = true;
          for (let k = 0; k < g2 && fits; k++) {
            const x = tx + k;
            if ((soil.getMark(row, x, tyy) & MARK_AUTO) !== 0 && soil.getSoil(row, x, tyy) !== 0)
              if (this.#overspan(row, x, tyy, true)) fits = false;
          }
          if (!fits) {
            let r = 0;
            for (let y = by; y < by + bh; y++)
              for (let x = bx; x < bx + bw; x++) soil.setMark(row, x, y, undo[r++] as number);
            for (let k = 0; k < g2; k++) soil.setMark(row, tx + k, tyy, undo[u0 + k] as number);
            continue;
          }
        }
        return true;
      }
    }
    return false;
  }

  // ---- the task ----

  #handler(): TaskHandler {
    return {
      task: TaskId.DIG,
      enter: (i) => this.#o.walker.walk(i),
      leave: (i) => {
        this.release(i);
        this.#o.walker.walk(i);
      },
      decide: (i, dt, id, ctx) => this.#decide(i, dt, id, ctx),
      interact: (i, ctx) => this.#interact(i, ctx),
      visual: () => WorkerVisual.DIG,
    };
  }

  #decide(i: number, dt: number, id: number, ctx: TickContext): void {
    const c = this.#c;
    const { nests, walker, nav } = this.#o;
    const st = c.taskState[i] as number;
    const layer = c.layer[i] as number;
    if (st === DigState.DUMP || st === DigState.RETURN) {
      if (layer !== 0) {
        // not on the surface any more (a stray crossing): start again from inside
        c.taskState[i] = DigState.TO_FACE;
        return;
      }
      const hx = c.homeX[i] as number;
      const hy = c.homeY[i] as number;
      if (st === DigState.DUMP) {
        const t = c.taskTarget[i] as number;
        const ox = (t >> OFFSET_BITS) - this.#moundRadiusPu;
        const oy = (t & OFFSET_MASK) - this.#moundRadiusPu;
        walker.steer(i, dt, id, ctx, hx + ox, hy + oy);
      } else walker.steer(i, dt, id, ctx, hx, hy);
      return;
    }
    const row = nests.nestOfLayer(layer);
    if (row < 0) {
      // on the surface in a nest state: walk back to the entrance
      c.taskState[i] = DigState.RETURN;
      return;
    }
    if (st === DigState.EXCAVATE) {
      const target = (c.taskTarget[i] as number) - 1;
      if (!this.#excavatable(row, target)) {
        c.taskState[i] = DigState.TO_FACE;
        c.taskTimer[i] = 0;
        c.taskTarget[i] = 0;
        walker.walk(i);
        return;
      }
      const t = (c.taskTimer[i] as number) + dt;
      c.taskTimer[i] = t > 65_535 ? 65_535 : t;
      return;
    }
    if (st === DigState.FILL) {
      const t = (c.taskTimer[i] as number) + dt;
      c.taskTimer[i] = t > 65_535 ? 65_535 : t;
      return;
    }
    if (st === DigState.CARRY_OUT) {
      const cx = (c.posX[i] as number) >> 8;
      const cy = (c.posY[i] as number) >> 8;
      const reach =
        nests.openEntrances(row) > 0 &&
        cx >= 0 &&
        cy >= 0 &&
        cx < nests.soil.width(row) &&
        cy < nests.soil.depth(row) &&
        nav.fields.cost(row, F_EXIT, cx, cy) !== UNREACHABLE;
      if (!reach) {
        // sealed in, or this part of the nest has no way out: the grain is stashed in the
        // nearest entrance's accumulator (no grain is lost; a fill or a later dump uses it)
        this.#stash(i, row, cx);
        return;
      }
      walker.steerTo(
        i,
        dt,
        id,
        ctx,
        nav,
        row,
        F_EXIT,
        nests.portalX[row] as number,
        nests.portalY[row] as number,
      );
      return;
    }
    // TO_FACE
    if (c.carriedType[i] === SOIL) {
      c.taskState[i] = DigState.CARRY_OUT;
      walker.walk(i);
      return;
    }
    const cx = (c.posX[i] as number) >> 8;
    const cy = (c.posY[i] as number) >> 8;
    const soil = nests.soil;
    if (cx < 0 || cy < 0 || cx >= soil.width(row) || cy >= soil.depth(row)) {
      walker.steer(i, dt, id, ctx, 0, 0);
      return;
    }
    const cost = nav.fields.cost(row, F_DIG, cx, cy);
    if (cost === UNREACHABLE) {
      // nothing marked that she can reach from here (another part of the nest, or no work): mill
      // about, then give the task up; the allocation may take her back when there is work
      const t = (c.taskTimer[i] as number) + dt;
      c.taskTimer[i] = t > 65_535 ? 65_535 : t;
      if (t >= UNREACHABLE_QUIT_TICKS)
        this.#o.registry.setTask(i, TaskId.IDLE, IdleState.REST, ctx);
      else walker.steer(i, dt, id, ctx, 0, 0);
      return;
    }
    if (cost === 0) {
      this.#arrive(i, row, cx, cy);
      return;
    }
    walker.steerTo(i, dt, id, ctx, nav, row, F_DIG, -256, -256);
  }

  /** At a seed of the DIG field: fill the cell, or start on the first marked neighbour (N, W, E, S). */
  #arrive(i: number, row: number, cx: number, cy: number): void {
    const c = this.#c;
    const soil = this.#o.nests.soil;
    const plane = soil.soil(row);
    const mark = soil.mark(row);
    const stride = soil.stride;
    const at = (cy + HEAD) * stride + cx;
    const walker = this.#o.walker;
    if (plane[at] === 0 && ((mark[at] as number) & MARK_FILL) !== 0) {
      c.taskState[i] = DigState.FILL;
      c.taskTimer[i] = 0;
      walker.stand(i);
      return;
    }
    const w = soil.width(row);
    const d = soil.depth(row);
    for (let k = 0; k < 4; k++) {
      const nx = k === 1 ? cx - 1 : k === 2 ? cx + 1 : cx;
      const ny = k === 0 ? cy - 1 : k === 3 ? cy + 1 : cy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= d) continue;
      const na = (ny + HEAD) * stride + nx;
      if (this.#excavatable(row, na)) {
        c.taskState[i] = DigState.EXCAVATE;
        c.taskTarget[i] = na + 1;
        c.taskTimer[i] = 0;
        walker.stand(i);
        return;
      }
    }
  }

  /** Put the carried grain on the accumulator of the entrance nearest to column `cx`; keep it when there is none. */
  #stash(i: number, row: number, cx: number): void {
    const c = this.#c;
    const world = this.#o.nests.world;
    const e = this.#entranceNear(row, cx);
    if (e === NO_ENTRANCE) {
      this.#o.walker.stand(i); // nowhere to put it (no entrance at all): hold it
      return;
    }
    world.entranceMound[e] = (world.entranceMound[e] as number) + 1;
    c.carriedType[i] = Carried.NONE;
    c.carriedAmount[i] = 0;
    c.taskState[i] = DigState.TO_FACE;
    c.taskTimer[i] = 0;
    this.#o.walker.walk(i);
  }

  /** Plane index `at` is solid, marked for digging, diggable and still holds grains. */
  #excavatable(row: number, at: number): boolean {
    if (at < 0) return false;
    const soil = this.#o.nests.soil;
    const b = soil.soil(row)[at] as number;
    return (
      b !== 0 &&
      (b & 15) !== 0 &&
      ((soil.mark(row)[at] as number) & MARK_DIG) !== 0 &&
      this.#o.rt.materials.diggable[b >> 4] === 1 &&
      (this.#o.rt.materials.grainDigTicks[b >> 4] as number) > 0
    );
  }

  #interact(i: number, ctx: TickContext): void {
    const c = this.#c;
    const { nests, walker } = this.#o;
    const st = c.taskState[i] as number;
    if (st === DigState.EXCAVATE) {
      const row = nests.nestOfLayer(c.layer[i] as number);
      if (row < 0) return;
      const at = (c.taskTarget[i] as number) - 1;
      if (!this.#excavatable(row, at)) return;
      if ((c.taskTimer[i] as number) >= this.#digTicks(row, at, i)) this.#takeGrain(i, row, at);
    } else if (st === DigState.FILL) {
      const row = nests.nestOfLayer(c.layer[i] as number);
      if (row < 0) return;
      if ((c.taskTimer[i] as number) >= this.#fillTicks) this.#completeFill(i, row);
    } else if (st === DigState.CARRY_OUT) {
      const row = nests.nestOfLayer(c.layer[i] as number);
      if (
        row >= 0 &&
        nests.nearPortal(row, c.posX[i] as number, c.posY[i] as number, this.#o.entranceRadiusPu) &&
        nests.crossToSurface(row, c, i)
      ) {
        c.taskState[i] = DigState.DUMP;
        c.taskTimer[i] = 0;
        randTo(ctx.seed, this.#key, ctx.tick, this.#o.ants.idOf(i), 0);
        const u = randCell[0] as number;
        const r = this.#moundRadiusPu;
        const ox = Math.floor(((u & 0xffff) * (2 * r + 1)) / 65_536);
        const oy = Math.floor(((u >>> 16) * (2 * r + 1)) / 65_536);
        c.taskTarget[i] = (ox << OFFSET_BITS) | oy;
        walker.walk(i);
      }
    } else if (st === DigState.DUMP) {
      if (c.layer[i] !== 0) return;
      const t = c.taskTarget[i] as number;
      const dx = (c.homeX[i] as number) + ((t >> OFFSET_BITS) - this.#moundRadiusPu);
      const dy = (c.homeY[i] as number) + ((t & OFFSET_MASK) - this.#moundRadiusPu);
      if (dx * dx + dy * dy > DUMP_ARRIVE_PU * DUMP_ARRIVE_PU) return;
      this.#drop(i);
    } else if (st === DigState.RETURN) {
      const hx = c.homeX[i] as number;
      const hy = c.homeY[i] as number;
      const r = this.#o.entranceRadiusPu;
      if (c.layer[i] !== 0 || hx * hx + hy * hy > r * r) return;
      const row = this.#nestOf(i);
      if (row >= 0 && nests.crossToNest(row, c, i, r)) {
        c.taskState[i] = DigState.TO_FACE;
        c.taskTimer[i] = 0;
        c.taskTarget[i] = 0;
        walker.walk(i);
      }
    }
  }

  #nestOf(i: number): number {
    const c = this.#c;
    const { nests } = this.#o;
    let row = c.nest[i] as number;
    if (row === 255 || row >= nests.count) row = nests.nestOfColony(c.colony[i] as number);
    return row;
  }

  /** Ticks one worker needs for a grain of the cell at plane index `at` (ADR-006 section 7.1). */
  #digTicks(row: number, at: number, i: number): number {
    const size = this.#c.size[i] as number;
    let rate = size === 0 ? 256 : Math.floor((size * 256) / this.#refSize);
    if (rate < this.#sizeMinQ8) rate = this.#sizeMinQ8;
    else if (rate > this.#sizeMaxQ8) rate = this.#sizeMaxQ8;
    return this.#grainTicks(row, at, rate);
  }

  #grainTicks(row: number, at: number, rate: number): number {
    const soil = this.#o.nests.soil;
    const m = this.#o.rt.materials;
    const b = soil.soil(row)[at] as number;
    const mat = b >> 4;
    const stride = soil.stride;
    const cy = ((at / stride) | 0) - HEAD;
    const cx = at - (cy + HEAD) * stride;
    const cls = this.#o.moisture.at(row, cx, cy);
    const ticks = Math.floor(
      ((m.grainDigTicks[mat] as number) * (m.digFactorQ8[mat * 3 + cls] as number)) / rate,
    );
    return ticks < 1 ? 1 : ticks;
  }

  /** One grain leaves the cell at plane index `at`; the worker carries it. */
  #takeGrain(i: number, row: number, at: number): void {
    const c = this.#c;
    const { nests } = this.#o;
    const soil = nests.soil;
    const stride = soil.stride;
    const cy = ((at / stride) | 0) - HEAD;
    const cx = at - (cy + HEAD) * stride;
    const b = soil.soil(row)[at] as number;
    const grains = (b & 15) - 1;
    if (grains === 0) {
      const tag = (soil.mark(row)[at] as number) >> 4;
      soil.setSoil(row, cx, cy, 0);
      soil.setMark(row, cx, cy, tag << 4);
      nests.cellsDug[row] = (nests.cellsDug[row] as number) + 1;
      this.cellsOpened++;
      if (cy === 0) this.#opened(row, cx);
    } else soil.setSoil(row, cx, cy, (b & 0xf0) | grains);
    c.carriedType[i] = SOIL;
    c.carriedAmount[i] = 0;
    c.taskState[i] = DigState.CARRY_OUT;
    c.taskTimer[i] = 0;
    c.taskTarget[i] = 0;
    this.#o.walker.walk(i);
  }

  /** The surface drop: the grain joins the mound of the entrance the digger came out of. */
  #drop(i: number): void {
    const c = this.#c;
    const { nests } = this.#o;
    const row = this.#nestOf(i);
    c.carriedType[i] = Carried.NONE;
    c.carriedAmount[i] = 0;
    c.taskState[i] = DigState.RETURN;
    c.taskTimer[i] = 0;
    c.taskTarget[i] = 0;
    if (row < 0) return;
    // the entrance the home vector points at; else the nearest one of the nest
    const ex = (c.posX[i] as number) + (c.homeX[i] as number);
    const ey = (c.posY[i] as number) + (c.homeY[i] as number);
    const world = nests.world;
    const base = row * MAX_ENTRANCES_PER_NEST;
    let best = NO_ENTRANCE;
    let bestD = 0;
    for (let k = 0; k < MAX_ENTRANCES_PER_NEST; k++) {
      const e = nests.entranceList[base + k] as number;
      if (e === NO_ENTRANCE) continue;
      const dx = (world.entranceX[e] as number) - ex;
      const dy = (world.entranceY[e] as number) - ey;
      const dd = dx * dx + dy * dy;
      if (best === NO_ENTRANCE || dd < bestD) {
        best = e;
        bestD = dd;
      }
    }
    if (best !== NO_ENTRANCE) this.#dumpGrain(best);
  }

  /**
   * Finish a fill: the cell under the worker becomes eight grains of LOOSE, paid from the load, the
   * entrance's accumulator and, if short, the mound's cells. With too little soil the worker keeps
   * waiting (its timer restarts). The worker is moved to a free neighbour cell; whatever else stands
   * in the cell is buried.
   */
  #completeFill(i: number, row: number): void {
    const c = this.#c;
    const { nests, walker } = this.#o;
    const soil = nests.soil;
    const cx = (c.posX[i] as number) >> 8;
    const cy = (c.posY[i] as number) >> 8;
    const at = (cy + HEAD) * soil.stride + cx;
    const plane = soil.soil(row);
    const mark = soil.mark(row);
    if (plane[at] !== 0 || ((mark[at] as number) & MARK_FILL) === 0) {
      c.taskState[i] = DigState.TO_FACE; // somebody else filled it
      c.taskTimer[i] = 0;
      walker.walk(i);
      return;
    }
    const world = nests.world;
    const e = this.#entranceNear(row, cx);
    let need = CELL_GRAINS;
    const carried = c.carriedType[i] === SOIL ? 1 : 0;
    if (e !== NO_ENTRANCE) {
      while ((world.entranceMound[e] as number) + carried < need && this.#dismantleMound(e)) {
        /* grains move from the mound's cells to its accumulator */
      }
    }
    const pool = (e === NO_ENTRANCE ? 0 : (world.entranceMound[e] as number)) + carried;
    if (pool < need) {
      c.taskTimer[i] = 0; // not enough soil: keep waiting
      return;
    }
    if (carried === 1) {
      c.carriedType[i] = Carried.NONE;
      need--;
    }
    world.entranceMound[e] = (world.entranceMound[e] as number) - need;
    // step aside first: the cell is solid from now on
    this.#stepOut(i, row, cx, cy);
    soil.setSoil(row, cx, cy, soilByte(Material.LOOSE, CELL_GRAINS));
    soil.setMark(row, cx, cy, 0);
    this.fillsDone++;
    if (cy <= 1) syncEntranceFlags(nests, row);
    this.#o.collapse.buryOccupants(row);
    // a worker that left by the entrance walks back on the surface (RETURN, set by `#stepOut`)
    if (c.layer[i] !== 0) c.taskState[i] = DigState.TO_FACE;
    c.taskTimer[i] = 0;
    c.taskTarget[i] = 0;
    walker.walk(i);
  }

  /**
   * Move worker `i` out of the cell `(cx, cy)` that is about to be filled: to the centre of an air
   * neighbour (N, E, S, W, then the diagonals); a worker in a shaft cell with none leaves by the
   * entrance (it is still open) onto the surface.
   */
  #stepOut(i: number, row: number, cx: number, cy: number): void {
    const { nests } = this.#o;
    const soil = nests.soil;
    const c = this.#c;
    for (let k = 0; k < 8; k++) {
      const dx = k === 1 || k === 4 || k === 5 ? 1 : k === 3 || k === 6 || k === 7 ? -1 : 0;
      const dy = k === 0 || k === 4 || k === 7 ? -1 : k === 2 || k === 5 || k === 6 ? 1 : 0;
      if (soil.passable(row, cx + dx, cy + dy)) {
        c.posX[i] = (cx + dx) * 256 + 128;
        c.posY[i] = (cy + dy) * 256 + 128;
        return;
      }
    }
    if (cy === 0 && nests.crossToSurface(row, c, i)) c.taskState[i] = DigState.RETURN;
  }
}
