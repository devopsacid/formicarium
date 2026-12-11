/**
 * `fm terrain <scenario> [--seed N] [--pgm out]` (ADR-012 9, environments.md 11.7 row 9): the
 * digest, soil variant and statistics of the generated terrain of a biome scenario, and the
 * numbers of its heaviest default rain event run on the water grid: the peak count of environment
 * cells with at least 2 mm of puddle, the deepest puddle, the cadences until none is left and
 * the share of the storm that left at the world edge. The ledger of the storm must close exactly.
 * `--pgm out` writes `out.height.pgm` and `out.feature.pgm` (P5, one pixel per 2 cm cell).
 */
import { writeFileSync } from 'node:fs';
import { hex16, Ledger, TerrainSim, generateTerrain, loadDefaultRuntime } from '@formicarium/sim';
import { SURFACE_NAMES } from '@formicarium/sim';
import type { TerrainPlanes } from '@formicarium/sim';

const HQ_PER_MM = 4;
const PUDDLE_HQ = 2 * HQ_PER_MM; // 2 mm
const CADENCES_PER_DAY = 144;
const MAX_DRY_CADENCES = 14 * CADENCES_PER_DAY;

export interface StormReport {
  /** Event used: game day, duration (game days), intensity fraction. */
  atGameDays: number;
  durationGameDays: number;
  intensityFraction: number;
  rainCadences: number;
  /** Peak number of environment cells (16 cm) with at least 2 mm of puddle, pond cells excluded. */
  peakPuddleCells: number;
  /** Deepest puddle, mm. */
  deepestMm: number;
  /** Cadences after the rain until no puddle of 2 mm is left (capped at 14 game days). */
  cadencesUntilDry: number;
  dryAfterGameHours: number;
  rainedHq: number;
  infiltratedHq: number;
  drainedHq: number;
  evaporatedHq: number;
  /** Drained share of the rain, percent. */
  drainedPercent: number;
  /** Σ water + out = in, exactly, at every cadence. */
  ledgerExact: boolean;
}

export interface TerrainReport {
  scenario: string;
  seed: number;
  biome: string;
  variant: string;
  digest: string;
  tw: number;
  th: number;
  ew: number;
  eh: number;
  generateMs: number;
  heightMinMm: number;
  heightMaxMm: number;
  objectCount: number;
  features: { name: string; cells: number }[];
  pondCells: number;
  storm: StormReport;
}

function storm(
  t: TerrainSim,
  events: readonly { atGameDays?: number; durationGameDays?: number; intensityFraction?: number }[],
): StormReport {
  // the heaviest event: the largest intensity x duration
  let best = events[0] ?? { atGameDays: 1, durationGameDays: 0.3, intensityFraction: 1 };
  for (const e of events)
    if (
      (e.intensityFraction ?? 0) * (e.durationGameDays ?? 0) >
      (best.intensityFraction ?? 0) * (best.durationGameDays ?? 0)
    )
      best = e;
  const duration = best.durationGameDays ?? 0.3;
  const intensity = best.intensityFraction ?? 1;
  const q8 = Math.round(intensity * 256);
  const rainCadences = Math.round(duration * CADENCES_PER_DAY);
  const rain = { active: 1, intensityQ8: q8 };
  const p = t.planes;
  const base = new Uint8Array(p.waterHq.length); // pond cells: wet before the storm
  for (let e = 0; e < p.waterHq.length; e++) base[e] = (p.waterHq[e] as number) > 0 ? 1 : 0;
  const initial = t.totalWater();
  let exact = true;
  let peak = 0;
  let deepest = 0;
  let untilDry = -1;
  const n0 = 2000; // cadence index: the amounts are stateless in m, any start works
  const l = t.ledger;
  const scan = (): number => {
    let cells = 0;
    for (let e = 0; e < p.waterHq.length; e++) {
      if (base[e] === 1) continue;
      const w = p.waterHq[e] as number;
      if (w >= PUDDLE_HQ) cells++;
      if (w > deepest) deepest = w;
    }
    return cells;
  };
  const rained0 = l[Ledger.RAINED] as number;
  const infil0 = l[Ledger.INFILTRATED] as number;
  const drain0 = l[Ledger.DRAINED] as number;
  const evap0 = l[Ledger.EVAPORATED] as number;
  for (let k = 0; k < rainCadences + MAX_DRY_CADENCES; k++) {
    rain.active = k < rainCadences ? 1 : 0;
    t.runoff((n0 + k) * 50 + 25, rain);
    const inside = t.totalWater();
    const net =
      (l[Ledger.RAINED] as number) -
      (l[Ledger.INFILTRATED] as number) -
      (l[Ledger.DRAINED] as number) -
      (l[Ledger.EVAPORATED] as number);
    if (inside !== net) exact = false;
    const cells = scan();
    if (cells > peak) peak = cells;
    if (k >= rainCadences && cells === 0 && untilDry < 0) {
      untilDry = k - rainCadences + 1;
      break;
    }
  }
  void initial;
  const rainedHq = (l[Ledger.RAINED] as number) - rained0;
  const drainedHq = (l[Ledger.DRAINED] as number) - drain0;
  return {
    atGameDays: best.atGameDays ?? 0,
    durationGameDays: duration,
    intensityFraction: intensity,
    rainCadences,
    peakPuddleCells: peak,
    deepestMm: Math.round((deepest / HQ_PER_MM) * 10) / 10,
    cadencesUntilDry: untilDry < 0 ? MAX_DRY_CADENCES : untilDry,
    dryAfterGameHours: Math.round(((untilDry < 0 ? MAX_DRY_CADENCES : untilDry) / 6) * 10) / 10,
    rainedHq,
    infiltratedHq: (l[Ledger.INFILTRATED] as number) - infil0,
    drainedHq,
    evaporatedHq: (l[Ledger.EVAPORATED] as number) - evap0,
    drainedPercent: rainedHq === 0 ? 0 : Math.round((drainedHq * 1000) / rainedHq) / 10,
    ledgerExact: exact,
  };
}

export function terrainReport(scenario: string, seed: number): TerrainReport {
  const rt = loadDefaultRuntime(scenario, { seed });
  const tr = rt.terrain;
  if (tr === null) throw new Error(`${scenario} names no biome`);
  const t0 = performance.now();
  const planes = generateTerrain(tr);
  const generateMs = performance.now() - t0;
  const t = new TerrainSim(tr, planes);
  const hist = new Int32Array(64);
  for (const f of planes.feature) hist[f] = (hist[f] as number) + 1;
  let lo = 65_535;
  let hi = 0;
  for (const h of planes.heightHq) {
    if (h < lo) lo = h;
    if (h > hi) hi = h;
  }
  let pond = 0;
  for (const w of planes.waterHq) if (w > 0) pond++;
  const features = SURFACE_NAMES.map((name, i) => ({ name, cells: hist[i] as number })).filter(
    (f) => f.cells > 0,
  );
  return {
    scenario,
    seed,
    biome: tr.biome.id,
    variant: tr.variantName,
    digest: hex16(planes.digestA, planes.digestB),
    tw: planes.tw,
    th: planes.th,
    ew: planes.ew,
    eh: planes.eh,
    generateMs: Math.round(generateMs * 10) / 10,
    heightMinMm: lo / HQ_PER_MM,
    heightMaxMm: hi / HQ_PER_MM,
    objectCount: planes.objectCount,
    features,
    pondCells: pond,
    storm: storm(t, tr.biome.rain.defaultEvents),
  };
}

export function formatTerrain(r: TerrainReport): string[] {
  const s = r.storm;
  return [
    `${r.scenario} seed ${r.seed}: biome ${r.biome}${r.variant === '' ? '' : `, soil variant ${r.variant}`}`,
    `digest ${r.digest}  terrain ${r.tw} x ${r.th} cells, environment ${r.ew} x ${r.eh}  generated in ${r.generateMs} ms`,
    `height ${r.heightMinMm} to ${r.heightMaxMm} mm, ${r.objectCount} objects, ${r.pondCells} environment cells with water at tick 0`,
    `features: ${r.features.map((f) => `${f.name} ${f.cells}`).join(', ')}`,
    `heavy event (day ${s.atGameDays}, ${s.durationGameDays} days at ${s.intensityFraction}, ${s.rainCadences} cadences):`,
    `  peak cells with at least 2 mm of puddle: ${s.peakPuddleCells} of ${r.ew * r.eh}`,
    `  deepest puddle: ${s.deepestMm} mm`,
    `  dry (no 2 mm puddle) ${s.cadencesUntilDry} cadences = ${s.dryAfterGameHours} game hours after the rain`,
    `  ledger (hq): rained ${s.rainedHq}, infiltrated ${s.infiltratedHq}, drained at the edge ${s.drainedHq} (${s.drainedPercent} %), evaporated ${s.evaporatedHq}; exact: ${s.ledgerExact ? 'yes' : 'NO'}`,
  ];
}

function pgm(w: number, h: number, data: Uint8Array): Uint8Array {
  const head = new TextEncoder().encode(`P5\n${w} ${h}\n255\n`);
  const out = new Uint8Array(head.length + data.length);
  out.set(head, 0);
  out.set(data, head.length);
  return out;
}

/** Write the height (scaled to 0..255 over its range) and feature (id x 13 mod 256) dumps. */
export function writePgm(planes: TerrainPlanes, prefix: string): void {
  let lo = 65_535;
  let hi = 0;
  for (const h of planes.heightHq) {
    if (h < lo) lo = h;
    if (h > hi) hi = h;
  }
  const span = Math.max(1, hi - lo);
  const height = new Uint8Array(planes.heightHq.length);
  for (let i = 0; i < height.length; i++)
    height[i] = Math.floor((((planes.heightHq[i] as number) - lo) * 255) / span);
  const feature = new Uint8Array(planes.feature.length);
  for (let i = 0; i < feature.length; i++) feature[i] = ((planes.feature[i] as number) * 13) & 255;
  writeFileSync(`${prefix}.height.pgm`, pgm(planes.tw, planes.th, height));
  writeFileSync(`${prefix}.feature.pgm`, pgm(planes.tw, planes.th, feature));
}

export function terrainCommand(
  scenario: string,
  seed: number,
  pgmPrefix: string | undefined,
): { lines: string[]; code: number } {
  const r = terrainReport(scenario, seed);
  if (pgmPrefix !== undefined) {
    const rt = loadDefaultRuntime(scenario, { seed }).terrain;
    if (rt !== null) writePgm(generateTerrain(rt), pgmPrefix);
  }
  return { lines: formatTerrain(r), code: r.storm.ledgerExact ? 0 : 1 };
}
