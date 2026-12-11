/**
 * Deterministic terrain-v1 fixture builder (ADR-012 section 5, lane P3). Client lanes (W-TER stub,
 * R2D-TER, R3D) build against it, or against the committed files in
 * `packages/protocol/fixtures/terrain-v1/`, which a test keeps equal to this output, before the sim
 * streams terrain. It is not the sim generator and its heights are not the sim's.
 *
 * Variant `hills`: a 200 x 140 cell (400 x 280 cm) garden with smooth hills (integer triangle
 * waves, no random numbers), a round pond (WATER, lowered, four environment cells deep in water),
 * a stone dome, a log and two trunks (kind 18, height only in the object list). Environment grid
 * 25 x 18.
 */
import {
  FeatureKind,
  TERRAIN_CELL_PU,
  TERRAIN_CHUNK_AREA,
  TERRAIN_CHUNK_CELLS,
  TERRAIN_ENV_CELLS,
  encodeTerrain,
  encodeWater,
  splitTerrainChunks,
  terrainChunkGrid,
  type TerrainChunkInput,
  type TerrainObject,
} from './terrain.ts';

export type TerrainFixtureVariant = 'hills';

export const FIXTURE_TERRAIN = {
  biomeIndex: 0,
  tw: 200,
  th: 140,
  ew: 25,
  eh: 18,
  digestA: 0x1badb002,
  digestB: -0x21524111,
} as const;

const POND = { cx: 60, cy: 50, r: 12, lowerHq: 800 } as const;
const STONE = { cx: 150, cy: 40, r: 6, heightHq: 600 } as const;
const LOG = { x0: 100, y0: 100, x1: 124, y1: 104 } as const;
const TRUNKS = [
  { cx: 30, cy: 110, r: 4 },
  { cx: 170, cy: 105, r: 5 },
] as const;

const tri = (n: number, period: number, amp: number): number => {
  const p = ((n % period) + period) % period;
  const half = period >> 1;
  return ((p < half ? p : period - p) * amp) / half;
};

const inDisc = (x: number, y: number, cx: number, cy: number, r: number): boolean =>
  (x - cx) * (x - cx) + (y - cy) * (y - cy) <= r * r;

/** Height in 1/4 mm of cell (x, y). */
export function terrainFixtureHeight(
  _variant: TerrainFixtureVariant,
  x: number,
  y: number,
): number {
  let h = 4000 + Math.floor(tri(x, 96, 1200) + tri(y, 64, 800));
  if (inDisc(x, y, POND.cx, POND.cy, POND.r)) h -= POND.lowerHq;
  if (inDisc(x, y, STONE.cx, STONE.cy, STONE.r)) {
    const d2 = (x - STONE.cx) * (x - STONE.cx) + (y - STONE.cy) * (y - STONE.cy);
    h += Math.floor((STONE.heightHq * (STONE.r * STONE.r - d2)) / (STONE.r * STONE.r));
  }
  return h;
}

/** Feature kind of cell (x, y). */
export function terrainFixtureFeature(
  _variant: TerrainFixtureVariant,
  x: number,
  y: number,
): number {
  if (inDisc(x, y, POND.cx, POND.cy, POND.r)) return FeatureKind.WATER;
  if (inDisc(x, y, STONE.cx, STONE.cy, STONE.r)) return FeatureKind.STONE;
  if (x >= LOG.x0 && x < LOG.x1 && y >= LOG.y0 && y < LOG.y1) return FeatureKind.LOG;
  for (const t of TRUNKS) if (inDisc(x, y, t.cx, t.cy, t.r)) return FeatureKind.TRUNK;
  return terrainFixtureHeight('hills', x, y) > 5000 ? FeatureKind.BARE : FeatureKind.SHORT_GRASS;
}

function chunkAt(variant: TerrainFixtureVariant, cx: number, cy: number): TerrainChunkInput {
  const height = new Uint16Array(TERRAIN_CHUNK_AREA);
  const feature = new Uint8Array(TERRAIN_CHUNK_AREA);
  for (let ly = 0; ly < TERRAIN_CHUNK_CELLS; ly++)
    for (let lx = 0; lx < TERRAIN_CHUNK_CELLS; lx++) {
      const x = cx * TERRAIN_CHUNK_CELLS + lx;
      const y = cy * TERRAIN_CHUNK_CELLS + ly;
      if (x >= FIXTURE_TERRAIN.tw || y >= FIXTURE_TERRAIN.th) continue; // edge padding stays 0
      height[ly * TERRAIN_CHUNK_CELLS + lx] = terrainFixtureHeight(variant, x, y);
      feature[ly * TERRAIN_CHUNK_CELLS + lx] = terrainFixtureFeature(variant, x, y);
    }
  return { cx, cy, height, feature };
}

const pu = (cell: number): number => cell * TERRAIN_CELL_PU;

export function terrainFixtureObjects(): TerrainObject[] {
  const out: TerrainObject[] = [
    {
      kind: FeatureKind.STONE,
      x: pu(STONE.cx),
      y: pu(STONE.cy),
      x2: pu(STONE.cx),
      y2: pu(STONE.cy),
      radiusPu: pu(STONE.r),
      heightHq: STONE.heightHq,
      variant: 17,
    },
    {
      kind: FeatureKind.LOG,
      x: pu(LOG.x0),
      y: pu(LOG.y0 + 2),
      x2: pu(LOG.x1),
      y2: pu(LOG.y0 + 2),
      radiusPu: pu(2),
      heightHq: 500,
      variant: 3,
    },
  ];
  TRUNKS.forEach((t, i) =>
    out.push({
      kind: FeatureKind.TRUNK,
      x: pu(t.cx),
      y: pu(t.cy),
      x2: pu(t.cx),
      y2: pu(t.cy),
      radiusPu: pu(t.r),
      heightHq: 60_000 - i * 9000,
      variant: 40 + i,
    }),
  );
  return out;
}

/** The messages of one full send, in order (one part at this size). */
export function buildTerrainFixtureParts(variant: TerrainFixtureVariant): ArrayBuffer[] {
  const grid = terrainChunkGrid(FIXTURE_TERRAIN.tw, FIXTURE_TERRAIN.th);
  const all: TerrainChunkInput[] = [];
  for (let cy = 0; cy < grid.chunksY; cy++)
    for (let cx = 0; cx < grid.chunksX; cx++) all.push(chunkAt(variant, cx, cy));
  const parts = splitTerrainChunks(all.length);
  return parts.map((p, i) =>
    encodeTerrain({
      ...FIXTURE_TERRAIN,
      partIndex: i,
      partCount: parts.length,
      chunks: all.slice(p.first, p.first + p.count),
      objects: i === parts.length - 1 ? terrainFixtureObjects() : [],
    }),
  );
}

/** The `water` message: the pond's environment cells hold 400 hq of water. */
export function buildWaterFixture(variant: TerrainFixtureVariant): ArrayBuffer {
  void variant;
  const { ew, eh } = FIXTURE_TERRAIN;
  const depthHq = new Uint16Array(ew * eh);
  let wet = 0;
  for (let ey = 0; ey < eh; ey++)
    for (let ex = 0; ex < ew; ex++) {
      const x = ex * TERRAIN_ENV_CELLS + (TERRAIN_ENV_CELLS >> 1);
      const y = ey * TERRAIN_ENV_CELLS + (TERRAIN_ENV_CELLS >> 1);
      if (inDisc(x, y, POND.cx, POND.cy, POND.r)) {
        depthHq[ey * ew + ex] = 400;
        wet++;
      }
    }
  return encodeWater({ ew, eh, wetCellCount: wet, depthHq });
}
