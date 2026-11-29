/**
 * Soil grid constants and the `soil` message codec (ADR-006 sections 3.1, 3.2 and 11.2).
 *
 * The worker sends `{ type: 'soil', tick, buffer }` after `world`, at the 4 Hz status rate while a
 * chunk of an active nest is dirty, and in full when the client sent `soilSubscribe`. The buffer
 * is little-endian and 4-byte aligned throughout:
 *
 * ```
 * Int32 header (8 words): [format 1, nestRow, layer, sectionW, sectionD, chunkCount, roomCount, 0]
 * per chunk:  i32 cx, i32 cy, then 4,096 soil bytes, then 4,096 mark bytes   (8,200 bytes)
 * per room:   12 Int32 words (`RoomWord`)
 * ```
 *
 * Decisions where the ADR is silent:
 * - A chunk's two planes are stored one after the other (soil plane, then mark plane, each 64 x 64
 *   row-major, row 0 on top), not interleaved per cell. The sim's planes are two Uint8 arrays, so
 *   the worker copies 64-byte rows from each, and the renderer uploads each plane as one texture
 *   or one typed array without a stride.
 * - `cx` counts chunks from the left end of the section (`cx * 64` is the first cell x). `cy`
 *   counts from the top of the headroom: chunk row `cy` covers section rows
 *   `-SOIL_HEADROOM_CELLS + cy * 64` up to 63 below that (ADR-006 section 2).
 * - `chunkCount` is at most `MAX_SOIL_CHUNKS` (32 = 8 x 4, the largest 512 x 232 section) and
 *   lists only the dirty chunks of a delta message; every chunk of the nest in a full message.
 *   The room list is always complete: a message replaces the client's room table of that nest.
 *   A delta may therefore have `chunkCount` 0 with rooms (a climate-only update).
 * - `layer` is the nest's layer id (`2 + nestRow`).
 * - Header word 7 is reserved and must be 0.
 */

export const SOIL_FORMAT = 1;
export const SOIL_HEADER_WORDS = 8;
export const SOIL_CHUNK_CELLS = 64;
export const SOIL_CHUNK_AREA = SOIL_CHUNK_CELLS * SOIL_CHUNK_CELLS; // 4,096
/** Bytes of one chunk record: two i32 coordinates and the two planes. */
export const SOIL_CHUNK_BYTES = 8 + 2 * SOIL_CHUNK_AREA; // 8,200
export const SOIL_ROOM_WORDS = 12;
export const SOIL_HEADROOM_CELLS = 32;
export const MAX_SECTION_WIDTH_CELLS = 512;
export const MAX_SECTION_DEPTH_CELLS = 200;
export const MAX_SOIL_CHUNKS = 32;
/** Rooms per nest (ADR-006 section 10.1). */
export const MAX_ROOMS_PER_NEST = 64;
/** Nest rows (equals `MAX_NESTS`). */
export const SOIL_MAX_NEST_ROWS = 16;
/** `soilSubscribe` and `inspectCell` use this nest value to stop the stream or the inspection. */
export const SOIL_NO_NEST = 255;

/** Soil material ids, fixed forever (ADR-006 section 3.1). 9..15 are reserved. */
export const Material = {
  AIR: 0,
  TOPSOIL: 1,
  CLAY: 2,
  SAND: 3,
  LOOSE: 4,
  ROOT: 5,
  STONE: 6,
  WOOD: 7,
  BEDROCK: 8,
} as const;
export type Material = (typeof Material)[keyof typeof Material];
export const MATERIAL_COUNT = 9;
export const GRAINS_PER_CELL = 8;

/** `mark` plane bits 0..3 (ADR-006 section 3.2); bits 7..4 are the tag (zone kind 0..15). */
export const MarkBit = { DIG_MARK: 1, FILL_MARK: 2, WET: 4, RESERVED: 8 } as const;

/** Pack the `soil` plane byte: material in bits 7..4, grains left (0..8) in bits 3..0. */
export function packSoilCell(material: number, grains: number): number {
  return ((material & 15) << 4) | (grains & 15);
}
export function soilMaterial(cell: number): number {
  return (cell >> 4) & 15;
}
export function soilGrains(cell: number): number {
  return cell & 15;
}
/** A cell with grains left is solid (ADR-006 section 3.2). */
export function isSoilSolid(cell: number): boolean {
  return (cell & 15) > 0;
}
/** Pack the `mark` plane byte: tag in bits 7..4, `MarkBit` flags in bits 3..0. */
export function packMarkCell(tag: number, bits: number): number {
  return ((tag & 15) << 4) | (bits & 15);
}
export function markTag(cell: number): number {
  return (cell >> 4) & 15;
}
export function markBits(cell: number): number {
  return cell & 15;
}

/** Room words (12 per room), in wire order. */
export const RoomWord = {
  ID: 0,
  TAG: 1,
  CELLS: 2,
  X0: 3,
  Y0: 4,
  X1: 5,
  Y1: 6,
  DEPTH_CM: 7,
  TEMPERATURE_CQ8: 8,
  HUMIDITY_Q8: 9,
  CO2_Q8: 10,
  FLAGS: 11,
} as const;
/** Room `flags` bits. */
export const RoomFlag = {
  FLOODED: 1,
  PREFERRED_BROOD: 2,
  PREFERRED_PUPA: 4,
  UNSTABLE_CEILING_MOIST: 8,
} as const;

export interface SoilRoom {
  id: number;
  tag: number;
  cells: number;
  /** Bounding box in section cells, half-open. */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  depthCm: number;
  /** Degrees C x 256. */
  temperatureCQ8: number;
  humidityQ8: number;
  co2Q8: number;
  flags: number;
}

export interface SoilChunkInput {
  cx: number;
  cy: number;
  /** 4,096 bytes, row-major. */
  soil: Uint8Array;
  /** 4,096 bytes, row-major. */
  mark: Uint8Array;
}

export interface SoilMessage {
  nest: number;
  layer: number;
  sectionW: number;
  sectionD: number;
  chunks: SoilChunkInput[];
  rooms: SoilRoom[];
}

/** Decoded chunk: `soil` and `mark` are views into the message buffer (no copy). */
export type SoilChunk = SoilChunkInput;

/** Reader over a received `soil` buffer: header fields, chunk and room access. */
export interface SoilReader {
  readonly nest: number;
  readonly layer: number;
  readonly sectionW: number;
  readonly sectionD: number;
  readonly chunkCount: number;
  readonly roomCount: number;
  chunk(i: number): SoilChunk;
  room(i: number): SoilRoom;
}

/** Bytes of a `soil` message with the given counts. */
export function soilMessageBytes(chunkCount: number, roomCount: number): number {
  return SOIL_HEADER_WORDS * 4 + chunkCount * SOIL_CHUNK_BYTES + roomCount * SOIL_ROOM_WORDS * 4;
}

/** Section grid size in chunks for the allocated size (`Wa` x `Ha`, ADR-006 section 2). */
export function soilChunkGrid(
  sectionW: number,
  sectionD: number,
): { chunksX: number; chunksY: number } {
  return {
    chunksX: Math.ceil(sectionW / SOIL_CHUNK_CELLS),
    chunksY: Math.ceil((sectionD + SOIL_HEADROOM_CELLS) / SOIL_CHUNK_CELLS),
  };
}

/** Section cell x of the left edge of chunk column `cx`. */
export function soilChunkOriginX(cx: number): number {
  return cx * SOIL_CHUNK_CELLS;
}
/** Section cell y (headroom rows are negative) of the top edge of chunk row `cy`. */
export function soilChunkOriginY(cy: number): number {
  return cy * SOIL_CHUNK_CELLS - SOIL_HEADROOM_CELLS;
}
/** Chunk coordinates holding the section cell `(x, y)`; `y` in -32..D-1. */
export function soilChunkOf(x: number, y: number): { cx: number; cy: number } {
  return {
    cx: Math.floor(x / SOIL_CHUNK_CELLS),
    cy: Math.floor((y + SOIL_HEADROOM_CELLS) / SOIL_CHUNK_CELLS),
  };
}
/** Index of the cell `(x, y)` inside its chunk's planes (row-major). */
export function soilCellIndexInChunk(x: number, y: number): number {
  const lx = x - Math.floor(x / SOIL_CHUNK_CELLS) * SOIL_CHUNK_CELLS;
  const ry = y + SOIL_HEADROOM_CELLS;
  const ly = ry - Math.floor(ry / SOIL_CHUNK_CELLS) * SOIL_CHUNK_CELLS;
  return ly * SOIL_CHUNK_CELLS + lx;
}

function checkHeader(
  nest: number,
  layer: number,
  w: number,
  d: number,
  chunks: number,
  rooms: number,
): void {
  if (!Number.isInteger(nest) || nest < 0 || nest >= SOIL_MAX_NEST_ROWS)
    throw new Error('bad soil message: nest row');
  if (!Number.isInteger(layer) || layer < 0 || layer > 255)
    throw new Error('bad soil message: layer');
  if (!Number.isInteger(w) || w < 1 || w > MAX_SECTION_WIDTH_CELLS)
    throw new Error('bad soil message: section width');
  if (!Number.isInteger(d) || d < 1 || d > MAX_SECTION_DEPTH_CELLS)
    throw new Error('bad soil message: section depth');
  if (!Number.isInteger(chunks) || chunks < 0 || chunks > MAX_SOIL_CHUNKS)
    throw new Error('bad soil message: chunk count');
  if (!Number.isInteger(rooms) || rooms < 0 || rooms > MAX_ROOMS_PER_NEST)
    throw new Error('bad soil message: room count');
}

export function encodeSoil(m: SoilMessage): ArrayBuffer {
  checkHeader(m.nest, m.layer, m.sectionW, m.sectionD, m.chunks.length, m.rooms.length);
  const buffer = new ArrayBuffer(soilMessageBytes(m.chunks.length, m.rooms.length));
  const head = new Int32Array(buffer, 0, SOIL_HEADER_WORDS);
  head[0] = SOIL_FORMAT;
  head[1] = m.nest;
  head[2] = m.layer;
  head[3] = m.sectionW;
  head[4] = m.sectionD;
  head[5] = m.chunks.length;
  head[6] = m.rooms.length;
  head[7] = 0;
  const grid = soilChunkGrid(m.sectionW, m.sectionD);
  let at = SOIL_HEADER_WORDS * 4;
  const bytes = new Uint8Array(buffer);
  const seen = new Set<number>();
  for (const c of m.chunks) {
    if (c.cx < 0 || c.cx >= grid.chunksX || c.cy < 0 || c.cy >= grid.chunksY)
      throw new Error('soil chunk outside the section');
    if (seen.has(c.cy * 64 + c.cx)) throw new Error('duplicate soil chunk');
    seen.add(c.cy * 64 + c.cx);
    if (c.soil.length !== SOIL_CHUNK_AREA || c.mark.length !== SOIL_CHUNK_AREA)
      throw new Error('soil chunk planes must be 4096 bytes');
    const ci = new Int32Array(buffer, at, 2);
    ci[0] = c.cx;
    ci[1] = c.cy;
    bytes.set(c.soil, at + 8);
    bytes.set(c.mark, at + 8 + SOIL_CHUNK_AREA);
    at += SOIL_CHUNK_BYTES;
  }
  for (const r of m.rooms) {
    const w = new Int32Array(buffer, at, SOIL_ROOM_WORDS);
    w[RoomWord.ID] = r.id;
    w[RoomWord.TAG] = r.tag;
    w[RoomWord.CELLS] = r.cells;
    w[RoomWord.X0] = r.x0;
    w[RoomWord.Y0] = r.y0;
    w[RoomWord.X1] = r.x1;
    w[RoomWord.Y1] = r.y1;
    w[RoomWord.DEPTH_CM] = r.depthCm;
    w[RoomWord.TEMPERATURE_CQ8] = r.temperatureCQ8;
    w[RoomWord.HUMIDITY_Q8] = r.humidityQ8;
    w[RoomWord.CO2_Q8] = r.co2Q8;
    w[RoomWord.FLAGS] = r.flags;
    at += SOIL_ROOM_WORDS * 4;
  }
  return buffer;
}

/**
 * Validate the framing of a `soil` buffer and return a reader over it. Throws on a bad format,
 * counts out of range, a length that disagrees with the counts, chunk coordinates outside the
 * section, or duplicate chunks. Chunk planes are views into `buffer`.
 */
export function readSoil(buffer: ArrayBuffer): SoilReader {
  if (buffer.byteLength < SOIL_HEADER_WORDS * 4 || buffer.byteLength % 4 !== 0)
    throw new Error('bad soil message: size');
  const h = new Int32Array(buffer, 0, SOIL_HEADER_WORDS);
  if (h[0] !== SOIL_FORMAT) throw new Error(`bad soil message: format ${String(h[0])}`);
  if (h[7] !== 0) throw new Error('bad soil message: reserved word');
  const nest = h[1] as number;
  const layer = h[2] as number;
  const sectionW = h[3] as number;
  const sectionD = h[4] as number;
  const chunkCount = h[5] as number;
  const roomCount = h[6] as number;
  checkHeader(nest, layer, sectionW, sectionD, chunkCount, roomCount);
  if (buffer.byteLength !== soilMessageBytes(chunkCount, roomCount))
    throw new Error('bad soil message: length');
  const grid = soilChunkGrid(sectionW, sectionD);
  const seen = new Set<number>();
  for (let i = 0; i < chunkCount; i++) {
    const ci = new Int32Array(buffer, SOIL_HEADER_WORDS * 4 + i * SOIL_CHUNK_BYTES, 2);
    const cx = ci[0] as number;
    const cy = ci[1] as number;
    if (cx < 0 || cx >= grid.chunksX || cy < 0 || cy >= grid.chunksY)
      throw new Error('bad soil message: chunk outside the section');
    if (seen.has(cy * 64 + cx)) throw new Error('bad soil message: duplicate chunk');
    seen.add(cy * 64 + cx);
  }
  const roomsAt = SOIL_HEADER_WORDS * 4 + chunkCount * SOIL_CHUNK_BYTES;
  return {
    nest,
    layer,
    sectionW,
    sectionD,
    chunkCount,
    roomCount,
    chunk(i: number): SoilChunk {
      if (!Number.isInteger(i) || i < 0 || i >= chunkCount) throw new Error('soil chunk index');
      const at = SOIL_HEADER_WORDS * 4 + i * SOIL_CHUNK_BYTES;
      const ci = new Int32Array(buffer, at, 2);
      return {
        cx: ci[0] as number,
        cy: ci[1] as number,
        soil: new Uint8Array(buffer, at + 8, SOIL_CHUNK_AREA),
        mark: new Uint8Array(buffer, at + 8 + SOIL_CHUNK_AREA, SOIL_CHUNK_AREA),
      };
    },
    room(i: number): SoilRoom {
      if (!Number.isInteger(i) || i < 0 || i >= roomCount) throw new Error('soil room index');
      const w = new Int32Array(buffer, roomsAt + i * SOIL_ROOM_WORDS * 4, SOIL_ROOM_WORDS);
      return {
        id: w[RoomWord.ID] as number,
        tag: w[RoomWord.TAG] as number,
        cells: w[RoomWord.CELLS] as number,
        x0: w[RoomWord.X0] as number,
        y0: w[RoomWord.Y0] as number,
        x1: w[RoomWord.X1] as number,
        y1: w[RoomWord.Y1] as number,
        depthCm: w[RoomWord.DEPTH_CM] as number,
        temperatureCQ8: w[RoomWord.TEMPERATURE_CQ8] as number,
        humidityQ8: w[RoomWord.HUMIDITY_Q8] as number,
        co2Q8: w[RoomWord.CO2_Q8] as number,
        flags: w[RoomWord.FLAGS] as number,
      };
    },
  };
}

/** Decode the whole message (chunks as views into `buffer`). */
export function decodeSoil(buffer: ArrayBuffer): SoilMessage {
  const r = readSoil(buffer);
  const chunks: SoilChunk[] = [];
  for (let i = 0; i < r.chunkCount; i++) chunks.push(r.chunk(i));
  const rooms: SoilRoom[] = [];
  for (let i = 0; i < r.roomCount; i++) rooms.push(r.room(i));
  return {
    nest: r.nest,
    layer: r.layer,
    sectionW: r.sectionW,
    sectionD: r.sectionD,
    chunks,
    rooms,
  };
}

/**
 * Client-side mirror of one nest's planes, to merge delta messages into (used by the stub, the
 * renderer and tests). `soil` and `mark` hold `Wa x Ha` cells in plane order
 * (`(y + 32) * Wa + x`, ADR-006 section 2), with `Wa` and `Ha` the section size rounded up to 64.
 * Cells never received stay 0.
 */
export interface SoilMirror {
  nest: number;
  layer: number;
  sectionW: number;
  sectionD: number;
  /** Allocated width and height in cells (multiples of 64). */
  wa: number;
  ha: number;
  soil: Uint8Array;
  mark: Uint8Array;
  rooms: SoilRoom[];
}

export function createSoilMirror(
  nest: number,
  layer: number,
  sectionW: number,
  sectionD: number,
): SoilMirror {
  const g = soilChunkGrid(sectionW, sectionD);
  const wa = g.chunksX * SOIL_CHUNK_CELLS;
  const ha = g.chunksY * SOIL_CHUNK_CELLS;
  return {
    nest,
    layer,
    sectionW,
    sectionD,
    wa,
    ha,
    soil: new Uint8Array(wa * ha),
    mark: new Uint8Array(wa * ha),
    rooms: [],
  };
}

/** Merge a decoded message into the mirror; the room table is replaced. */
export function applySoil(mirror: SoilMirror, m: SoilMessage): void {
  if (m.nest !== mirror.nest || m.sectionW !== mirror.sectionW || m.sectionD !== mirror.sectionD)
    throw new Error('soil message does not match the mirror');
  for (const c of m.chunks) {
    for (let row = 0; row < SOIL_CHUNK_CELLS; row++) {
      const dst = (c.cy * SOIL_CHUNK_CELLS + row) * mirror.wa + c.cx * SOIL_CHUNK_CELLS;
      const src = row * SOIL_CHUNK_CELLS;
      mirror.soil.set(c.soil.subarray(src, src + SOIL_CHUNK_CELLS), dst);
      mirror.mark.set(c.mark.subarray(src, src + SOIL_CHUNK_CELLS), dst);
    }
  }
  mirror.rooms = m.rooms.map((r) => ({ ...r }));
}

/** Cell `(x, y)` of a mirror, section coordinates (`y` from -32). Outside: BEDROCK, mark 0. */
export function soilMirrorCell(
  mirror: SoilMirror,
  x: number,
  y: number,
): { soil: number; mark: number } {
  const ry = y + SOIL_HEADROOM_CELLS;
  if (x < 0 || x >= mirror.wa || ry < 0 || ry >= mirror.ha)
    return { soil: packSoilCell(Material.BEDROCK, GRAINS_PER_CELL), mark: 0 };
  const i = ry * mirror.wa + x;
  return { soil: mirror.soil[i] as number, mark: mirror.mark[i] as number };
}
