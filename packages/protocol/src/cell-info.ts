/**
 * `inspectCell` request and `cellInfo` words (ADR-006 section 11.2, spec section 11 "inspect any
 * cell"). Read-only and not logged, like `inspect`. Request: `{ type: 'inspectCell', nest, x, y }`
 * (cell in section coordinates, `y` from -32; `nest` 255 stops the 4 Hz stream). Answer:
 * `{ type: 'cellInfo', tick, nest, x, y, words }`, one Int32 vector of `CELL_INFO_WORDS`, sent
 * once on request and then at 4 Hz while the inspection is set.
 *
 * Decisions (ADR silent): the vector has 16 words, 13 used and 3 reserved zero; a cell outside
 * the section answers material BEDROCK with all other words 0 (`room id` 0, `EXIT distance` -1
 * means unreachable, and also for a solid cell); the room's climate words are 0 when the cell
 * has no listed room.
 */
import { Material } from './soil.ts';

export const CellInfoWord = {
  MATERIAL: 0,
  GRAINS: 1,
  TAG: 2,
  /** `mark` plane bits 0..3 (`MarkBit`). */
  MARK_BITS: 3,
  /** 0 = tunnel or unlisted. */
  ROOM_ID: 4,
  /** 1 when the cell is flooded. */
  FLOODED: 5,
  /** Distance to the nearest open entrance in cm, -1 = unreachable or solid. */
  EXIT_DISTANCE_CM: 6,
  ROOM_CELLS: 7,
  ROOM_DEPTH_CM: 8,
  ROOM_TEMPERATURE_CQ8: 9,
  ROOM_HUMIDITY_Q8: 10,
  ROOM_CO2_Q8: 11,
  /** `RoomFlag` bits. */
  ROOM_FLAGS: 12,
} as const;
export const CELL_INFO_WORDS = 16;

export interface CellInfo {
  material: number;
  grains: number;
  tag: number;
  markBits: number;
  roomId: number;
  flooded: boolean;
  exitDistanceCm: number;
  roomCells: number;
  roomDepthCm: number;
  roomTemperatureCQ8: number;
  roomHumidityQ8: number;
  roomCo2Q8: number;
  roomFlags: number;
}

export function encodeCellInfo(
  info: CellInfo,
  out: Int32Array = new Int32Array(CELL_INFO_WORDS),
): Int32Array {
  if (out.length !== CELL_INFO_WORDS) throw new Error(`cellInfo needs ${CELL_INFO_WORDS} words`);
  out.fill(0);
  out[CellInfoWord.MATERIAL] = info.material;
  out[CellInfoWord.GRAINS] = info.grains;
  out[CellInfoWord.TAG] = info.tag;
  out[CellInfoWord.MARK_BITS] = info.markBits;
  out[CellInfoWord.ROOM_ID] = info.roomId;
  out[CellInfoWord.FLOODED] = info.flooded ? 1 : 0;
  out[CellInfoWord.EXIT_DISTANCE_CM] = info.exitDistanceCm;
  out[CellInfoWord.ROOM_CELLS] = info.roomCells;
  out[CellInfoWord.ROOM_DEPTH_CM] = info.roomDepthCm;
  out[CellInfoWord.ROOM_TEMPERATURE_CQ8] = info.roomTemperatureCQ8;
  out[CellInfoWord.ROOM_HUMIDITY_Q8] = info.roomHumidityQ8;
  out[CellInfoWord.ROOM_CO2_Q8] = info.roomCo2Q8;
  out[CellInfoWord.ROOM_FLAGS] = info.roomFlags;
  return out;
}

export function decodeCellInfo(words: Int32Array): CellInfo {
  if (words.length !== CELL_INFO_WORDS) throw new Error(`cellInfo needs ${CELL_INFO_WORDS} words`);
  const w = (i: number): number => words[i] as number;
  return {
    material: w(CellInfoWord.MATERIAL),
    grains: w(CellInfoWord.GRAINS),
    tag: w(CellInfoWord.TAG),
    markBits: w(CellInfoWord.MARK_BITS),
    roomId: w(CellInfoWord.ROOM_ID),
    flooded: w(CellInfoWord.FLOODED) !== 0,
    exitDistanceCm: w(CellInfoWord.EXIT_DISTANCE_CM),
    roomCells: w(CellInfoWord.ROOM_CELLS),
    roomDepthCm: w(CellInfoWord.ROOM_DEPTH_CM),
    roomTemperatureCQ8: w(CellInfoWord.ROOM_TEMPERATURE_CQ8),
    roomHumidityQ8: w(CellInfoWord.ROOM_HUMIDITY_Q8),
    roomCo2Q8: w(CellInfoWord.ROOM_CO2_Q8),
    roomFlags: w(CellInfoWord.ROOM_FLAGS),
  };
}

/** The answer for a cell outside the section. */
export function outsideCellInfo(): CellInfo {
  return {
    material: Material.BEDROCK,
    grains: 0,
    tag: 0,
    markBits: 0,
    roomId: 0,
    flooded: false,
    exitDistanceCm: -1,
    roomCells: 0,
    roomDepthCm: 0,
    roomTemperatureCQ8: 0,
    roomHumidityQ8: 0,
    roomCo2Q8: 0,
    roomFlags: 0,
  };
}
