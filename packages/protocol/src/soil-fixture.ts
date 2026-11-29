/**
 * Deterministic soil-v1 fixture builder (ADR-006 sections 3 and 11.2, lane M2-P2). Client lanes
 * (F-N) build against it, or against the committed files in `packages/protocol/fixtures/soil-v1/`,
 * which a test keeps equal to this output, before the sim streams soil. It is not a simulation.
 *
 * Nest 0 (layer 2) is a 128 x 96 cm section (4 chunks): a TOPSOIL / CLAY / SAND profile, a few
 * stones and a root, a mound on the ground line, an entrance shaft with a queen chamber (tag
 * QUEEN), a brood chamber (tag BROOD) and a store chamber (tag STORE, its two bottom rows flooded)
 * joined by one-cell tunnels, a half-dug cell, and a DIG_MARKed PUPA chamber still to dig.
 * `step` 1 widens the brood chamber by one column (the `delta` message: one chunk, rooms
 * replaced). Nest 1 (layer 3) is a founding nest on a 64 x 32 cm section: one chunk, a shaft and
 * the first chamber (tag QUEEN). The planes are integer functions of the coordinates; no random
 * numbers.
 */
import { CELL_INFO_WORDS, encodeCellInfo, outsideCellInfo, type CellInfo } from './cell-info.ts';
import {
  GRAINS_PER_CELL,
  MarkBit,
  Material,
  RoomFlag,
  SOIL_CHUNK_CELLS,
  SOIL_HEADROOM_CELLS,
  encodeSoil,
  markBits,
  markTag,
  packMarkCell,
  packSoilCell,
  soilChunkGrid,
  soilGrains,
  soilMaterial,
  type SoilChunkInput,
  type SoilMessage,
  type SoilRoom,
} from './soil.ts';
import { ZoneKind } from './world-objects.ts';

export const FIXTURE_SOIL_NEST0 = { nest: 0, layer: 2, sectionW: 128, sectionD: 96 } as const;
export const FIXTURE_SOIL_NEST1 = { nest: 1, layer: 3, sectionW: 64, sectionD: 32 } as const;
/** x of the left cell of the main entrance shaft of nest 0 (the shaft is 2 cells wide). */
export const FIXTURE_ENTRANCE_CELL_X = 60;

interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
const inRect = (r: Rect, x: number, y: number): boolean =>
  x >= r.x0 && x < r.x1 && y >= r.y0 && y < r.y1;

const SHAFT0: Rect = { x0: 60, y0: 0, x1: 62, y1: 34 };
const QUEEN_ROOM: Rect = { x0: 54, y0: 20, x1: 68, y1: 28 };
const brood = (step: number): Rect => ({ x0: 70, y0: 22, x1: 86 + step, y1: 32 });
const STORE_ROOM: Rect = { x0: 30, y0: 30, x1: 45, y1: 39 };
const TUNNEL_BROOD: Rect = { x0: 68, y0: 24, x1: 70, y1: 25 };
const TUNNEL_STORE: Rect = { x0: 45, y0: 34, x1: 60, y1: 35 };
const PLANNED_PUPA: Rect = { x0: 90, y0: 40, x1: 100, y1: 48 };
const FLOODED_ROWS: Rect = { x0: 30, y0: 37, x1: 45, y1: 39 };
const MOUND: Rect = { x0: 56, y0: -3, x1: 66, y1: 0 };
const ROOT: Rect = { x0: 100, y0: 0, x1: 101, y1: 19 };
const STONES: readonly Rect[] = [
  { x0: 20, y0: 50, x1: 24, y1: 53 },
  { x0: 104, y0: 70, x1: 109, y1: 74 },
  { x0: 76, y0: 80, x1: 79, y1: 82 },
];
const HALF_DUG = { x: 49, y: 36 }; // a cell next to the store tunnel, dug to grains 3 of CLAY (still solid)

const CLEAR = packSoilCell(Material.AIR, 0);

function baseMaterial(y: number): number {
  if (y < 12) return Material.TOPSOIL;
  if (y < 50) return Material.CLAY;
  return Material.SAND;
}

/** Plane bytes of nest 0 at `(x, y)` for `step` 0 or 1 (section coordinates, `y` from -32). */
export function fixtureSoilCell0(
  step: 0 | 1,
  x: number,
  y: number,
): { soil: number; mark: number } {
  const b = brood(step);
  if (x < 0 || x >= FIXTURE_SOIL_NEST0.sectionW || y >= FIXTURE_SOIL_NEST0.sectionD)
    return { soil: packSoilCell(Material.BEDROCK, GRAINS_PER_CELL), mark: 0 };
  if (y < 0) {
    return inRect(MOUND, x, y)
      ? { soil: packSoilCell(Material.LOOSE, GRAINS_PER_CELL), mark: 0 }
      : { soil: CLEAR, mark: 0 };
  }
  const air = (tag: number, wet = 0): { soil: number; mark: number } => ({
    soil: CLEAR,
    mark: packMarkCell(tag, wet),
  });
  if (inRect(QUEEN_ROOM, x, y)) return air(ZoneKind.QUEEN);
  if (inRect(b, x, y)) return air(ZoneKind.BROOD);
  if (inRect(STORE_ROOM, x, y))
    return air(ZoneKind.STORE, inRect(FLOODED_ROWS, x, y) ? MarkBit.WET : 0);
  if (inRect(SHAFT0, x, y) || inRect(TUNNEL_BROOD, x, y) || inRect(TUNNEL_STORE, x, y))
    return air(ZoneKind.GENERAL);
  if (x === HALF_DUG.x && y === HALF_DUG.y)
    return { soil: packSoilCell(Material.CLAY, 3), mark: packMarkCell(0, MarkBit.DIG_MARK) };
  if (inRect(ROOT, x, y)) return { soil: packSoilCell(Material.ROOT, GRAINS_PER_CELL), mark: 0 };
  for (const s of STONES)
    if (inRect(s, x, y)) return { soil: packSoilCell(Material.STONE, GRAINS_PER_CELL), mark: 0 };
  const soil = packSoilCell(baseMaterial(y), GRAINS_PER_CELL);
  if (inRect(PLANNED_PUPA, x, y))
    return { soil, mark: packMarkCell(ZoneKind.PUPA, MarkBit.DIG_MARK) };
  return { soil, mark: 0 };
}

/** Plane bytes of the founding nest 1: a shaft x 30..31 down to y 14, a chamber 24..38 x 14..21. */
export function fixtureSoilCell1(x: number, y: number): { soil: number; mark: number } {
  const { sectionW, sectionD } = FIXTURE_SOIL_NEST1;
  if (x < 0 || x >= sectionW || y >= sectionD)
    return { soil: packSoilCell(Material.BEDROCK, GRAINS_PER_CELL), mark: 0 };
  if (y < 0) return { soil: CLEAR, mark: 0 };
  if (inRect({ x0: 30, y0: 0, x1: 32, y1: 14 }, x, y)) return { soil: CLEAR, mark: 0 };
  if (inRect({ x0: 24, y0: 14, x1: 38, y1: 22 }, x, y))
    return { soil: CLEAR, mark: packMarkCell(ZoneKind.QUEEN, 0) };
  return { soil: packSoilCell(baseMaterial(y), GRAINS_PER_CELL), mark: 0 };
}

function buildChunk(
  cx: number,
  cy: number,
  cell: (x: number, y: number) => { soil: number; mark: number },
): SoilChunkInput {
  const soil = new Uint8Array(SOIL_CHUNK_CELLS * SOIL_CHUNK_CELLS);
  const mark = new Uint8Array(SOIL_CHUNK_CELLS * SOIL_CHUNK_CELLS);
  for (let ly = 0; ly < SOIL_CHUNK_CELLS; ly++) {
    for (let lx = 0; lx < SOIL_CHUNK_CELLS; lx++) {
      const c = cell(cx * SOIL_CHUNK_CELLS + lx, cy * SOIL_CHUNK_CELLS - SOIL_HEADROOM_CELLS + ly);
      soil[ly * SOIL_CHUNK_CELLS + lx] = c.soil;
      mark[ly * SOIL_CHUNK_CELLS + lx] = c.mark;
    }
  }
  return { cx, cy, soil, mark };
}

function roomOf(id: number, tag: number, r: Rect, flags: number, climate: number[]): SoilRoom {
  return {
    id,
    tag,
    cells: (r.x1 - r.x0) * (r.y1 - r.y0),
    x0: r.x0,
    y0: r.y0,
    x1: r.x1,
    y1: r.y1,
    depthCm: (r.y0 + r.y1) >> 1,
    temperatureCQ8: climate[0] as number,
    humidityQ8: climate[1] as number,
    co2Q8: climate[2] as number,
    flags,
  };
}

/** The rooms of nest 0, ids in row-major order of each room's first cell (ADR-006 section 10.1). */
export function fixtureRooms0(step: 0 | 1): SoilRoom[] {
  return [
    roomOf(1, ZoneKind.QUEEN, QUEEN_ROOM, 0, [22 * 256, 150, 20]),
    roomOf(2, ZoneKind.BROOD, brood(step), RoomFlag.PREFERRED_BROOD, [
      25 * 256 + step * 64,
      170,
      28,
    ]),
    roomOf(3, ZoneKind.STORE, STORE_ROOM, RoomFlag.FLOODED | RoomFlag.UNSTABLE_CEILING_MOIST, [
      19 * 256,
      240,
      40,
    ]),
  ];
}

export function fixtureRooms1(): SoilRoom[] {
  return [roomOf(1, ZoneKind.QUEEN, { x0: 24, y0: 14, x1: 38, y1: 22 }, 0, [17 * 256, 140, 12])];
}

/**
 * `delta` is the one-chunk message after the brood chamber was widened; `delta0` is the same
 * chunk before (step 0), so a stub can toggle between them to show live updates; `full1` is
 * the full message after the widening.
 */
export type FixtureSoilKind = 'full' | 'full1' | 'delta' | 'delta0' | 'founding';

/** The message of one fixture kind: full nest 0, a one-chunk delta of nest 0, or nest 1. */
export function fixtureSoilMessage(kind: FixtureSoilKind): SoilMessage {
  if (kind === 'founding') {
    const g = FIXTURE_SOIL_NEST1;
    const grid = soilChunkGrid(g.sectionW, g.sectionD);
    const chunks: SoilChunkInput[] = [];
    for (let cy = 0; cy < grid.chunksY; cy++)
      for (let cx = 0; cx < grid.chunksX; cx++) chunks.push(buildChunk(cx, cy, fixtureSoilCell1));
    return { ...g, chunks, rooms: fixtureRooms1() };
  }
  const g = FIXTURE_SOIL_NEST0;
  const step = kind === 'delta' || kind === 'full1' ? 1 : 0;
  const cell = (x: number, y: number): { soil: number; mark: number } =>
    fixtureSoilCell0(step, x, y);
  const chunks: SoilChunkInput[] = [];
  if (kind === 'full' || kind === 'full1') {
    const grid = soilChunkGrid(g.sectionW, g.sectionD);
    for (let cy = 0; cy < grid.chunksY; cy++)
      for (let cx = 0; cx < grid.chunksX; cx++) chunks.push(buildChunk(cx, cy, cell));
  } else {
    chunks.push(buildChunk(1, 0, cell)); // the brood chamber is in chunk (1, 0)
  }
  return { ...g, chunks, rooms: fixtureRooms0(step) };
}

export const buildSoilFull = (): ArrayBuffer => encodeSoil(fixtureSoilMessage('full'));
export const buildSoilDelta = (): ArrayBuffer => encodeSoil(fixtureSoilMessage('delta'));
export const buildSoilFounding = (): ArrayBuffer => encodeSoil(fixtureSoilMessage('founding'));

/**
 * `cellInfo` words for a cell of nest 0 (step 0). The room is found by rectangle (rooms are
 * rectangles here); EXIT distance is the fixture approximation `|x - 60| + y` for a reachable air
 * cell and -1 for solid cells (a real sim answers with its distance field).
 */
export function fixtureCellInfo(x: number, y: number): CellInfo {
  const g = FIXTURE_SOIL_NEST0;
  if (x < 0 || x >= g.sectionW || y < -SOIL_HEADROOM_CELLS || y >= g.sectionD)
    return outsideCellInfo();
  const c = fixtureSoilCell0(0, x, y);
  const grains = soilGrains(c.soil);
  const room = fixtureRooms0(0).find((r) => inRect(r, x, y));
  const air = grains === 0;
  const bits = markBits(c.mark);
  return {
    material: soilMaterial(c.soil),
    grains,
    tag: markTag(c.mark),
    markBits: bits,
    roomId: room?.id ?? 0,
    flooded: air && (bits & MarkBit.WET) !== 0,
    exitDistanceCm: air && y >= 0 ? Math.abs(x - FIXTURE_ENTRANCE_CELL_X) + y : -1,
    roomCells: room?.cells ?? 0,
    roomDepthCm: room?.depthCm ?? 0,
    roomTemperatureCQ8: room?.temperatureCQ8 ?? 0,
    roomHumidityQ8: room?.humidityQ8 ?? 0,
    roomCo2Q8: room?.co2Q8 ?? 0,
    roomFlags: room?.flags ?? 0,
  };
}

/** Cells probed by the committed `cell-info.json`: shaft, queen room, store (flooded), solid, outside. */
export const FIXTURE_CELL_PROBES: readonly { name: string; x: number; y: number }[] = [
  { name: 'shaft', x: 61, y: 10 },
  { name: 'queenRoom', x: 60, y: 24 },
  { name: 'broodRoom', x: 75, y: 27 },
  { name: 'storeFlooded', x: 35, y: 38 },
  { name: 'clay', x: 10, y: 20 },
  { name: 'plannedPupa', x: 95, y: 44 },
  { name: 'halfDug', x: 49, y: 36 },
  { name: 'mound', x: 60, y: -2 },
  { name: 'outside', x: 200, y: 10 },
];

export function buildCellInfoFixture(): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  for (const p of FIXTURE_CELL_PROBES) {
    out[p.name] = Array.from(
      encodeCellInfo(fixtureCellInfo(p.x, p.y), new Int32Array(CELL_INFO_WORDS)),
    );
  }
  return out;
}
