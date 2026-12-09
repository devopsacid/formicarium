/**
 * Rooms, derived from the soil planes (ADR-006 section 10.1). An air cell is *open* when some
 * `roomMinWidthCells` x `roomMinWidthCells` block of air cells contains it; rooms are the
 * 4-connected components of open cells with at least `roomMinCells` cells, numbered 1.. by the
 * first cell in row-major scan (at most `MAX_ROOMS_PER_NEST`; the rest are unlisted, id 0). Every
 * other air cell is tunnel and gets a congestion capacity from its local width (section 6.1).
 *
 * Everything here is derived: a pure function of the planes, rebuilt at each topology commit of
 * the row, never hashed or saved. All buffers are allocated once, at construction, for the
 * soil grid's allocation; `rebuild` allocates nothing. Integer maths only.
 */
import { SOIL_HEADROOM, type SoilGrid } from './soil.ts';

export const MAX_ROOMS_PER_NEST = 64;
const TAGS = 16;
const SLOTS = MAX_ROOMS_PER_NEST + 1; // room 0 is "no room"

export interface RoomOptions {
  /** Side of the air block that makes a cell open (tuning `soil.roomMinWidthCount`). */
  minWidthCells: number;
  /** Cells a component needs to count as a room (tuning `soil.roomMinCellsCount`). */
  minCells: number;
  /** Ants per cm of tunnel width per 4 cm bucket (tuning `tunnel.tunnelAntsPerCmWidthCount`). */
  tunnelAntsPerCmWidth: number;
}

export class RoomMap {
  readonly soil: SoilGrid;
  readonly #opt: RoomOptions;
  /** Per row, by plane index: the room id (u16, 0 = none). */
  readonly #ids: Uint16Array[] = [];
  /** Per row, by plane index: ants a 4 cm bucket holds there before it slows (0 = not a tunnel cell). */
  readonly #cap: Uint8Array[] = [];
  readonly #count: Int32Array;
  // room tables, row * SLOTS + room
  readonly #cells: Int32Array;
  readonly #x0: Int32Array;
  readonly #y0: Int32Array;
  readonly #x1: Int32Array;
  readonly #y1: Int32Array;
  readonly #sumX: Int32Array;
  readonly #sumY: Int32Array;
  readonly #tags: Int32Array;
  readonly #exit: Int32Array;
  /** Per row: the cells of every room in scan order, grouped by room; `#start[row * (SLOTS + 1) + room]`. */
  readonly #list: Int32Array[] = [];
  readonly #start: Int32Array;
  // scratch shared by the rows (one rebuild at a time)
  readonly #a: Uint16Array;
  readonly #b: Uint16Array;
  readonly #c: Uint8Array;
  readonly #queue: Int32Array;
  readonly #seen: Uint8Array;
  readonly #cursor = new Int32Array(SLOTS);

  constructor(soil: SoilGrid, opt: RoomOptions) {
    if (opt.minWidthCells < 1 || opt.minWidthCells > 8)
      throw new Error('roomMinWidth must be 1..8');
    this.soil = soil;
    this.#opt = opt;
    const planeSize = soil.stride * soil.rowsAllocated;
    for (let r = 0; r < soil.rows; r++) {
      this.#ids.push(new Uint16Array(planeSize));
      this.#cap.push(new Uint8Array(planeSize));
      this.#list.push(new Int32Array(soil.maxW * soil.maxD));
    }
    const n = soil.rows * SLOTS;
    this.#count = new Int32Array(soil.rows);
    this.#cells = new Int32Array(n);
    this.#x0 = new Int32Array(n);
    this.#y0 = new Int32Array(n);
    this.#x1 = new Int32Array(n);
    this.#y1 = new Int32Array(n);
    this.#sumX = new Int32Array(n);
    this.#sumY = new Int32Array(n);
    this.#tags = new Int32Array(n * TAGS);
    this.#exit = new Int32Array(n);
    this.#start = new Int32Array(soil.rows * (SLOTS + 1));
    this.#a = new Uint16Array(planeSize);
    this.#b = new Uint16Array(planeSize);
    this.#c = new Uint8Array(planeSize);
    this.#queue = new Int32Array(soil.maxW * soil.maxD);
    this.#seen = new Uint8Array(planeSize);
  }

  // ---- queries ----

  ids(row: number): Uint16Array {
    return this.#ids[row] as Uint16Array;
  }
  tunnelCapacity(row: number): Uint8Array {
    return this.#cap[row] as Uint8Array;
  }
  /** Listed rooms of a row (ids 1..count). */
  count(row: number): number {
    return this.#count[row] as number;
  }
  /** Room id of a cell (0 for tunnel, rock and cells outside the section). */
  roomAt(row: number, cx: number, cy: number): number {
    if (cx < 0 || cy < 0 || cx >= this.soil.width(row) || cy >= this.soil.depth(row)) return 0;
    return (this.#ids[row] as Uint16Array)[(cy + SOIL_HEADROOM) * this.soil.stride + cx] as number;
  }
  cellCount(row: number, room: number): number {
    return this.#cells[row * SLOTS + room] as number;
  }
  minX(row: number, room: number): number {
    return this.#x0[row * SLOTS + room] as number;
  }
  minY(row: number, room: number): number {
    return this.#y0[row * SLOTS + room] as number;
  }
  maxX(row: number, room: number): number {
    return this.#x1[row * SLOTS + room] as number;
  }
  maxY(row: number, room: number): number {
    return this.#y1[row * SLOTS + room] as number;
  }
  /** Mean cell (floored) of a room. */
  centroidX(row: number, room: number): number {
    const i = row * SLOTS + room;
    return Math.floor((this.#sumX[i] as number) / (this.#cells[i] as number));
  }
  centroidY(row: number, room: number): number {
    const i = row * SLOTS + room;
    return Math.floor((this.#sumY[i] as number) / (this.#cells[i] as number));
  }
  /** Mean depth of the cell centres in whole cm, rounded half up (the room's climate depth). */
  depthCm(row: number, room: number): number {
    const i = row * SLOTS + room;
    const n = this.#cells[i] as number;
    return Math.floor(((this.#sumY[i] as number) * 2 + n) / (2 * n));
  }
  /** Cells of a room whose tag is `tag`. */
  tagCount(row: number, room: number, tag: number): number {
    return this.#tags[(row * SLOTS + room) * TAGS + tag] as number;
  }
  /** The most common tag of the room's cells (ties: the lowest tag, so 0 = general first). */
  dominantTag(row: number, room: number): number {
    const b = (row * SLOTS + room) * TAGS;
    let best = 0;
    for (let t = 1; t < TAGS; t++)
      if ((this.#tags[b + t] as number) > (this.#tags[b + best] as number)) best = t;
    return best;
  }
  /** Smallest EXIT field cost over the room's cells (set by the navigation system; 65,535 = none). */
  exitDistance(row: number, room: number): number {
    return this.#exit[row * SLOTS + room] as number;
  }
  /** @internal */
  setExitDistance(row: number, room: number, v: number): void {
    this.#exit[row * SLOTS + room] = v;
  }
  /** The room's cells in scan order as `cy << 16 | cx`: `[listStart, listStart + cellCount)`. */
  cellList(row: number): Int32Array {
    return this.#list[row] as Int32Array;
  }
  listStart(row: number, room: number): number {
    return this.#start[row * (SLOTS + 1) + room] as number;
  }

  /**
   * A point (pu) in a room chosen by the halves of a 32-bit word: the room's bounding box scaled
   * by `lo` and `hi` (M1's formula); when that cell is not in the room, a cell of the room picked
   * uniformly from the same word. For a rectangular room the first draw always hits.
   */
  pointInRoom(row: number, room: number, lo: number, hi: number, out: Int32Array): void {
    const i = row * SLOTS + room;
    const n = this.#cells[i] as number;
    if (n === 0) {
      out[0] = 0;
      out[1] = 0;
      return;
    }
    const x0 = this.#x0[i] as number;
    const y0 = this.#y0[i] as number;
    const px = x0 * 256 + Math.floor((lo * (((this.#x1[i] as number) + 1 - x0) * 256)) / 65_536);
    const py = y0 * 256 + Math.floor((hi * (((this.#y1[i] as number) + 1 - y0) * 256)) / 65_536);
    if (this.roomAt(row, px >> 8, py >> 8) === room) {
      out[0] = px;
      out[1] = py;
      return;
    }
    const cell = (this.#list[row] as Int32Array)[
      (this.#start[row * (SLOTS + 1) + room] as number) + ((hi * 65_536 + lo) % n)
    ] as number;
    out[0] = (cell & 0xffff) * 256 + 128;
    out[1] = (cell >> 16) * 256 + 128;
  }

  // ---- rebuild ----

  /** Rebuild the room ids, the room table and the tunnel capacities of one row from the planes. */
  rebuild(row: number): void {
    const s = this.soil;
    const ids = this.#ids[row] as Uint16Array;
    const cap = this.#cap[row] as Uint8Array;
    ids.fill(0);
    cap.fill(0);
    const base = row * SLOTS;
    this.#count[row] = 0;
    this.#cells.fill(0, base, base + SLOTS);
    this.#tags.fill(0, base * TAGS, (base + SLOTS) * TAGS);
    this.#exit.fill(65_535, base, base + SLOTS);
    this.#start.fill(0, row * (SLOTS + 1), (row + 1) * (SLOTS + 1));
    if (!s.isFilled(row)) return;
    const w = s.width(row);
    const d = s.depth(row);
    const stride = s.stride;
    const soil = s.soil(row);
    const mark = s.mark(row);
    const W = this.#opt.minWidthCells;
    const run = this.#a;
    const blk = this.#b;
    const open = this.#c;
    const at0 = SOIL_HEADROOM * stride;

    // 1. ok[x,y]: a W x W block of air has its top-left cell at (x, y)
    //    run: the length of the air run to the right of (x, y), capped at W
    for (let cy = 0; cy < d; cy++) {
      const rb = at0 + cy * stride;
      let r = 0;
      for (let cx = w - 1; cx >= 0; cx--) {
        r = soil[rb + cx] === 0 ? (r < W ? r + 1 : W) : 0;
        run[rb + cx] = r;
      }
    }
    // blk: vertical run of (run >= W), capped at W; block-ok when it reaches W
    for (let cx = 0; cx < w; cx++) {
      let r = 0;
      for (let cy = d - 1; cy >= 0; cy--) {
        const i = at0 + cy * stride + cx;
        r = (run[i] as number) >= W ? (r < W ? r + 1 : W) : 0;
        blk[i] = r;
      }
    }
    // 2. open[x,y]: some block-ok top-left lies in [x - W + 1, x] x [y - W + 1, y]
    //    horizontal dilation into `run` (distance since the last block-ok in the row), then vertical
    for (let cy = 0; cy < d; cy++) {
      const rb = at0 + cy * stride;
      let since = W; // cells since the last block-ok top-left (>= W: none within reach)
      for (let cx = 0; cx < w; cx++) {
        since = (blk[rb + cx] as number) >= W ? 0 : since < W ? since + 1 : W;
        run[rb + cx] = since < W ? 1 : 0;
      }
    }
    for (let cx = 0; cx < w; cx++) {
      let since = W;
      for (let cy = 0; cy < d; cy++) {
        const i = at0 + cy * stride + cx;
        since = (run[i] as number) !== 0 ? 0 : since < W ? since + 1 : W;
        open[i] = since < W && soil[i] === 0 ? 1 : 0;
      }
    }

    // 3. label the 4-connected components of open cells in scan order
    const seen = this.#seen;
    seen.fill(0);
    const queue = this.#queue;
    const list = this.#list[row] as Int32Array;
    const minCells = this.#opt.minCells;
    let rooms = 0;
    let listed = 0; // cells written to the list so far
    // pass A counts per component; ids are assigned in scan order to the components that qualify
    for (let cy = 0; cy < d; cy++)
      for (let cx = 0; cx < w; cx++) {
        const i0 = at0 + cy * stride + cx;
        if (open[i0] === 0 || seen[i0] !== 0) continue;
        let head = 0;
        let tail = 0;
        queue[tail++] = (cy << 16) | cx;
        seen[i0] = 1;
        while (head < tail) {
          const cell = queue[head++] as number;
          const x = cell & 0xffff;
          const y = cell >> 16;
          const i = at0 + y * stride + x;
          if (x > 0 && open[i - 1] === 1 && seen[i - 1] === 0) {
            seen[i - 1] = 1;
            queue[tail++] = (y << 16) | (x - 1);
          }
          if (x + 1 < w && open[i + 1] === 1 && seen[i + 1] === 0) {
            seen[i + 1] = 1;
            queue[tail++] = (y << 16) | (x + 1);
          }
          if (y > 0 && open[i - stride] === 1 && seen[i - stride] === 0) {
            seen[i - stride] = 1;
            queue[tail++] = ((y - 1) << 16) | x;
          }
          if (y + 1 < d && open[i + stride] === 1 && seen[i + stride] === 0) {
            seen[i + stride] = 1;
            queue[tail++] = ((y + 1) << 16) | x;
          }
        }
        if (tail < minCells || rooms >= MAX_ROOMS_PER_NEST) continue;
        rooms++;
        const t = base + rooms;
        this.#cells[t] = tail;
        let minX = 1 << 30;
        let minY = 1 << 30;
        let maxX = -1;
        let maxY = -1;
        let sx = 0;
        let sy = 0;
        for (let k = 0; k < tail; k++) {
          const cell = queue[k] as number;
          const x = cell & 0xffff;
          const y = cell >> 16;
          const i = at0 + y * stride + x;
          ids[i] = rooms;
          sx += x;
          sy += y;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
          const tg = t * TAGS + ((mark[i] as number) >> 4);
          this.#tags[tg] = (this.#tags[tg] as number) + 1;
        }
        this.#x0[t] = minX;
        this.#y0[t] = minY;
        this.#x1[t] = maxX;
        this.#y1[t] = maxY;
        this.#sumX[t] = sx;
        this.#sumY[t] = sy;
        listed += tail;
      }
    this.#count[row] = rooms;
    // 4. the cells of each room in scan order, grouped by room (O(1) draws inside a room)
    const sb = row * (SLOTS + 1);
    let acc = 0;
    for (let r = 1; r <= rooms; r++) {
      this.#start[sb + r] = acc;
      this.#cursor[r] = acc;
      acc += this.#cells[base + r] as number;
    }
    this.#start[sb + rooms + 1] = acc;
    if (listed > 0)
      for (let cy = 0; cy < d; cy++)
        for (let cx = 0; cx < w; cx++) {
          const id = ids[at0 + cy * stride + cx] as number;
          if (id === 0) continue;
          list[this.#cursor[id] as number] = (cy << 16) | cx;
          this.#cursor[id] = (this.#cursor[id] as number) + 1;
        }

    // 5. tunnel capacity: air cells outside every room get antsPerCmWidth x their local width,
    //    the width being the shorter of the horizontal and vertical air run through the cell,
    //    at most 2
    const hr = this.#a; // horizontal run lengths (left count then full)
    for (let cy = 0; cy < d; cy++) {
      const rb = at0 + cy * stride;
      let left = 0;
      for (let cx = 0; cx < w; cx++) {
        left = soil[rb + cx] === 0 ? left + 1 : 0;
        hr[rb + cx] = left;
      }
      let full = 0;
      for (let cx = w - 1; cx >= 0; cx--) {
        if (soil[rb + cx] !== 0) {
          full = 0;
          continue;
        }
        const l = hr[rb + cx] as number;
        if (full === 0) full = l; // the run's total length is the left count at its right end
        hr[rb + cx] = full;
      }
    }
    const vr = this.#b;
    for (let cx = 0; cx < w; cx++) {
      let up = 0;
      for (let cy = 0; cy < d; cy++) {
        const i = at0 + cy * stride + cx;
        up = soil[i] === 0 ? up + 1 : 0;
        vr[i] = up;
      }
      let full = 0;
      for (let cy = d - 1; cy >= 0; cy--) {
        const i = at0 + cy * stride + cx;
        if (soil[i] !== 0) {
          full = 0;
          continue;
        }
        if (full === 0) full = vr[i] as number;
        vr[i] = full;
      }
    }
    const per = this.#opt.tunnelAntsPerCmWidth;
    for (let cy = 0; cy < d; cy++)
      for (let cx = 0; cx < w; cx++) {
        const i = at0 + cy * stride + cx;
        if (soil[i] !== 0 || ids[i] !== 0) continue;
        const h = hr[i] as number;
        const v = vr[i] as number;
        const width = (h < v ? h : v) >= 2 ? 2 : 1;
        cap[i] = Math.min(255, per * width);
      }
  }
}
