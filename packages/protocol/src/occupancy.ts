/**
 * `occupancy` message (ADR-014 section 3, protocol 7): per-room counts of the entities of one
 * subscribed nest layer, computed by the worker outside `sim.step` and sent right after the `soil`
 * message whose room list it follows. Pure and allocation-light; the main thread reads it with
 * `readOccupancy`, which refuses a malformed buffer.
 *
 * Layout: Int32 header (8 words: format, nestRow, layer, rowCount, rowWords, colony, 0, 0) then
 * `rowCount` rows of `OCCUPANCY_ROW_WORDS` Int32 words (`OccWord`). Row 0 is "not in a listed room".
 */
export const OCCUPANCY_FORMAT = 1;
export const OCCUPANCY_HEADER_WORDS = 8;
export const OCCUPANCY_ROW_WORDS = 24;
/** Row 0 plus up to `MAX_ROOMS_PER_NEST` (64) rooms. */
export const OCCUPANCY_MAX_ROWS = 65;
/** Wire message size cap: 32 + 96 * 65. */
export const OCCUPANCY_MAX_BYTES =
  OCCUPANCY_HEADER_WORDS * 4 + OCCUPANCY_ROW_WORDS * 4 * OCCUPANCY_MAX_ROWS;

/** Row words, in wire order (ADR-014 section 3.3). Counts are instantaneous. */
export const OccWord = {
  ROOM_ID: 0,
  CELLS: 1,
  /** Own-colony live workers by `TaskId` 0..8 occupy words 2..10. */
  TASK_FIRST: 2,
  TASK_LAST: 10,
  IDLE_REST: 11,
  IDLE_MILL: 12,
  IDLE_FEED: 13,
  CARRYING_FOOD: 14,
  QUEENS: 15,
  ALATES: 16,
  EGGS: 17,
  LARVAE: 18,
  PUPAE: 19,
  BROOD_CARRIED: 20,
  CORPSES: 21,
  QUEEN_ATTENDANTS: 22,
  /** Bit `t` set when the room has cells of tag (`ZoneKind`) `t`. */
  TAG_MASK: 23,
} as const;

export function occupancyMessageBytes(rowCount: number): number {
  return (OCCUPANCY_HEADER_WORDS + rowCount * OCCUPANCY_ROW_WORDS) * 4;
}

export interface OccupancyReader {
  nestRow: number;
  layer: number;
  colony: number;
  rowCount: number;
  /** Row `i` as a view into the buffer (`OCCUPANCY_ROW_WORDS` words). */
  row(i: number): Int32Array;
}

/**
 * Build the message: `rows` holds `rowCount * OCCUPANCY_ROW_WORDS` words (the first `rowCount` rows
 * of the worker's counter array). Allocates only the outgoing buffer.
 */
export function encodeOccupancy(
  nestRow: number,
  layer: number,
  colony: number,
  rows: Int32Array,
  rowCount: number,
): ArrayBuffer {
  if (!Number.isInteger(rowCount) || rowCount < 1 || rowCount > OCCUPANCY_MAX_ROWS)
    throw new Error('occupancy: row count');
  const words = rowCount * OCCUPANCY_ROW_WORDS;
  if (rows.length < words) throw new Error('occupancy: rows too short');
  const buffer = new ArrayBuffer(occupancyMessageBytes(rowCount));
  const w = new Int32Array(buffer);
  w[0] = OCCUPANCY_FORMAT;
  w[1] = nestRow;
  w[2] = layer;
  w[3] = rowCount;
  w[4] = OCCUPANCY_ROW_WORDS;
  w[5] = colony;
  w.set(rows.subarray(0, words), OCCUPANCY_HEADER_WORDS);
  return buffer;
}

/**
 * Validate and open a message. Throws on a size that is not whole words or is below the header,
 * a format other than `OCCUPANCY_FORMAT`, `rowWords` other than 24, `rowCount` outside 1..65,
 * non-zero reserved words, a negative or fractional nest, layer or colony, or a byte length that
 * disagrees with the counts. Rows are views into `buffer`.
 */
export function readOccupancy(buffer: ArrayBuffer): OccupancyReader {
  if (buffer.byteLength < OCCUPANCY_HEADER_WORDS * 4 || buffer.byteLength % 4 !== 0)
    throw new Error('bad occupancy message: size');
  const h = new Int32Array(buffer, 0, OCCUPANCY_HEADER_WORDS);
  if (h[0] !== OCCUPANCY_FORMAT) throw new Error(`bad occupancy message: format ${String(h[0])}`);
  if (h[4] !== OCCUPANCY_ROW_WORDS) throw new Error('bad occupancy message: row words');
  const rowCount = h[3] as number;
  if (rowCount < 1 || rowCount > OCCUPANCY_MAX_ROWS)
    throw new Error('bad occupancy message: row count');
  if (h[6] !== 0 || h[7] !== 0) throw new Error('bad occupancy message: reserved word');
  const nestRow = h[1] as number;
  const layer = h[2] as number;
  const colony = h[5] as number;
  if (nestRow < 0 || layer < 0 || colony < 0) throw new Error('bad occupancy message: header');
  if (buffer.byteLength !== occupancyMessageBytes(rowCount))
    throw new Error('bad occupancy message: length');
  return {
    nestRow,
    layer,
    colony,
    rowCount,
    row(i: number): Int32Array {
      if (!Number.isInteger(i) || i < 0 || i >= rowCount) throw new Error('occupancy row index');
      return new Int32Array(
        buffer,
        (OCCUPANCY_HEADER_WORDS + i * OCCUPANCY_ROW_WORDS) * 4,
        OCCUPANCY_ROW_WORDS,
      );
    },
  };
}
