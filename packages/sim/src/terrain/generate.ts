/**
 * Terrain generation (ADR-012 2.6, G1 to G4, G9): runs once in the installer before tick 0. It
 * may allocate (it is not in the tick) and uses integer maths only. Draws are
 * `rand(seed, WORLDGEN, 0, TERRAIN_KEY + stage x 2^24 + index, draw)`.
 *
 * Stages: 1 relief (octaves, then the steps of G3 with their own draw stage 6), 2 basins,
 * 3 placement rules in file order, 4 water bodies, 5 derived planes and the static digest.
 */
import type { BiomeDef, BiomeRuleDef, BiomeRegionDef } from '@formicarium/data';
import { cosQ14At, sinQ14At } from '../detmath/angle.ts';
import { isqrt } from '../detmath/fixed.ts';
import { StateHasher } from '../hash.ts';
import { rand, systemKey, SystemId } from '../rng.ts';
import type { RuntimeTerrain } from '../runtime/terrain.ts';
import { SURFACE_NAMES, mmToHq } from '../runtime/terrain.ts';
import {
  FEATURE_SLOTS,
  Feature,
  MAX_TERRAIN_OBJECTS,
  OBJECT_WORDS,
  STAGE_SPAN,
  TERRAIN_KEY,
  TerrainStage,
} from './constants.ts';
import { TerrainPlanes } from './planes.ts';

const WORLDGEN = systemKey(SystemId.WORLDGEN, 0);
/** Lattice spacing of the noise rules, cells (48 cm, design value). */
const NOISE_SPACING_CELLS = 24;
const U32 = 4_294_967_296;

const scale32 = (u: number, n: number): number => Math.floor((u * n) / U32);
const smooth = (t: number): number => (t * t * (768 - 2 * t)) >> 16;
const lerp8 = (a: number, b: number, s: number): number => a + (((b - a) * s) >> 8);

/** A named rectangle or its inscribed ellipse, in terrain cells (`x1`, `y1` exclusive). */
export interface CellRegion {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  ellipse: boolean;
}

export function regionCells(r: BiomeRegionDef | undefined, tw: number, th: number): CellRegion {
  if (r === undefined) return { x0: 0, y0: 0, x1: tw, y1: th, ellipse: false };
  return {
    x0: Math.round(r.xMinFraction * tw),
    y0: Math.round(r.yMinFraction * th),
    x1: Math.max(Math.round(r.xMinFraction * tw) + 1, Math.round(r.xMaxFraction * tw)),
    y1: Math.max(Math.round(r.yMinFraction * th) + 1, Math.round(r.yMaxFraction * th)),
    ellipse: r.shape === 'ellipse',
  };
}

/** True when the cell `(x, y)` lies in the region (the ellipse is inscribed in the rectangle). */
export function inRegion(r: CellRegion, x: number, y: number): boolean {
  if (x < r.x0 || x >= r.x1 || y < r.y0 || y >= r.y1) return false;
  if (!r.ellipse) return true;
  const a = r.x1 - r.x0;
  const b = r.y1 - r.y0;
  const dx = 2 * x + 1 - (r.x0 + r.x1);
  const dy = 2 * y + 1 - (r.y0 + r.y1);
  return dx * dx * b * b + dy * dy * a * a <= a * a * b * b;
}

/** `rand` with an entity key inside a terrain stage. */
function draw(seed: number, stage: number, index: number, j: number): number {
  return rand(seed, WORLDGEN, 0, TERRAIN_KEY + stage * STAGE_SPAN + index, j);
}

/** Add one octave of lattice value noise, amplitude `ampHq`, spacing in cells, into `out`. */
function addOctave(
  out: Int32Array,
  tw: number,
  th: number,
  spacing: number,
  seed: number,
  octave: number,
  ampHq: number,
): void {
  const lw = Math.floor((tw - 1) / spacing) + 2;
  const lh = Math.floor((th - 1) / spacing) + 2;
  const lat = new Int32Array(lw * lh);
  const span = 2 * ampHq + 1;
  for (let i = 0; i < lat.length; i++)
    lat[i] = scale32(draw(seed, TerrainStage.RELIEF, octave * 0x400000 + i, 0), span) - ampHq;
  // per-axis lattice cell and smoothed fraction
  const gx = new Int32Array(tw);
  const sx = new Int32Array(tw);
  for (let x = 0; x < tw; x++) {
    const g = Math.floor(x / spacing);
    gx[x] = g;
    sx[x] = smooth(Math.floor(((x - g * spacing) * 256) / spacing));
  }
  for (let y = 0; y < th; y++) {
    const g = Math.floor(y / spacing);
    const sy = smooth(Math.floor(((y - g * spacing) * 256) / spacing));
    const r0 = g * lw;
    const r1 = r0 + lw;
    for (let x = 0; x < tw; x++) {
      const i = gx[x] as number;
      const s = sx[x] as number;
      const top = lerp8(lat[r0 + i] as number, lat[r0 + i + 1] as number, s);
      const bot = lerp8(lat[r1 + i] as number, lat[r1 + i + 1] as number, s);
      const k = y * tw + x;
      out[k] = (out[k] as number) + lerp8(top, bot, sy);
    }
  }
}

/** Distance bookkeeping of a stamped disc or capsule (all in half-cm: a cell centre is 4t + 2). */
interface Stamp {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  /** Squared radius in half-cm (the diameter in cm, squared). */
  r2: number;
}

function stampDist2(s: Stamp, px: number, py: number): number {
  const abx = s.bx - s.ax;
  const aby = s.by - s.ay;
  const apx = px - s.ax;
  const apy = py - s.ay;
  const den = abx * abx + aby * aby;
  if (den === 0) return apx * apx + apy * apy;
  const num = apx * abx + apy * aby;
  if (num <= 0) return apx * apx + apy * apy;
  if (num >= den) {
    const dx = px - s.bx;
    const dy = py - s.by;
    return dx * dx + dy * dy;
  }
  const cross = apx * aby - apy * abx;
  return Math.floor((cross * cross) / den);
}

interface GenState {
  readonly rt: RuntimeTerrain;
  readonly biome: BiomeDef;
  readonly planes: TerrainPlanes;
  readonly seed: number;
  readonly tw: number;
  readonly th: number;
  readonly h32: Int32Array;
  readonly regions: Map<string, CellRegion>;
  readonly kindId: Map<string, number>;
  /** Pre-lowering height of the highest WATER cell of each environment cell, -1 for none. */
  readonly rim: Int32Array;
}

const kindOf = (g: GenState, name: string): number => g.kindId.get(name) as number;

function overMask(g: GenState, over: readonly string[]): Uint8Array {
  const m = new Uint8Array(FEATURE_SLOTS);
  for (const o of over) {
    if (o === 'ALL') m.fill(1);
    else m[kindOf(g, o)] = 1;
  }
  return m;
}

function regionOf(g: GenState, name: string): CellRegion {
  if (name === 'any') return { x0: 0, y0: 0, x1: g.tw, y1: g.th, ellipse: false };
  return g.regions.get(name) as CellRegion;
}

// ---------------------------------------------------------------- stage 1

function relief(g: GenState): void {
  const { biome, h32, tw, th, seed } = g;
  const rl = biome.terrain.relief;
  h32.fill(mmToHq(rl.baseMm));
  rl.octaves.forEach((o, k) => {
    const spacing = Math.max(1, Math.round(o.wavelengthCm / 2));
    addOctave(h32, tw, th, spacing, seed, k, mmToHq(o.amplitudeMm));
  });
  (rl.steps ?? []).forEach((st, si) => {
    const alongX = st.axis === 'x'; // the line runs across axis `axis`: coordinate = x for axis x
    const len = alongX ? tw : th;
    const other = alongX ? th : tw;
    const line0 = Math.round(st.atFraction * len);
    const w = Math.max(1, Math.round(st.widthCm / 2));
    const hHq = mmToHq(st.heightMm);
    // wobble: 1D lattice value noise along the other axis, in cells
    const ampCells = Math.round(st.wobbleAmplitudeCm / 2);
    const wob = new Int32Array(other);
    if (ampCells > 0) {
      const sp = Math.max(1, Math.round(st.wobbleWavelengthCm / 2));
      const lw = Math.floor((other - 1) / sp) + 2;
      const lat = new Int32Array(lw);
      for (let i = 0; i < lw; i++)
        lat[i] =
          scale32(draw(seed, TerrainStage.STEPS, si * 65_536 + i, 0), 2 * ampCells + 1) - ampCells;
      for (let p = 0; p < other; p++) {
        const gI = Math.floor(p / sp);
        const s = smooth(Math.floor(((p - gI * sp) * 256) / sp));
        wob[p] = lerp8(lat[gI] as number, lat[gI + 1] as number, s);
      }
    }
    for (let y = 0; y < th; y++)
      for (let x = 0; x < tw; x++) {
        const coord = alongX ? x : y;
        const pos = line0 + (wob[alongX ? y : x] as number);
        const d = st.lowSide === 'before' ? coord - pos : pos - coord;
        let t = Math.floor((d * 256 + w * 128) / w);
        t = t < 0 ? 0 : t > 256 ? 256 : t;
        const k = y * tw + x;
        h32[k] = (h32[k] as number) + ((hHq * smooth(t)) >> 8);
      }
  });
}

// ---------------------------------------------------------------- stage 2

function basins(g: GenState): void {
  const b = g.biome.terrain.basins;
  const { tw, th, h32, seed } = g;
  const depth = mmToHq(b.depthMm);
  for (let k = 0; k < b.basinCount; k++) {
    const cx = scale32(draw(seed, TerrainStage.BASINS, k, 0), tw);
    const cy = scale32(draw(seed, TerrainStage.BASINS, k, 1), th);
    const rcm =
      b.radiusMinCm +
      scale32(draw(seed, TerrainStage.BASINS, k, 2), b.radiusMaxCm - b.radiusMinCm + 1);
    const r = Math.max(1, Math.round(rcm / 2));
    const r2 = r * r;
    for (let y = Math.max(0, cy - r); y <= Math.min(th - 1, cy + r); y++)
      for (let x = Math.max(0, cx - r); x <= Math.min(tw - 1, cx + r); x++) {
        const d2 = (x - cx) * (x - cx) + (y - cy) * (y - cy);
        if (d2 > r2) continue;
        const sq = isqrt(Math.floor(((r2 - d2) * 65_536) / r2));
        const i = y * tw + x;
        h32[i] = (h32[i] as number) - ((depth * sq) >> 8);
      }
  }
}

// ---------------------------------------------------------------- stage 3

function addObject(
  p: TerrainPlanes,
  kind: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  radiusPu: number,
  heightHq: number,
  variant: number,
): void {
  if (p.objectCount >= MAX_TERRAIN_OBJECTS) return;
  const o = p.objects;
  const at = p.objectCount * OBJECT_WORDS;
  o[at] = kind;
  o[at + 1] = ax;
  o[at + 2] = ay;
  o[at + 3] = bx;
  o[at + 4] = by;
  o[at + 5] = radiusPu;
  o[at + 6] = heightHq;
  o[at + 7] = variant;
  p.objectCount++;
}

/** Write `kind` into the cells within the stamp that pass `over`, raising by the kind's profile. */
function stampCells(g: GenState, s: Stamp, kind: number, over: Uint8Array, heightHq: number): void {
  const { tw, th, planes, h32, rt } = g;
  const prof = rt.heightProfile[kind] as number;
  const r = isqrt(s.r2); // half-cm radius upper bound
  const x0 = Math.max(0, ((Math.min(s.ax, s.bx) - r - 2) >> 2) - 1);
  const x1 = Math.min(tw - 1, ((Math.max(s.ax, s.bx) + r + 2) >> 2) + 1);
  const y0 = Math.max(0, ((Math.min(s.ay, s.by) - r - 2) >> 2) - 1);
  const y1 = Math.min(th - 1, ((Math.max(s.ay, s.by) + r + 2) >> 2) + 1);
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const d2 = stampDist2(s, 4 * x + 2, 4 * y + 2);
      if (d2 > s.r2) continue;
      const i = y * tw + x;
      if (over[planes.feature[i] as number] !== 1) continue;
      planes.feature[i] = kind;
      if (prof !== 0 && heightHq > 0) {
        const sq = isqrt(Math.floor(((s.r2 - d2) * 65_536) / s.r2));
        h32[i] = (h32[i] as number) + ((heightHq * sq) >> 8);
      }
    }
}

function ruleNoise(
  g: GenState,
  rule: BiomeRuleDef,
  ri: number,
  kind: number,
  over: Uint8Array,
): void {
  const { tw, th, planes, seed } = g;
  const region = regionOf(g, rule.region);
  const sp = NOISE_SPACING_CELLS;
  const lw = Math.floor((tw - 1) / sp) + 2;
  const lh = Math.floor((th - 1) / sp) + 2;
  const lat = new Uint8Array(lw * lh);
  for (let i = 0; i < lat.length; i++)
    lat[i] = draw(seed, TerrainStage.RULES, ri * 65_536 + i, 0) >>> 24;
  const val = new Uint8Array(tw * th);
  const hist = new Int32Array(256);
  let eligible = 0;
  for (let y = region.y0; y < Math.min(th, region.y1); y++) {
    const gy = Math.floor(y / sp);
    const sy = smooth(Math.floor(((y - gy * sp) * 256) / sp));
    for (let x = region.x0; x < Math.min(tw, region.x1); x++) {
      const i = y * tw + x;
      if (!inRegion(region, x, y) || over[planes.feature[i] as number] !== 1) continue;
      const gx = Math.floor(x / sp);
      const sx = smooth(Math.floor(((x - gx * sp) * 256) / sp));
      const a = lat[gy * lw + gx] as number;
      const b = lat[gy * lw + gx + 1] as number;
      const c = lat[(gy + 1) * lw + gx] as number;
      const d = lat[(gy + 1) * lw + gx + 1] as number;
      const v = lerp8(lerp8(a, b, sx), lerp8(c, d, sx), sy);
      val[i] = v;
      hist[v] = (hist[v] as number) + 1;
      eligible++;
    }
  }
  const want = Math.round((rule.coverFraction as number) * eligible);
  // lowest threshold T whose count of (v >= T) fits the wanted cover
  let thr = 256;
  let acc = 0;
  while (thr > 0 && acc + (hist[thr - 1] as number) <= want) {
    acc += hist[thr - 1] as number;
    thr--;
  }
  if (thr >= 256) return;
  for (let y = region.y0; y < Math.min(th, region.y1); y++)
    for (let x = region.x0; x < Math.min(tw, region.x1); x++) {
      const i = y * tw + x;
      if (!inRegion(region, x, y) || over[planes.feature[i] as number] !== 1) continue;
      if ((val[i] as number) >= thr) planes.feature[i] = kind;
    }
}

function regionArea(r: CellRegion, tw: number, th: number): number {
  let n = 0;
  for (let y = r.y0; y < Math.min(th, r.y1); y++)
    for (let x = r.x0; x < Math.min(tw, r.x1); x++) if (inRegion(r, x, y)) n++;
  return n;
}

function ruleScatter(
  g: GenState,
  rule: BiomeRuleDef,
  ri: number,
  kind: number,
  over: Uint8Array,
): void {
  const { tw, th, planes, seed } = g;
  const region = regionOf(g, rule.region);
  const cells = regionArea(region, tw, th);
  const count =
    rule.totalCount !== undefined
      ? rule.totalCount
      : Math.round(((rule.perSquareMetreCount as number) * cells * 4) / 10_000);
  const wCm = (Math.min(tw, region.x1) - region.x0) * 2;
  const hCm = (Math.min(th, region.y1) - region.y0) * 2;
  const sizeMin = rule.sizeMinCm as number;
  const sizeMax = rule.sizeMaxCm as number;
  for (let k = 0; k < count; k++) {
    const idx = ri * 65_536 + k;
    let px = 0;
    let py = 0;
    for (let a = 0; a < 4; a++) {
      px = region.x0 * 2 + scale32(draw(seed, TerrainStage.RULES, idx, 2 * a), wCm);
      py = region.y0 * 2 + scale32(draw(seed, TerrainStage.RULES, idx, 2 * a + 1), hCm);
      if (inRegion(region, px >> 1, py >> 1)) break;
    }
    const size = sizeMin + scale32(draw(seed, TerrainStage.RULES, idx, 8), sizeMax - sizeMin + 1);
    let qx = px;
    let qy = py;
    if (rule.lengthMinCm !== undefined && rule.lengthMaxCm !== undefined) {
      const len =
        rule.lengthMinCm +
        scale32(draw(seed, TerrainStage.RULES, idx, 9), rule.lengthMaxCm - rule.lengthMinCm + 1);
      const ang = draw(seed, TerrainStage.RULES, idx, 10) >>> 20; // 12-bit angle index
      qx = px + ((len * cosQ14At(ang) + 8192) >> 14);
      qy = py + ((len * sinQ14At(ang) + 8192) >> 14);
    }
    const hMin = rule.heightMinMm ?? 0;
    const hMax = rule.heightMaxMm ?? 0;
    const heightHq = mmToHq(
      hMin + scale32(draw(seed, TerrainStage.RULES, idx, 11), hMax - hMin + 1),
    );
    const variant = draw(seed, TerrainStage.RULES, idx, 12) & 255;
    // half-cm coordinates; the diameter in cm is the radius in half-cm
    stampCells(
      g,
      { ax: px * 2, ay: py * 2, bx: qx * 2, by: qy * 2, r2: size * size },
      kind,
      over,
      heightHq,
    );
    addObject(planes, kind, px * 256, py * 256, qx * 256, qy * 256, size * 128, heightHq, variant);
  }
  void hCm;
}

function ruleRect(g: GenState, rule: BiomeRuleDef, kind: number, over: Uint8Array): void {
  const { tw, th, planes } = g;
  const region = regionOf(g, rule.region);
  for (let y = region.y0; y < Math.min(th, region.y1); y++)
    for (let x = region.x0; x < Math.min(tw, region.x1); x++) {
      const i = y * tw + x;
      if (inRegion(region, x, y) && over[planes.feature[i] as number] === 1)
        planes.feature[i] = kind;
    }
}

function ruleJoints(g: GenState, rule: BiomeRuleDef, kind: number, over: Uint8Array): void {
  const { tw, th, planes } = g;
  const region = regionOf(g, rule.region);
  const step = Math.max(1, Math.round((rule.jointSpacingCm as number) / 2));
  for (let y = region.y0; y < Math.min(th, region.y1); y++)
    for (let x = region.x0; x < Math.min(tw, region.x1); x++) {
      if ((x - region.x0) % step !== 0 && (y - region.y0) % step !== 0) continue;
      const i = y * tw + x;
      if (inRegion(region, x, y) && over[planes.feature[i] as number] === 1)
        planes.feature[i] = kind;
    }
}

function ruleLine(
  g: GenState,
  rule: BiomeRuleDef,
  ri: number,
  kind: number,
  over: Uint8Array,
): void {
  const { tw, th, planes, seed } = g;
  const r = regionOf(g, rule.region);
  const w = Math.min(tw, r.x1) - r.x0;
  const h = Math.min(th, r.y1) - r.y0;
  const alongX = w >= h;
  const len = alongX ? w : h;
  const gapCount = rule.gapCount ?? 0;
  const gapW = Math.max(0, Math.round((rule.gapWidthCm ?? 0) / 2));
  const gapStart: number[] = [];
  if (gapCount > 0 && gapW > 0) {
    const seg = Math.floor(len / gapCount);
    for (let i = 0; i < gapCount; i++) {
      const room = Math.max(1, seg - gapW + 1);
      gapStart.push(i * seg + scale32(draw(seed, TerrainStage.RULES, ri * 65_536 + i, 0), room));
    }
  }
  const inGap = (p: number): boolean => gapStart.some((s) => p >= s && p < s + gapW);
  for (let y = r.y0; y < Math.min(th, r.y1); y++)
    for (let x = r.x0; x < Math.min(tw, r.x1); x++) {
      const pos = alongX ? x - r.x0 : y - r.y0;
      const i = y * tw + x;
      if (!inGap(pos) && over[planes.feature[i] as number] === 1) planes.feature[i] = kind;
    }
  // one object per wall segment between the gaps
  const hMin = rule.heightMinMm ?? 0;
  const hMax = rule.heightMaxMm ?? 0;
  const cuts = [...gapStart.map((s) => [s, s + gapW] as const)].sort((a, b) => a[0] - b[0]);
  let from = 0;
  let seq = 0;
  const emit = (a: number, b: number): void => {
    if (b <= a) return;
    const heightHq = mmToHq(
      hMin + scale32(draw(seed, TerrainStage.RULES, ri * 65_536 + 1000 + seq, 0), hMax - hMin + 1),
    );
    const variant = draw(seed, TerrainStage.RULES, ri * 65_536 + 1000 + seq, 1) & 255;
    seq++;
    const thick = alongX ? h : w;
    const mid = alongX ? r.y0 * 2 + thick : r.x0 * 2 + thick; // centre line, cm
    const p0 = (alongX ? r.x0 : r.y0) * 2 + a * 2;
    const p1 = (alongX ? r.x0 : r.y0) * 2 + b * 2;
    if (alongX)
      addObject(
        planes,
        kind,
        p0 * 256,
        mid * 256,
        p1 * 256,
        mid * 256,
        thick * 256,
        heightHq,
        variant,
      );
    else
      addObject(
        planes,
        kind,
        mid * 256,
        p0 * 256,
        mid * 256,
        p1 * 256,
        thick * 256,
        heightHq,
        variant,
      );
  };
  for (const [s, e] of cuts) {
    emit(from, s);
    from = e;
  }
  emit(from, len);
}

function rules(g: GenState): void {
  const { biome, seed, rt } = g;
  biome.terrain.rules.forEach((rule, ri) => {
    if (rule.soilVariant !== undefined && rule.soilVariant !== rt.variantName) return;
    const kind = kindOf(g, rule.kind);
    const over = overMask(g, rule.over);
    switch (rule.mode) {
      case 'noise':
        ruleNoise(g, rule, ri, kind, over);
        break;
      case 'scatter':
        ruleScatter(g, rule, ri, kind, over);
        break;
      case 'rect':
        ruleRect(g, rule, kind, over);
        break;
      case 'line':
        ruleLine(g, rule, ri, kind, over);
        break;
      case 'joints':
        ruleJoints(g, rule, kind, over);
        break;
    }
  });
  void seed;
}

// ------------------------------------------------------------ stages 4, 5

function waterBodies(g: GenState): void {
  const { planes, tw, th, h32, rim, biome } = g;
  const pond = mmToHq(biome.terrain.pondDepthMm);
  rim.fill(-1);
  for (let y = 0; y < th; y++)
    for (let x = 0; x < tw; x++) {
      const i = y * tw + x;
      if (planes.feature[i] !== Feature.WATER) continue;
      const e = (y >> 3) * planes.ew + (x >> 3);
      const h0 = h32[i] as number;
      if (h0 > (rim[e] as number)) rim[e] = h0;
      h32[i] = h0 - pond;
    }
}

function derive(g: GenState): void {
  const { planes: p, tw, th, rt, h32, biome } = g;
  // the height plane: clamp to Uint16
  for (let i = 0; i < tw * th; i++) {
    const v = h32[i] as number;
    p.heightHq[i] = v < 0 ? 0 : v > 65_535 ? 65_535 : v;
  }
  const h = p.heightHq;
  // gradients: central difference over two cells (160 hq of run), one-sided doubled at the edge
  const grad = (d: number): number => {
    const v = Math.floor((4 * d + 5) / 10);
    return v < -127 ? -127 : v > 127 ? 127 : v;
  };
  for (let y = 0; y < th; y++)
    for (let x = 0; x < tw; x++) {
      const i = y * tw + x;
      const dx =
        x === 0
          ? 2 * ((h[i + 1] as number) - (h[i] as number))
          : x === tw - 1
            ? 2 * ((h[i] as number) - (h[i - 1] as number))
            : (h[i + 1] as number) - (h[i - 1] as number);
      const dy =
        y === 0
          ? 2 * ((h[i + tw] as number) - (h[i] as number))
          : y === th - 1
            ? 2 * ((h[i] as number) - (h[i - tw] as number))
            : (h[i + tw] as number) - (h[i - tw] as number);
      p.gradX[i] = tw === 1 ? 0 : grad(dx);
      p.gradY[i] = th === 1 ? 0 : grad(dy);
    }
  // environment planes
  const count = new Int32Array(FEATURE_SLOTS);
  const light = biome.light.canopyShadeFraction;
  const regions = biome.regions;
  for (let ey = 0; ey < p.eh; ey++)
    for (let ex = 0; ex < p.ew; ex++) {
      count.fill(0);
      let sum = 0;
      let cover = 0;
      let heat = 0;
      let n = 0;
      for (let y = ey * 8; y < Math.min(th, ey * 8 + 8); y++)
        for (let x = ex * 8; x < Math.min(tw, ex * 8 + 8); x++) {
          const i = y * tw + x;
          const k = p.feature[i] as number;
          count[k] = (count[k] as number) + 1;
          sum += h[i] as number;
          cover += rt.coverQ8[k] as number;
          heat += rt.heatQ8[k] as number;
          n++;
        }
      const e = ey * p.ew + ex;
      p.groundHq[e] = Math.floor((sum + (n >> 1)) / n);
      let best = 0;
      for (let k = 1; k < FEATURE_SLOTS; k++)
        if ((count[k] as number) > (count[best] as number)) best = k;
      p.dominant[e] = best;
      p.coverQ8[e] = Math.floor((cover + (n >> 1)) / n);
      p.heatQ8[e] = Math.floor((heat + (n >> 1)) / n);
      // canopy at the cell centre; later regions win (G2)
      let shade = light;
      const cx = ex * 8 + 4;
      const cy = ey * 8 + 4;
      for (const r of regions)
        if (
          r.canopyShadeFraction !== undefined &&
          inRegion(g.regions.get(r.name) as CellRegion, cx, cy)
        )
          shade = r.canopyShadeFraction;
      p.canopyQ8[e] = Math.min(255, Math.round(shade * 256));
    }
  // initial water: the ponds start filled to the rim (their level is the pre-lowering height)
  for (let e = 0; e < p.ew * p.eh; e++) {
    const r = g.rim[e] as number;
    if (r < 0) continue;
    const w = r - (p.groundHq[e] as number);
    p.waterHq[e] = w < 0 ? 0 : w > 65_535 ? 65_535 : w;
  }
  p.hasBlocking = false;
  for (let i = 0; i < tw * th; i++)
    if (rt.blocks[p.feature[i] as number] === 1) {
      p.hasBlocking = true;
      break;
    }
  // the static digest over height then feature
  const src = p.digestSource();
  const u32 = new Uint32Array(src.buffer);
  const u8 = new Uint8Array(src.buffer);
  const hs = new StateHasher();
  hs.bytes(u32, u8, 0, src.heightBytes);
  hs.bytes(u32, u8, src.featureOffset, src.featureBytes);
  const lanes = hs.lanes();
  p.digestA = lanes[0] as number;
  p.digestB = lanes[1] as number;
}

/** Generate the terrain of a biome run (ADR-012 2.6). Pure function of the biome, variant and seed. */
export function generateTerrain(rt: RuntimeTerrain): TerrainPlanes {
  const biome = rt.biome;
  const tw = Math.ceil(biome.world.worldWidthCm / 2);
  const th = Math.ceil(biome.world.worldHeightCm / 2);
  const planes = new TerrainPlanes(tw, th);
  const regions = new Map<string, CellRegion>();
  for (const r of biome.regions) regions.set(r.name, regionCells(r, tw, th));
  const kindId = new Map<string, number>();
  SURFACE_NAMES.forEach((n, i) => kindId.set(n, i));
  const g: GenState = {
    rt,
    biome,
    planes,
    seed: rt.seed,
    tw,
    th,
    h32: new Int32Array(tw * th),
    regions,
    kindId,
    rim: new Int32Array(planes.ew * planes.eh),
  };
  planes.feature.fill(Feature.BARE);
  relief(g);
  basins(g);
  rules(g);
  waterBodies(g);
  derive(g);
  return planes;
}
