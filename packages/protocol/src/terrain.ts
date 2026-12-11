/**
 * `terrain` and `water` messages and the biome and feature-kind ids (ADR-012 section 5, protocol
 * 6, lane P3). The worker sends `{ type: 'terrain', buffer }` after `world` when `ready.terrain`
 * is true, and again after `loaded`; it sends `{ type: 'water', tick, buffer }` at most at 2 Hz
 * while the water plane changed. Both are static or slow, not per tick, but the readers still copy
 * nothing: chunk planes and the water plane are views into the received buffer.
 *
 * `terrain` format 1 (little-endian, 4-byte aligned throughout):
 *
 * ```
 * Int32 header (16 words): [format 1, biomeIndex, Tw, Th, Ew, Eh, cellPu 512, envCells 8,
 *                           chunkCount, objectCount, partIndex, partCount, digestA, digestB, 0, 0]
 * per chunk:   i32 cx, i32 cy, Uint16[4096] heightHq, Uint8[4096] feature (row-major)   (12,296 bytes)
 * objects:     (last part only) per object 8 x i32: kind, x, y, x2, y2, radiusPu, heightHq, variant
 * ```
 *
 * Decisions where the ADR is silent (recorded in the ADR-012 addendum "P3 as built"):
 * - `Tw`/`Th` are terrain cells (2 cm), `Ew`/`Eh` environment cells (16 cm, `ceil(T / 8)`); both
 *   are checked. A world is at most 2,048 cells a side (the 4,096 cm log bound), so at most 1,024
 *   chunks and 16 parts. Chunk `(cx, cy)` covers cells `cx * 64 ..` and `cy * 64 ..`; the cells of
 *   an edge chunk beyond the world are 0 (height 0, feature BARE) and are ignored by the mirror.
 * - `partIndex` runs `0 .. partCount - 1`; a full send is all parts in order. Only the last part
 *   has `objectCount > 0` (and may have `chunkCount` 0). Every part repeats the same header
 *   fields (biome, sizes, digests). A repeated send replaces the previous one.
 * - Object `kind` is a `FeatureKind` id (stone, log, root, plant, tall grass, wall, trunk);
 *   `x, y, x2, y2, radiusPu` are pu in the world frame, `heightHq` is the view height in 1/4 mm
 *   (for TRUNK the only height, ADR-012 addendum G1), `variant` is 0..255. A disc object has
 *   `x2 = x`, `y2 = y`.
 * - `digestA/B` are the sim's static plane digest words as signed i32; the client treats them as
 *   opaque (a cache key and a change check).
 *
 * `water` format 1: Int32 `[format 1, Ew, Eh, wetCellCount]`, then `Uint16[Ew * Eh]` water depth
 * above ground in 1/4 mm (`hq`), row-major. The byte length is `16 + 2 * Ew * Eh` and is not always
 * a multiple of 4.
 */

export const TERRAIN_FORMAT = 1;
export const WATER_FORMAT = 1;
export const TERRAIN_HEADER_WORDS = 16;
export const TERRAIN_CHUNK_CELLS = 64;
export const TERRAIN_CHUNK_AREA = TERRAIN_CHUNK_CELLS * TERRAIN_CHUNK_CELLS; // 4,096
/** Bytes of one chunk record: two i32 coordinates, the height plane and the feature plane. */
export const TERRAIN_CHUNK_BYTES = 8 + 3 * TERRAIN_CHUNK_AREA; // 12,296
export const TERRAIN_OBJECT_WORDS = 8;
export const MAX_TERRAIN_CHUNKS_PER_PART = 64;
export const MAX_TERRAIN_OBJECTS = 4096;
/** Largest world side in terrain cells (4,096 cm at 2 cm, the WebGL2 minimum texture size). */
export const MAX_TERRAIN_CELLS = 2048;
/** Terrain cell size in pu (2 cm) and environment cell size in terrain cells (16 cm). */
export const TERRAIN_CELL_PU = 512;
export const TERRAIN_ENV_CELLS = 8;
export const WATER_HEADER_WORDS = 4;

/** Biome ids, indices fixed forever (ADR-012 section 5); the data package's biome files agree. */
export const BIOME_IDS = ['garden', 'forest_floor', 'steppe', 'urban'] as const;
export type BiomeId = (typeof BIOME_IDS)[number];

/** Index of a biome id in `BIOME_IDS`, or -1. */
export function biomeIndexOf(id: string): number {
  for (let i = 0; i < BIOME_IDS.length; i++) if (BIOME_IDS[i] === id) return i;
  return -1;
}

/** Feature kind ids (`surfaces.json`, ADR-012 section 2.3), fixed forever; 19..63 are reserved. */
export const FeatureKind = {
  BARE: 0,
  SHORT_GRASS: 1,
  TALL_GRASS: 2,
  LEAF_LITTER: 3,
  NEEDLE_LITTER: 4,
  MOSS: 5,
  STONE: 6,
  GRAVEL: 7,
  SAND: 8,
  LOG: 9,
  ROOT: 10,
  PLANT: 11,
  PAVING: 12,
  CRACK: 13,
  WALL: 14,
  FLOOR: 15,
  WATER: 16,
  DRY_CRUST: 17,
  TRUNK: 18,
} as const;
/** Number of defined feature kinds (ids 0..18). */
export const FEATURE_KIND_COUNT = 19;
/** Largest feature kind id an object may carry (the id space is 6 bits). */
export const MAX_FEATURE_KIND = 63;

export interface TerrainChunkInput {
  cx: number;
  cy: number;
  /** 4,096 heights in 1/4 mm, row-major. */
  height: Uint16Array;
  /** 4,096 feature kind ids, row-major. */
  feature: Uint8Array;
}

export interface TerrainObject {
  kind: number;
  x: number;
  y: number;
  x2: number;
  y2: number;
  radiusPu: number;
  heightHq: number;
  variant: number;
}

/** One `terrain` message (one part of a send). */
export interface TerrainPartInput {
  biomeIndex: number;
  tw: number;
  th: number;
  ew: number;
  eh: number;
  digestA: number;
  digestB: number;
  partIndex: number;
  partCount: number;
  chunks: readonly TerrainChunkInput[];
  /** Only in the last part. */
  objects: readonly TerrainObject[];
}

export interface TerrainMessage extends TerrainPartInput {
  chunks: TerrainChunkInput[];
  objects: TerrainObject[];
}

export interface TerrainReader {
  biomeIndex: number;
  tw: number;
  th: number;
  ew: number;
  eh: number;
  digestA: number;
  digestB: number;
  partIndex: number;
  partCount: number;
  chunkCount: number;
  objectCount: number;
  /** Planes are views into the buffer. */
  chunk(i: number): TerrainChunkInput;
  object(i: number): TerrainObject;
}

export function terrainChunkGrid(tw: number, th: number): { chunksX: number; chunksY: number } {
  return {
    chunksX: Math.ceil(tw / TERRAIN_CHUNK_CELLS),
    chunksY: Math.ceil(th / TERRAIN_CHUNK_CELLS),
  };
}

/** Environment grid size for a terrain size. */
export function terrainEnvSize(tw: number, th: number): { ew: number; eh: number } {
  return { ew: Math.ceil(tw / TERRAIN_ENV_CELLS), eh: Math.ceil(th / TERRAIN_ENV_CELLS) };
}

export function terrainMessageBytes(chunkCount: number, objectCount: number): number {
  return (
    TERRAIN_HEADER_WORDS * 4 +
    chunkCount * TERRAIN_CHUNK_BYTES +
    objectCount * TERRAIN_OBJECT_WORDS * 4
  );
}

/** Split `n` chunks into parts of at most 64: `[{ first, count }]`. Zero chunks is one empty part. */
export function splitTerrainChunks(n: number): { first: number; count: number }[] {
  const out: { first: number; count: number }[] = [];
  for (let first = 0; first < n; first += MAX_TERRAIN_CHUNKS_PER_PART)
    out.push({ first, count: Math.min(MAX_TERRAIN_CHUNKS_PER_PART, n - first) });
  if (out.length === 0) out.push({ first: 0, count: 0 });
  return out;
}

function checkHeader(
  biome: number,
  tw: number,
  th: number,
  ew: number,
  eh: number,
  chunks: number,
  objects: number,
  partIndex: number,
  partCount: number,
): void {
  if (!Number.isInteger(biome) || biome < 0 || biome >= BIOME_IDS.length)
    throw new Error('bad terrain message: biome index');
  if (
    !Number.isInteger(tw) ||
    !Number.isInteger(th) ||
    tw < 1 ||
    th < 1 ||
    tw > MAX_TERRAIN_CELLS ||
    th > MAX_TERRAIN_CELLS
  )
    throw new Error('bad terrain message: size');
  if (ew !== Math.ceil(tw / TERRAIN_ENV_CELLS) || eh !== Math.ceil(th / TERRAIN_ENV_CELLS))
    throw new Error('bad terrain message: environment size');
  const grid = terrainChunkGrid(tw, th);
  const maxParts = Math.ceil((grid.chunksX * grid.chunksY) / MAX_TERRAIN_CHUNKS_PER_PART);
  if (!Number.isInteger(partCount) || partCount < 1 || partCount > Math.max(1, maxParts))
    throw new Error('bad terrain message: part count');
  if (!Number.isInteger(partIndex) || partIndex < 0 || partIndex >= partCount)
    throw new Error('bad terrain message: part index');
  if (!Number.isInteger(chunks) || chunks < 0 || chunks > MAX_TERRAIN_CHUNKS_PER_PART)
    throw new Error('bad terrain message: chunk count');
  if (!Number.isInteger(objects) || objects < 0 || objects > MAX_TERRAIN_OBJECTS)
    throw new Error('bad terrain message: object count');
  if (objects > 0 && partIndex !== partCount - 1)
    throw new Error('bad terrain message: objects only in the last part');
}

function checkChunkCoord(cx: number, cy: number, tw: number, th: number, what: string): void {
  const grid = terrainChunkGrid(tw, th);
  if (
    !Number.isInteger(cx) ||
    !Number.isInteger(cy) ||
    cx < 0 ||
    cx >= grid.chunksX ||
    cy < 0 ||
    cy >= grid.chunksY
  )
    throw new Error(`${what}: chunk outside the world`);
}

export function encodeTerrain(m: TerrainPartInput): ArrayBuffer {
  checkHeader(
    m.biomeIndex,
    m.tw,
    m.th,
    m.ew,
    m.eh,
    m.chunks.length,
    m.objects.length,
    m.partIndex,
    m.partCount,
  );
  const buffer = new ArrayBuffer(terrainMessageBytes(m.chunks.length, m.objects.length));
  const h = new Int32Array(buffer, 0, TERRAIN_HEADER_WORDS);
  h[0] = TERRAIN_FORMAT;
  h[1] = m.biomeIndex;
  h[2] = m.tw;
  h[3] = m.th;
  h[4] = m.ew;
  h[5] = m.eh;
  h[6] = TERRAIN_CELL_PU;
  h[7] = TERRAIN_ENV_CELLS;
  h[8] = m.chunks.length;
  h[9] = m.objects.length;
  h[10] = m.partIndex;
  h[11] = m.partCount;
  h[12] = m.digestA | 0;
  h[13] = m.digestB | 0;
  const seen = new Set<number>();
  let at = TERRAIN_HEADER_WORDS * 4;
  for (const c of m.chunks) {
    checkChunkCoord(c.cx, c.cy, m.tw, m.th, 'terrain');
    const key = c.cy * 4096 + c.cx;
    if (seen.has(key)) throw new Error('duplicate terrain chunk');
    seen.add(key);
    if (c.height.length !== TERRAIN_CHUNK_AREA || c.feature.length !== TERRAIN_CHUNK_AREA)
      throw new Error('terrain chunk planes must have 4096 cells');
    const ci = new Int32Array(buffer, at, 2);
    ci[0] = c.cx;
    ci[1] = c.cy;
    new Uint16Array(buffer, at + 8, TERRAIN_CHUNK_AREA).set(c.height);
    new Uint8Array(buffer, at + 8 + 2 * TERRAIN_CHUNK_AREA, TERRAIN_CHUNK_AREA).set(c.feature);
    at += TERRAIN_CHUNK_BYTES;
  }
  for (const o of m.objects) {
    if (!Number.isInteger(o.kind) || o.kind < 0 || o.kind > MAX_FEATURE_KIND)
      throw new Error('terrain object kind');
    if (!Number.isInteger(o.heightHq) || o.heightHq < 0 || o.heightHq > 0xffff)
      throw new Error('terrain object height');
    if (!Number.isInteger(o.variant) || o.variant < 0 || o.variant > 255)
      throw new Error('terrain object variant');
    if (!Number.isInteger(o.radiusPu) || o.radiusPu < 0) throw new Error('terrain object radius');
    const w = new Int32Array(buffer, at, TERRAIN_OBJECT_WORDS);
    w[0] = o.kind;
    w[1] = o.x;
    w[2] = o.y;
    w[3] = o.x2;
    w[4] = o.y2;
    w[5] = o.radiusPu;
    w[6] = o.heightHq;
    w[7] = o.variant;
    at += TERRAIN_OBJECT_WORDS * 4;
  }
  return buffer;
}

/**
 * Validate the framing of a `terrain` buffer and return a reader over it. Throws on a bad format,
 * size, fixed words (cell size 512, 8 cells per environment cell, reserved words 0), counts out of
 * range, a length that disagrees with the counts, chunk coordinates outside the world, or
 * duplicate chunks. Chunk planes are views into `buffer`.
 */
export function readTerrain(buffer: ArrayBuffer): TerrainReader {
  if (buffer.byteLength < TERRAIN_HEADER_WORDS * 4 || buffer.byteLength % 4 !== 0)
    throw new Error('bad terrain message: size');
  const h = new Int32Array(buffer, 0, TERRAIN_HEADER_WORDS);
  if (h[0] !== TERRAIN_FORMAT) throw new Error(`bad terrain message: format ${String(h[0])}`);
  if (h[6] !== TERRAIN_CELL_PU || h[7] !== TERRAIN_ENV_CELLS)
    throw new Error('bad terrain message: cell size');
  if (h[14] !== 0 || h[15] !== 0) throw new Error('bad terrain message: reserved word');
  const biomeIndex = h[1] as number;
  const tw = h[2] as number;
  const th = h[3] as number;
  const ew = h[4] as number;
  const eh = h[5] as number;
  const chunkCount = h[8] as number;
  const objectCount = h[9] as number;
  const partIndex = h[10] as number;
  const partCount = h[11] as number;
  checkHeader(biomeIndex, tw, th, ew, eh, chunkCount, objectCount, partIndex, partCount);
  if (buffer.byteLength !== terrainMessageBytes(chunkCount, objectCount))
    throw new Error('bad terrain message: length');
  const seen = new Set<number>();
  for (let i = 0; i < chunkCount; i++) {
    const ci = new Int32Array(buffer, TERRAIN_HEADER_WORDS * 4 + i * TERRAIN_CHUNK_BYTES, 2);
    const cx = ci[0] as number;
    const cy = ci[1] as number;
    checkChunkCoord(cx, cy, tw, th, 'bad terrain message');
    const key = cy * 4096 + cx;
    if (seen.has(key)) throw new Error('bad terrain message: duplicate chunk');
    seen.add(key);
  }
  const objectsAt = TERRAIN_HEADER_WORDS * 4 + chunkCount * TERRAIN_CHUNK_BYTES;
  return {
    biomeIndex,
    tw,
    th,
    ew,
    eh,
    digestA: h[12] as number,
    digestB: h[13] as number,
    partIndex,
    partCount,
    chunkCount,
    objectCount,
    chunk(i: number): TerrainChunkInput {
      if (!Number.isInteger(i) || i < 0 || i >= chunkCount) throw new Error('terrain chunk index');
      const at = TERRAIN_HEADER_WORDS * 4 + i * TERRAIN_CHUNK_BYTES;
      const ci = new Int32Array(buffer, at, 2);
      return {
        cx: ci[0] as number,
        cy: ci[1] as number,
        height: new Uint16Array(buffer, at + 8, TERRAIN_CHUNK_AREA),
        feature: new Uint8Array(buffer, at + 8 + 2 * TERRAIN_CHUNK_AREA, TERRAIN_CHUNK_AREA),
      };
    },
    object(i: number): TerrainObject {
      if (!Number.isInteger(i) || i < 0 || i >= objectCount)
        throw new Error('terrain object index');
      const w = new Int32Array(
        buffer,
        objectsAt + i * TERRAIN_OBJECT_WORDS * 4,
        TERRAIN_OBJECT_WORDS,
      );
      return {
        kind: w[0] as number,
        x: w[1] as number,
        y: w[2] as number,
        x2: w[3] as number,
        y2: w[4] as number,
        radiusPu: w[5] as number,
        heightHq: w[6] as number,
        variant: w[7] as number,
      };
    },
  };
}

/** Decode one part (chunk planes are views into `buffer`). */
export function decodeTerrain(buffer: ArrayBuffer): TerrainMessage {
  const r = readTerrain(buffer);
  const chunks: TerrainChunkInput[] = [];
  for (let i = 0; i < r.chunkCount; i++) chunks.push(r.chunk(i));
  const objects: TerrainObject[] = [];
  for (let i = 0; i < r.objectCount; i++) objects.push(r.object(i));
  return {
    biomeIndex: r.biomeIndex,
    tw: r.tw,
    th: r.th,
    ew: r.ew,
    eh: r.eh,
    digestA: r.digestA,
    digestB: r.digestB,
    partIndex: r.partIndex,
    partCount: r.partCount,
    chunks,
    objects,
  };
}

/**
 * Client-side mirror of a terrain send: world-size height and feature planes (`tw * th`, row-major,
 * cropped to the world) and the object list. Used by the stub, the renderers' stores and tests.
 */
export interface TerrainMirror {
  biomeIndex: number;
  tw: number;
  th: number;
  ew: number;
  eh: number;
  digestA: number;
  digestB: number;
  heightHq: Uint16Array;
  feature: Uint8Array;
  objects: TerrainObject[];
  partCount: number;
  /** Parts applied since the last part 0. */
  partsSeen: number;
  /** All parts of the current send were applied (the planes and objects are whole). */
  complete: boolean;
}

export function createTerrainMirror(
  head: Pick<TerrainPartInput, 'biomeIndex' | 'tw' | 'th' | 'ew' | 'eh'>,
): TerrainMirror {
  checkHeader(head.biomeIndex, head.tw, head.th, head.ew, head.eh, 0, 0, 0, 1);
  return {
    biomeIndex: head.biomeIndex,
    tw: head.tw,
    th: head.th,
    ew: head.ew,
    eh: head.eh,
    digestA: 0,
    digestB: 0,
    heightHq: new Uint16Array(head.tw * head.th),
    feature: new Uint8Array(head.tw * head.th),
    objects: [],
    partCount: 0,
    partsSeen: 0,
    complete: false,
  };
}

/**
 * Merge one part into the mirror. Parts must arrive in order; part 0 starts a new send (objects
 * and the part counter reset, the planes are overwritten chunk by chunk). A part that does not
 * follow the previous one throws. A change of world size or biome needs a new mirror.
 */
export function applyTerrain(mirror: TerrainMirror, m: TerrainPartInput): void {
  if (m.tw !== mirror.tw || m.th !== mirror.th || m.biomeIndex !== mirror.biomeIndex)
    throw new Error('terrain part does not match the mirror');
  if (m.partIndex === 0) {
    mirror.partsSeen = 0;
    mirror.objects = [];
    mirror.complete = false;
  } else if (m.partIndex !== mirror.partsSeen) {
    throw new Error('terrain part out of order');
  }
  mirror.partCount = m.partCount;
  mirror.digestA = m.digestA;
  mirror.digestB = m.digestB;
  for (const c of m.chunks) {
    const x0 = c.cx * TERRAIN_CHUNK_CELLS;
    const y0 = c.cy * TERRAIN_CHUNK_CELLS;
    const w = Math.min(TERRAIN_CHUNK_CELLS, mirror.tw - x0);
    const hh = Math.min(TERRAIN_CHUNK_CELLS, mirror.th - y0);
    for (let y = 0; y < hh; y++) {
      const src = y * TERRAIN_CHUNK_CELLS;
      const dst = (y0 + y) * mirror.tw + x0;
      mirror.heightHq.set(c.height.subarray(src, src + w), dst);
      mirror.feature.set(c.feature.subarray(src, src + w), dst);
    }
  }
  if (m.objects.length > 0) mirror.objects = m.objects.map((o) => ({ ...o }));
  mirror.partsSeen = m.partIndex + 1;
  mirror.complete = mirror.partsSeen === m.partCount;
}

export interface WaterMessage {
  ew: number;
  eh: number;
  wetCellCount: number;
  depthHq: Uint16Array;
}

export function waterMessageBytes(ew: number, eh: number): number {
  return WATER_HEADER_WORDS * 4 + ew * eh * 2;
}

function checkWater(ew: number, eh: number, wet: number): void {
  if (
    !Number.isInteger(ew) ||
    !Number.isInteger(eh) ||
    ew < 1 ||
    eh < 1 ||
    ew > MAX_TERRAIN_CELLS / TERRAIN_ENV_CELLS ||
    eh > MAX_TERRAIN_CELLS / TERRAIN_ENV_CELLS
  )
    throw new Error('bad water message: size');
  if (!Number.isInteger(wet) || wet < 0 || wet > ew * eh)
    throw new Error('bad water message: wet cell count');
}

export function encodeWater(m: WaterMessage): ArrayBuffer {
  checkWater(m.ew, m.eh, m.wetCellCount);
  if (m.depthHq.length !== m.ew * m.eh) throw new Error('bad water message: plane length');
  const buffer = new ArrayBuffer(waterMessageBytes(m.ew, m.eh));
  const h = new Int32Array(buffer, 0, WATER_HEADER_WORDS);
  h[0] = WATER_FORMAT;
  h[1] = m.ew;
  h[2] = m.eh;
  h[3] = m.wetCellCount;
  new Uint16Array(buffer, WATER_HEADER_WORDS * 4, m.ew * m.eh).set(m.depthHq);
  return buffer;
}

/** Validate a `water` buffer; `depthHq` is a view into it. */
export function readWater(buffer: ArrayBuffer): WaterMessage {
  if (buffer.byteLength < WATER_HEADER_WORDS * 4) throw new Error('bad water message: size');
  const h = new Int32Array(buffer, 0, WATER_HEADER_WORDS);
  if (h[0] !== WATER_FORMAT) throw new Error(`bad water message: format ${String(h[0])}`);
  const ew = h[1] as number;
  const eh = h[2] as number;
  const wetCellCount = h[3] as number;
  checkWater(ew, eh, wetCellCount);
  if (buffer.byteLength !== waterMessageBytes(ew, eh)) throw new Error('bad water message: length');
  return {
    ew,
    eh,
    wetCellCount,
    depthHq: new Uint16Array(buffer, WATER_HEADER_WORDS * 4, ew * eh),
  };
}

export const decodeWater = readWater;
