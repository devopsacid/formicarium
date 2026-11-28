/** Schema validation for the tuning and scenario data (hand-written; no dependencies). */
import type { ScenarioDef, Tuning } from './types.ts';

/** Allowed unit suffixes of numeric data keys (ADR-001 rule: units live in names). */
export const UNIT_SUFFIXES = [
  'S',
  'Cm',
  'CmS',
  'Ticks',
  'Bam',
  'Prob',
  'Units',
  'Count',
  'Ants',
  'Gain',
  'Fraction',
  'D',
  'Version',
  'Cap',
  'Id',
  'Q8',
] as const;

export const MAX_FOOD_PILES = 64;
export const MAX_ENTRANCES = 16;
export const MAX_DIFFUSION_D = 0.2;

type Spec = readonly [min: number, max: number, integer: boolean];
type Obj = Record<string, unknown>;

function fail(path: string, message: string): never {
  throw new Error(`${path}: ${message}`);
}

function asObject(path: string, v: unknown): Obj {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) fail(path, 'must be an object');
  return v as Obj;
}

/** Numbers carry at most 15 significant digits (ADR-002 data loading rule). */
function checkNumber(path: string, v: unknown, [min, max, integer]: Spec): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fail(path, 'must be a finite number');
  if (integer && !Number.isInteger(v)) fail(path, 'must be an integer');
  if (v < min || v > max) fail(path, `must be in ${min}..${max}, got ${v}`);
  if (Number(v.toPrecision(15)) !== v) fail(path, 'has more than 15 significant digits');
  return v;
}

/** Check that `o` has exactly the keys of `spec` and that each value is in range. */
function checkRecord(path: string, o: unknown, spec: Record<string, Spec>): void {
  const obj = asObject(path, o);
  for (const key of Object.keys(spec)) {
    if (!(key in obj)) fail(`${path}.${key}`, 'is missing');
    checkNumber(`${path}.${key}`, obj[key], spec[key] as Spec);
  }
  for (const key of Object.keys(obj)) if (!(key in spec)) fail(`${path}.${key}`, 'is unknown');
}

const FIELD_TYPE_SPEC: Record<string, Spec> = {
  typeId: [0, 15, true],
  halfLifeS: [0, 86_400, false],
  diffusionD: [0, MAX_DIFFUSION_D, false],
  floorUnits: [0, 1, false],
  chunkFreeSumUnits: [0, 1000, false],
  maxUnits: [0.001, 1_000_000, false],
  brushMaxDepositUnits: [0, 1_000_000, false],
};

const ANT_SPEC: Record<string, Spec> = {
  speedCmS: [0.1, 16, false],
  antennaReachCm: [0.5, 8, false],
  searchTurnNoiseBam: [0, 16_384, true],
  searchMaxS: [10, 6000, false],
  followTurnBam: [0, 16_384, true],
  followGain: [0, 8, false],
  followNoiseBam: [0, 16_384, true],
  followHomewardLimitBam: [0, 32_768, true],
  followDetectUnits: [0, 1000, false],
  trailLossBaseProb: [0, 1, false],
  trailLossHalfUnits: [0.0001, 1000, false],
  foodDepositUnits: [0, 1000, false],
  foodDepositFadeS: [1, 6000, false],
  foodDepositMinFraction: [0, 1, false],
  homeDepositUnits: [0, 1000, false],
  homeDepositRangeCm: [0, 8000, false],
  returnTurnMaxBam: [0, 16_384, true],
  returnNoiseBam: [0, 16_384, true],
  returnMarkerTurnBam: [0, 16_384, true],
  homeMarkerMinUnits: [0, 1000, false],
  entranceRadiusCm: [0.5, 100, false],
  nestReenterAfterS: [0, 600, false],
  loadUnits: [1, 1000, true],
  noEntryTurnBam: [0, 32_768, true],
  noEntryMinUnits: [0, 1000, false],
  emptyPileNoEntryUnits: [0, 1000, false],
  idleLeaveProb: [0, 1, false],
  recruitLeaveProb: [0, 1, false],
  recruitSenseRadiusCm: [1, 30, false],
  recruitMinUnits: [0, 1000, false],
  crowdThresholdAnts: [1, 1000, true],
  crowdSpeedFraction: [0.05, 1, false],
};

export function validateTuning(raw: unknown): Tuning {
  const t = asObject('tuning', raw);
  checkNumber('tuning.tuningVersion', t['tuningVersion'], [1, 1, true]);
  const fields = asObject('fields', t['fields']);
  checkNumber('fields.chunkCap', fields['chunkCap'], [1, 65_535, true]);
  checkNumber('fields.diffusionPeriodTicks', fields['diffusionPeriodTicks'], [1, 100, true]);
  const types = asObject('fields.types', fields['types']);
  const ids = new Set<number>();
  for (const name of ['foodTrail', 'home', 'noEntry']) {
    if (!(name in types)) fail(`fields.types.${name}`, 'is missing');
    checkRecord(`fields.types.${name}`, types[name], FIELD_TYPE_SPEC);
    ids.add((types[name] as Obj)['typeId'] as number);
  }
  if (ids.size !== 3) fail('fields.types', 'typeIds must be distinct');
  checkRecord('ant', t['ant'], ANT_SPEC);
  const ant = t['ant'] as Obj;
  if ((ant['speedCmS'] as number) * 4096 > 65_535 * 10)
    fail('ant.speedCmS', 'exceeds Uint16 speed');
  return raw as Tuning;
}

export function validateScenario(raw: unknown): ScenarioDef {
  const s = asObject('scenario', raw);
  if (typeof s['id'] !== 'string' || !/^[a-z0-9-]+$/.test(s['id']))
    fail('scenario.id', 'must be a lowercase slug');
  const id = s['id'];
  const at = (k: string) => `scenario(${id}).${k}`;
  const width = checkNumber(at('worldWidthCm'), s['worldWidthCm'], [10, 8000, false]);
  const height = checkNumber(at('worldHeightCm'), s['worldHeightCm'], [10, 8000, false]);
  const colonies = checkNumber(at('colonyCount'), s['colonyCount'], [1, 8, true]);
  checkNumber(at('antCount'), s['antCount'], [0, 262_144, true]);
  const cap = checkNumber(at('capacityAnts'), s['capacityAnts'], [1, 262_144, true]);
  if ((s['antCount'] as number) > cap) fail(at('antCount'), 'exceeds capacityAnts');
  const spawn = asObject(at('spawn'), s['spawn']);
  if (spawn['mode'] !== 'nest' && spawn['mode'] !== 'scatter')
    fail(at('spawn.mode'), 'must be nest or scatter');
  checkNumber(at('spawn.scatterRadiusCm'), spawn['scatterRadiusCm'], [0, 8000, false]);
  if (!Array.isArray(s['entrances'])) return fail(at('entrances'), 'must be an array');
  if (s['entrances'].length < 1 || s['entrances'].length > MAX_ENTRANCES)
    fail(at('entrances'), `needs 1..${MAX_ENTRANCES} rows`);
  s['entrances'].forEach((e: unknown, i) => {
    const p = at(`entrances[${i}]`);
    checkRecord(p, e, {
      xCm: [0, width, false],
      yCm: [0, height, false],
      colony: [0, colonies - 1, true],
    });
  });
  if (!Array.isArray(s['foodPiles'])) return fail(at('foodPiles'), 'must be an array');
  if (s['foodPiles'].length > MAX_FOOD_PILES)
    fail(at('foodPiles'), `at most ${MAX_FOOD_PILES} piles`);
  s['foodPiles'].forEach((e: unknown, i) => {
    checkRecord(at(`foodPiles[${i}]`), e, {
      xCm: [0, width, false],
      yCm: [0, height, false],
      radiusCm: [1, 500, false],
      amountUnits: [0, 2_000_000_000, true],
      qualityQ8: [0, 255, true],
    });
  });
  if (s['emergence'] !== undefined) {
    const e = asObject(at('emergence'), s['emergence']);
    if (typeof e['group'] !== 'string') fail(at('emergence.group'), 'must be a string');
    checkNumber(at('emergence.nearPile'), e['nearPile'], [0, s['foodPiles'].length - 1, true]);
    if (e['role'] !== undefined && !['gate', 'reported', 'equal'].includes(e['role'] as string))
      fail(at('emergence.role'), 'must be gate, reported or equal');
  }
  return raw as ScenarioDef;
}
