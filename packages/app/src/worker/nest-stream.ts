import {
  CELL_INFO_WORDS,
  Material,
  MarkBit,
  SOIL_CHUNK_AREA,
  SOIL_CHUNK_CELLS,
  SOIL_HEADROOM_CELLS,
  SOIL_MAX_NEST_ROWS,
  encodeCellInfo,
  encodeSoil,
  soilChunkGrid,
  type SoilChunkInput,
  type SoilRoom,
} from '@formicarium/protocol';
import type { Colony } from '@formicarium/sim';

/** Flow-field ids and values of the sim's nest navigation (`flowfield.ts`, not exported by the package). */
const EXIT_FIELD = 0;
const UNREACHABLE = 65_535;
/** One orthogonal flow-field step costs 2 and moves one cell (1 cm). */
const COST_PER_CM = 2;

/**
 * Soil and rooms of the nests of a run as the protocol's `soil` message, and the words of an
 * inspected cell (ADR-006 section 11.2, protocol 5). Lives in the worker path: it reads the sim's
 * planes, rooms and climate. The streamer keeps one flag per nest row: whether the full section
 * was sent (a nest filled after the subscription, by the founding queen, starts with a full
 * message). Dirty chunks are cleared when a message is built, so one subscriber at a time.
 */
export class NestStream {
  readonly #sent = new Uint8Array(SOIL_MAX_NEST_ROWS);
  readonly #colony: Colony;

  constructor(colony: Colony) {
    this.#colony = colony;
  }

  /** Whether nest row `row` has a section to stream. */
  #ready(row: number): boolean {
    const nav = this.#colony.nav;
    if (nav === null || !Number.isInteger(row) || row < 0 || row >= nav.soil.rows) return false;
    return row < this.#colony.nests.count && nav.soil.isFilled(row);
  }

  /** The `soil` message of a row: every chunk when `full` or not yet sent, else the dirty ones. */
  read(row: number, full: boolean): ArrayBuffer | null {
    if (!this.#ready(row)) {
      if (row >= 0 && row < SOIL_MAX_NEST_ROWS) this.#sent[row] = 0;
      return null;
    }
    const { nav, nests } = this.#colony as Colony & { nav: NonNullable<Colony['nav']> };
    const soil = nav.soil;
    const w = soil.width(row);
    const d = soil.depth(row);
    const all = full || this.#sent[row] === 0;
    const grid = soilChunkGrid(w, d);
    const chunks: SoilChunkInput[] = [];
    for (let cy = 0; cy < grid.chunksY; cy++) {
      for (let cx = 0; cx < grid.chunksX; cx++) {
        if (!all && !soil.chunkDirty(row, cx, cy)) continue;
        chunks.push(this.#chunk(row, cx, cy));
      }
    }
    soil.clearDirty(row);
    this.#sent[row] = 1;
    const rooms = this.#rooms(row);
    // a delta with no chunk still carries the rooms (climate), but only when they changed
    const changed = this.#roomsChanged(row, rooms);
    if (!all && chunks.length === 0 && !changed) return null;
    return encodeSoil({
      nest: row,
      layer: nests.layer[row] as number,
      sectionW: w,
      sectionD: d,
      chunks,
      rooms,
    });
  }

  #chunk(row: number, cx: number, cy: number): SoilChunkInput {
    const soil = (this.#colony.nav as NonNullable<Colony['nav']>).soil;
    const stride = soil.stride;
    const src = soil.soil(row);
    const mark = soil.mark(row);
    const outS = new Uint8Array(SOIL_CHUNK_AREA);
    const outM = new Uint8Array(SOIL_CHUNK_AREA);
    for (let y = 0; y < SOIL_CHUNK_CELLS; y++) {
      const at = (cy * SOIL_CHUNK_CELLS + y) * stride + cx * SOIL_CHUNK_CELLS;
      outS.set(src.subarray(at, at + SOIL_CHUNK_CELLS), y * SOIL_CHUNK_CELLS);
      outM.set(mark.subarray(at, at + SOIL_CHUNK_CELLS), y * SOIL_CHUNK_CELLS);
    }
    return { cx, cy, soil: outS, mark: outM };
  }

  #lastRooms = new Map<number, string>();
  #roomsChanged(row: number, rooms: SoilRoom[]): boolean {
    const key = JSON.stringify(rooms);
    const changed = this.#lastRooms.get(row) !== key;
    this.#lastRooms.set(row, key);
    return changed;
  }

  #rooms(row: number): SoilRoom[] {
    const nav = this.#colony.nav as NonNullable<Colony['nav']>;
    const out: SoilRoom[] = [];
    const count = Math.min(nav.rooms.count(row), 64);
    for (let id = 1; id <= count; id++) {
      const cells = nav.rooms.cellCount(row, id);
      if (cells === 0) continue;
      out.push({
        id,
        tag: nav.rooms.dominantTag(row, id),
        cells,
        x0: nav.rooms.minX(row, id),
        y0: nav.rooms.minY(row, id),
        // the sim's bounding box is inclusive, the wire's is half-open
        x1: nav.rooms.maxX(row, id) + 1,
        y1: nav.rooms.maxY(row, id) + 1,
        depthCm: nav.climate.depthCm(row, id),
        temperatureCQ8: nav.climate.temperatureCQ8(row, id),
        humidityQ8: nav.climate.humidityQ8(row, id),
        co2Q8: nav.climate.co2Q8(row, id),
        flags: nav.climate.roomFlags(row, id),
      });
    }
    return out;
  }

  /** Cell words (`CELL_INFO_WORDS`) of `(x, y)` in nest `row`; false when the nest has no section. */
  cell(row: number, x: number, y: number, out: Int32Array): boolean {
    if (out.length !== CELL_INFO_WORDS || !this.#ready(row)) return false;
    const { nav, nests } = this.#colony as Colony & { nav: NonNullable<Colony['nav']> };
    const soil = nav.soil;
    const inside = x >= 0 && y >= 0 && x < soil.width(row) && y < soil.depth(row);
    const above = x >= 0 && x < soil.width(row) && y < 0 && y >= -SOIL_HEADROOM_CELLS;
    if (!inside && !above) {
      encodeCellInfo(
        {
          material: Material.BEDROCK,
          grains: 0,
          tag: 0,
          markBits: 0,
          roomId: 0,
          flooded: false,
          exitDistanceCm: 0,
          roomCells: 0,
          roomDepthCm: 0,
          roomTemperatureCQ8: 0,
          roomHumidityQ8: 0,
          roomCo2Q8: 0,
          roomFlags: 0,
        },
        out,
      );
      return true;
    }
    const s = soil.getSoil(row, x, y);
    const m = soil.getMark(row, x, y);
    const room = inside ? nav.rooms.roomAt(row, x, y) : 0;
    const cost = nav.fields.cost(row, EXIT_FIELD, x, y);
    const gw = nests.groundwaterY[row] as number;
    encodeCellInfo(
      {
        material: s >> 4,
        grains: s & 15,
        tag: m >> 4,
        markBits: m & 15 & (MarkBit.DIG_MARK | MarkBit.FILL_MARK | MarkBit.WET),
        roomId: room,
        flooded: (m & MarkBit.WET) !== 0 || (gw > 0 && y * 256 + 128 >= gw),
        exitDistanceCm:
          s >> 4 !== Material.AIR || cost >= UNREACHABLE ? -1 : Math.floor(cost / COST_PER_CM),
        roomCells: room === 0 ? 0 : nav.rooms.cellCount(row, room),
        roomDepthCm: room === 0 ? 0 : nav.climate.depthCm(row, room),
        roomTemperatureCQ8: room === 0 ? 0 : nav.climate.temperatureCQ8(row, room),
        roomHumidityQ8: room === 0 ? 0 : nav.climate.humidityQ8(row, room),
        roomCo2Q8: room === 0 ? 0 : nav.climate.co2Q8(row, room),
        roomFlags: room === 0 ? 0 : nav.climate.roomFlags(row, room),
      },
      out,
    );
    return true;
  }
}
