/**
 * Food piles of a biome run (ADR-009 5.3, ADR-012 G1): the biome's `pileRules` placed on the
 * generated terrain at load. A pile goes on a free cell: not blocking, not WATER and no water at
 * tick 0. Draws are `rand(seed, WORLDGEN, 0, ruleIndex x 256 + k, j)`.
 */
import type { PileDef } from '@formicarium/data';
import { cosQ14At, sinQ14At } from '../detmath/angle.ts';
import { rand, systemKey, SystemId } from '../rng.ts';
import type { RuntimeTerrain } from '../runtime/terrain.ts';
import { SURFACE_NAMES } from '../runtime/terrain.ts';
import { Feature, OBJECT_WORDS, PILE_RING_STEP_PU } from './constants.ts';
import { inRegion, regionCells, type CellRegion } from './generate.ts';
import type { TerrainPlanes } from './planes.ts';

const WORLDGEN = systemKey(SystemId.WORLDGEN, 0);
/** Draws 0 and 1 belong to the founders (`spawnFounders` uses the same entity range). */
const FIRST_DRAW = 4;
const ATTEMPTS = 8;
const PU_PER_CM = 256;
const scale32 = (u: number, n: number): number => Math.floor((u * n) / 4_294_967_296);

interface Placed {
  x: number;
  y: number;
  r: number;
}

/** True when the cell holds no blocking kind, no WATER and no water at tick 0. */
function freeCell(rt: RuntimeTerrain, p: TerrainPlanes, tx: number, ty: number): boolean {
  if (tx < 0 || ty < 0 || tx >= p.tw || ty >= p.th) return false;
  const i = ty * p.tw + tx;
  const k = p.feature[i] as number;
  if (rt.blocks[k] === 1 || k === Feature.WATER) return false;
  const e = (ty >> 3) * p.ew + (tx >> 3);
  const w = p.waterHq[e] as number;
  return w === 0 || (p.groundHq[e] as number) + w <= (p.heightHq[i] as number);
}

function clear(placed: readonly Placed[], x: number, y: number, r: number): boolean {
  for (const o of placed) {
    const dx = x - o.x;
    const dy = y - o.y;
    const reach = r + o.r;
    if (dx * dx + dy * dy < reach * reach) return false;
  }
  return true;
}

/**
 * The piles of the biome's rules, in rule order. `entranceXPu`/`entranceYPu` is the first nest
 * entrance (the distance rules measure from it).
 */
export function placePiles(
  rt: RuntimeTerrain,
  p: TerrainPlanes,
  entranceXPu: number,
  entranceYPu: number,
): PileDef[] {
  const biome = rt.biome;
  const seed = rt.seed;
  const out: PileDef[] = [];
  const placed: Placed[] = [{ x: entranceXPu, y: entranceYPu, r: 0 }];
  const regionByName = new Map<string, CellRegion>();
  for (const r of biome.regions) regionByName.set(r.name, regionCells(r, p.tw, p.th));
  const kindId = new Map<string, number>();
  SURFACE_NAMES.forEach((n, i) => kindId.set(n, i));

  const add = (rule: (typeof biome.pileRules)[number], xPu: number, yPu: number): void => {
    out.push({
      xCm: xPu / PU_PER_CM,
      yCm: yPu / PU_PER_CM,
      radiusCm: rule.radiusCm,
      food: rule.food,
      stockUg: rule.stockUg,
      renewUgPerGameDay: rule.renewUgPerGameDay,
      capUg: rule.capUg,
      qualityQ8: rule.qualityQ8,
    });
    placed.push({ x: xPu, y: yPu, r: rule.radiusCm * PU_PER_CM });
  };

  biome.pileRules.forEach((rule, ri) => {
    const region =
      rule.region === 'any'
        ? ({ x0: 0, y0: 0, x1: p.tw, y1: p.th, ellipse: false } as CellRegion)
        : (regionByName.get(rule.region) as CellRegion);
    const rPu = rule.radiusCm * PU_PER_CM;
    if (rule.nearKind !== undefined) {
      // one group at each object of the kind, in object-list order: the first free cell found on
      // rings of growing radius around the object's disc, east first, counter-clockwise
      const want = kindId.get(rule.nearKind) as number;
      for (let o = 0; o < p.objectCount; o++) {
        if (p.objects[o * OBJECT_WORDS] !== want) continue;
        const ox = p.objects[o * OBJECT_WORDS + 1] as number;
        const oy = p.objects[o * OBJECT_WORDS + 2] as number;
        const rad = p.objects[o * OBJECT_WORDS + 5] as number;
        for (let n = 0; n < (rule.perObjectCount as number); n++) {
          const pos = ringSearch(rt, p, placed, ox, oy, rad + rPu, rPu, region);
          if (pos !== null) add(rule, pos[0] as number, pos[1] as number);
        }
      }
      return;
    }
    const min = rule.distanceMinCm as number;
    const max = rule.distanceMaxCm as number;
    for (let k = 0; k < (rule.pileCount as number); k++) {
      let done = false;
      for (let j = 0; j < ATTEMPTS && !done; j++) {
        const d =
          min + scale32(rand(seed, WORLDGEN, 0, ri * 256 + k, FIRST_DRAW + 2 * j), max - min + 1);
        const a = rand(seed, WORLDGEN, 0, ri * 256 + k, FIRST_DRAW + 2 * j + 1) >>> 20;
        const x = entranceXPu + Math.floor((d * PU_PER_CM * cosQ14At(a) + 8192) / 16_384);
        const y = entranceYPu + Math.floor((d * PU_PER_CM * sinQ14At(a) + 8192) / 16_384);
        const tx = x >> 9;
        const ty = y >> 9;
        if (!inRegion(region, tx, ty) || !freeCell(rt, p, tx, ty) || !clear(placed, x, y, rPu))
          continue;
        add(rule, x, y);
        done = true;
      }
      if (!done) {
        // the first free cell in scan order inside the region, else anywhere
        const pos = scan(rt, p, placed, rPu, region) ?? scan(rt, p, placed, rPu, null);
        if (pos !== null) add(rule, pos[0] as number, pos[1] as number);
      }
    }
  });
  return out;
}

function scan(
  rt: RuntimeTerrain,
  p: TerrainPlanes,
  placed: readonly Placed[],
  rPu: number,
  region: CellRegion | null,
): [number, number] | null {
  for (let ty = 0; ty < p.th; ty++)
    for (let tx = 0; tx < p.tw; tx++) {
      if (region !== null && !inRegion(region, tx, ty)) continue;
      const x = tx * 512 + 256;
      const y = ty * 512 + 256;
      if (freeCell(rt, p, tx, ty) && clear(placed, x, y, rPu)) return [x, y];
    }
  return null;
}

/** Rings of growing radius (8 cm steps), 16 points each, east first, counter-clockwise. */
function ringSearch(
  rt: RuntimeTerrain,
  p: TerrainPlanes,
  placed: readonly Placed[],
  ox: number,
  oy: number,
  startPu: number,
  rPu: number,
  region: CellRegion,
): [number, number] | null {
  void region;
  const maxRing = Math.max(p.tw, p.th) * 512;
  for (let ring = startPu; ring <= maxRing; ring += PILE_RING_STEP_PU) {
    for (let k = 0; k < 16; k++) {
      const a = k * 256; // 16 steps of 22.5 degrees in the 4096-step angle domain
      const x = ox + Math.floor((ring * cosQ14At(a) + 8192) / 16_384);
      const y = oy + Math.floor((ring * sinQ14At(a) + 8192) / 16_384);
      const tx = x >> 9;
      const ty = y >> 9;
      if (freeCell(rt, p, tx, ty) && clear(placed, x, y, rPu)) return [x, y];
    }
  }
  return null;
}
