/**
 * Collapse (ADR-006 section 9.1). At a trigger (a rain start and every rain check, a vibration
 * event) every ceiling run wider than its material span at the cell's moisture class loses its
 * middle cells: a ceiling run is a maximal horizontal run of air cells whose cell above is a
 * diggable solid (ROOT, STONE, WOOD and BEDROCK anchor and split runs); its span is the smallest
 * span of its ceiling cells times the species ratio; the ceiling cells farther than half the span
 * from both ends fall. A fallen cell becomes AIR and its grains land as one LOOSE cell in the
 * lowest air cell of its column above the first solid cell below. Cells are processed top row
 * first, then by x, one pass per trigger (cascades show at the next trigger). Ants, queens and
 * brood in a filled cell are buried (`bury`), corpses are removed. The ground skin above row 0
 * never falls. Grains are conserved. A trigger that changes cells flags a topology commit.
 */
import type { NestClimate } from './climate.ts';
import { EntranceFlag, MAX_ENTRANCES_PER_NEST } from './world.ts';
import { NO_ENTRANCE, type NestTable } from './nest.ts';
import type { RuntimeMaterials } from './runtime/materials.ts';
import { MAX_ROOMS_PER_NEST, type RoomMap } from './rooms.ts';
import { GRAINS_PER_CELL, Mark, Material, SOIL_HEADROOM, soilByte } from './soil.ts';
import { Flag, Kind, type AntStore } from './store.ts';
import type { SoilMoisture } from './water.ts';

/** Mark bit 3 (`MARK_AUTO` of dig.ts): a mark set by the colony's own rule. */
const MARK_AUTO = 8;

export interface CollapseOptions {
  nests: NestTable;
  materials: RuntimeMaterials;
  moisture: SoilMoisture;
  /** Species `ceilingSpanRatio`, Q8. */
  ceilingSpanQ8: number;
  /** Span factor of a vibration trigger, Q8 (`tuning.collapse.vibrationSpanQ8`). */
  vibrationSpanQ8: number;
  ants: AntStore;
  /** Kill a living worker, queen or brood item buried by debris (cause BURIED). */
  bury: (i: number) => void;
}

/**
 * Entrance flags follow the ground-row cell: air = open, solid = sealed (ADR-006 section 5).
 * Run after any change of a row-0 cell, before the topology commit (the EXIT seeds read them).
 */
export function syncEntranceFlags(nests: NestTable, row: number): void {
  const w = nests.world;
  const soil = nests.soil;
  const base = row * MAX_ENTRANCES_PER_NEST;
  for (let k = 0; k < MAX_ENTRANCES_PER_NEST; k++) {
    const e = nests.entranceList[base + k] as number;
    if (e === NO_ENTRANCE) continue;
    const open = soil.getSoil(row, w.entranceCellX[e] as number, 0) === 0;
    const f = w.entranceFlags[e] as number;
    w.entranceFlags[e] = open
      ? (f | EntranceFlag.OPEN) & ~EntranceFlag.SEALED
      : (f | EntranceFlag.SEALED) & ~EntranceFlag.OPEN;
  }
}

export class CollapseSystem {
  /** Corpses removed under debris since the start (diagnostic, not state). */
  corpsesBuried = 0;

  readonly #o: CollapseOptions;
  readonly #fall: Int32Array;
  /** Scratch of `refreshUnstable`: one byte per room id. */
  readonly #mark = new Uint8Array(MAX_ROOMS_PER_NEST + 1);

  constructor(o: CollapseOptions) {
    this.#o = o;
    this.#fall = new Int32Array(o.nests.soil.maxW * o.nests.soil.maxD);
  }

  /** Trigger every active nest (rain). Returns the number of cells that fell. */
  triggerAll(tick: number): number {
    let n = 0;
    const nests = this.#o.nests;
    for (let row = 0; row < nests.count; row++)
      if (nests.active[row] === 1) n += this.trigger(row, tick, false);
    return n;
  }

  /** One collapse pass over nest row `row`; `vibration` shortens every span by the data ratio. */
  trigger(row: number, tick: number, vibration = false): number {
    void tick;
    const o = this.#o;
    const nests = o.nests;
    const soil = nests.soil;
    if (!soil.isFilled(row)) return 0;
    const plane = soil.soil(row);
    const stride = soil.stride;
    const w = soil.width(row);
    const d = soil.depth(row);
    const m = o.materials;
    const fall = this.#fall;
    let count = 0;
    // evaluate the whole section first: nothing falls while the runs are measured
    for (let y = 0; y < d - 1; y++) {
      const above = (y + SOIL_HEADROOM) * stride;
      const below = above + stride;
      let x = 0;
      while (x < w) {
        if (!this.#holds(plane, above, below, x, m)) {
          x++;
          continue;
        }
        const start = x;
        let minSpan = 255;
        while (x < w && this.#holds(plane, above, below, x, m)) {
          const mat = (plane[above + x] as number) >> 4;
          const cls = o.moisture.at(row, x, y);
          const span =
            cls === 0
              ? (m.spanDryCells[mat] as number)
              : cls === 1
                ? (m.spanMoistCells[mat] as number)
                : (m.spanWetCells[mat] as number);
          if (span < minSpan) minSpan = span;
          x++;
        }
        const len = x - start;
        let span = (minSpan * o.ceilingSpanQ8) >> 8;
        if (vibration) span = (span * o.vibrationSpanQ8) >> 8;
        if (len <= span) continue;
        for (let k = 0; k < len; k++)
          if (2 * (k + 1) > span && 2 * (len - k) > span) fall[count++] = (y << 16) | (start + k);
      }
    }
    if (count === 0) return 0;
    // top row first, then by x (the scan order); each lands in the lowest air cell of its column
    for (let k = 0; k < count; k++) {
      const cell = fall[k] as number;
      const cx = cell & 0xffff;
      const cy = cell >> 16;
      const at = (cy + SOIL_HEADROOM) * stride + cx;
      const grains = (plane[at] as number) & 15;
      soil.setSoil(row, cx, cy, 0);
      soil.setMark(row, cx, cy, 0);
      let ly = cy + 1;
      while (ly + 1 < d && plane[(ly + 1 + SOIL_HEADROOM) * stride + cx] === 0) ly++;
      soil.setSoil(row, cx, ly, soilByte(Material.LOOSE, grains));
      // the colony digs its debris out again (numbers file 15.3 R2): the landing cell keeps the
      // tag of the air cell it was and is marked DIG | AUTO, unless it is at or below the water
      // table; marked whatever the player has marked, and outside `autoMarkCellsMax`
      const gw = nests.groundwaterY[row] as number;
      const tag = soil.getMark(row, cx, ly) & 0xf0;
      soil.setMark(row, cx, ly, gw > 0 && (ly + 1) * 256 >= gw ? 0 : tag | Mark.DIG | MARK_AUTO);
    }
    nests.collapses[row] = (nests.collapses[row] as number) + 1;
    nests.cellsCollapsed[row] = (nests.cellsCollapsed[row] as number) + count;
    syncEntranceFlags(nests, row);
    this.buryOccupants(row);
    return count;
  }

  /**
   * Set `RoomFlag.UNSTABLE` on every room of `row` that has a ceiling cell which would fall at the
   * moist value (the span rule of `trigger` with the moist class for every cell, no vibration) and
   * clear it on the others. Reads the planes only; run on the environment cadence.
   */
  refreshUnstable(row: number, rooms: RoomMap, climate: NestClimate): void {
    const soil = this.#o.nests.soil;
    const count = rooms.count(row);
    const mark = this.#mark;
    mark.fill(0, 0, count + 1);
    if (soil.isFilled(row) && count > 0) {
      const plane = soil.soil(row);
      const stride = soil.stride;
      const w = soil.width(row);
      const d = soil.depth(row);
      const m = this.#o.materials;
      for (let y = 0; y < d - 1; y++) this.#unstableRow(row, rooms, plane, y, stride, w, m);
    }
    for (let r = 1; r <= count; r++) climate.setUnstable(row, r, mark[r] === 1);
  }

  /**
   * One row of `refreshUnstable`. A method of its own: a loop nest in the middle of a long
   * function is compiled by on-stack replacement for its inner loop only, and every later call
   * then deoptimised on leaving that loop ("exit from OSR'd inner loop").
   */
  #unstableRow(
    row: number,
    rooms: RoomMap,
    plane: Uint8Array,
    y: number,
    stride: number,
    w: number,
    m: RuntimeMaterials,
  ): void {
    const mark = this.#mark;
    const above = (y + SOIL_HEADROOM) * stride;
    const below = above + stride;
    let x = 0;
    while (x < w) {
      if (!this.#holds(plane, above, below, x, m)) {
        x++;
        continue;
      }
      const start = x;
      let minSpan = 255;
      while (x < w && this.#holds(plane, above, below, x, m)) {
        const span = m.spanMoistCells[(plane[above + x] as number) >> 4] as number;
        if (span < minSpan) minSpan = span;
        x++;
      }
      const len = x - start;
      const span = (minSpan * this.#o.ceilingSpanQ8) >> 8;
      if (len <= span) continue;
      for (let k = 0; k < len; k++) {
        if (2 * (k + 1) <= span || 2 * (len - k) <= span) continue;
        const r = rooms.roomAt(row, start + k, y + 1);
        if (r > 0) mark[r] = 1;
      }
    }
  }

  #holds(plane: Uint8Array, above: number, below: number, x: number, m: RuntimeMaterials): boolean {
    if (plane[below + x] !== 0) return false;
    const b = plane[above + x] as number;
    return (b & 15) !== 0 && m.anchor[b >> 4] === 0 && b >> 4 !== Material.AIR;
  }

  /** Everything alive on the layer whose cell is now solid dies; corpses are removed. */
  buryOccupants(row: number): void {
    const o = this.#o;
    const soil = o.nests.soil;
    const plane = soil.soil(row);
    const layer = o.nests.layer[row] as number;
    const c = o.ants.cols;
    const w = soil.width(row);
    const d = soil.depth(row);
    for (let i = 0, hwm = o.ants.hwm; i < hwm; i++) {
      const f = c.flags[i] as number;
      if ((f & (Flag.ALIVE | Flag.DYING)) !== Flag.ALIVE || c.layer[i] !== layer) continue;
      const cx = (c.posX[i] as number) >> 8;
      const cy = (c.posY[i] as number) >> 8;
      if (cx < 0 || cy < 0 || cx >= w || cy >= d) continue;
      if (plane[(cy + SOIL_HEADROOM) * soil.stride + cx] === 0) continue;
      const k = c.kind[i] as number;
      if (k === Kind.CORPSE) {
        o.ants.kill(i);
        this.corpsesBuried++;
      } else if (k === Kind.WORKER || k === Kind.QUEEN || k === Kind.BROOD) o.bury(i);
    }
  }
}

export { GRAINS_PER_CELL };
