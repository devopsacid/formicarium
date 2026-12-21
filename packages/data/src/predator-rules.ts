/**
 * Cross-field rules of `predators.json` and of the biome `predators` block (ADR-015 and its
 * addendum E). The schema checks shapes and ranges; these check what a schema cannot.
 */
import type {
  BibliographyDef,
  BiomeDef,
  PredatorKind,
  PredatorsDef,
  WarDef,
} from './generated/types.ts';
import { PREDATORS_SCHEMA } from './schemas.ts';
import type { JsonSchema } from './schema-check.ts';

function fail(path: string, message: string): never {
  throw new Error(`${path}: ${message}`);
}

/** Most hunters a biome may spawn (the live cap of the design). */
export const MAX_SPAWN_COUNT = 6;

const COMMON = [
  'id',
  'kindId',
  'role',
  'sources',
  'light',
  'walkSpeedCmS',
  'detectRadiusCm',
  'strikeReachCm',
  'strikeSuccessFraction',
  'strikeCooldownS',
  'handlingS',
  'maxKillsPerGameDay',
  'homeRangeRadiusCm',
  'activeMinSurfaceC',
] as const;
/** Keys each kind id carries besides `COMMON` (slice 1: 1 wolf, 2 jumping, 3 beetle, 4 bird). */
const KIND_KEYS: Readonly<Record<number, readonly string[]>> = {
  1: [...COMMON, 'sprintSpeedCmS', 'ambushS', 'relocateMinCm', 'relocateMaxCm', 'habitatKinds'],
  2: [...COMMON, 'anchorNextToKinds'],
  3: [...COMMON, 'walkSpeedFedCmS', 'searchAfterKillS', 'habitatKinds', 'shelterNextToKinds'],
  4: [
    'id',
    'kindId',
    'role',
    'sources',
    'radiusCm',
    'warningS',
    'visitS',
    'killProbPerAntPerS',
    'minEntranceDistanceCm',
    'minAntsCount',
    'landingTopCellsCount',
  ],
};

const eq = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

export function rulePredators(p: PredatorsDef, war: WarDef, bibliography: BibliographyDef): void {
  const seenId = new Set<string>();
  const seenKind = new Set<number>();
  const kindDef = (PREDATORS_SCHEMA.$defs?.['PredatorKind'] as JsonSchema).properties as Record<
    string,
    JsonSchema
  >;
  p.kinds.forEach((k, i) => {
    const at = `predators.kinds[${i}]`;
    if (seenId.has(k.id)) fail(`${at}.id`, `duplicate id ${k.id}`);
    seenId.add(k.id);
    if (seenKind.has(k.kindId)) fail(`${at}.kindId`, `duplicate kindId ${k.kindId}`);
    seenKind.add(k.kindId);
    const want = KIND_KEYS[k.kindId];
    if (want === undefined) fail(`${at}.kindId`, `${k.kindId} is not a slice 1 kind (1..4)`);
    if ((k.role === 'areaEvent') !== (k.kindId === 4))
      fail(`${at}.role`, 'only kindId 4 (the bird) is an areaEvent');
    for (const key of want)
      if ((k as unknown as Record<string, unknown>)[key] === undefined)
        fail(`${at}.${key}`, `is missing for kindId ${k.kindId}`);
    for (const key of Object.keys(k))
      if (!want.includes(key)) fail(`${at}.${key}`, `is not used by kindId ${k.kindId}`);
    if (k.role === 'hunter') hunterRules(k, at);
    for (const key of Object.keys(k)) {
      if (kindDef[key]?.['x-sourced'] === true && k.sources[`/kinds/${i}/${key}`] === undefined)
        fail(`${at}.sources`, `no source for /kinds/${i}/${key}`);
    }
    for (const [ptr, rec] of Object.entries(k.sources)) {
      if (!ptr.startsWith(`/kinds/${i}/`) || !(ptr.slice(`/kinds/${i}/`.length) in k))
        fail(`${at}.sources`, `pointer ${ptr} does not resolve inside this kind`);
      for (const key of rec.keys)
        if (bibliography.entries[key] === undefined)
          fail(`${at}.sources`, `${ptr}: unknown bibliography key ${key}`);
    }
  });
  const s = p.shared;
  if (s.avoidPatchCellsCount % 2 === 0)
    fail('predators.shared.avoidPatchCellsCount', 'must be odd');
  if (s.avoidSiteMaxUnits < s.avoidNoEntryUnits)
    fail('predators.shared.avoidSiteMaxUnits', 'must be at least avoidNoEntryUnits');
  if (!eq(s.alarm.field, war.alarm.field))
    fail('predators.shared.alarm.field', 'must equal war.json alarm.field (one pheromone)');
  if (s.alarm.detectUnits !== war.alarm.detectUnits)
    fail('predators.shared.alarm.detectUnits', 'must equal war.json alarm.detectUnits');
}

function hunterRules(k: PredatorKind, at: string): void {
  const num = (key: string): number => (k as unknown as Record<string, number>)[key] as number;
  if (num('strikeReachCm') > num('detectRadiusCm'))
    fail(`${at}.strikeReachCm`, 'must not exceed detectRadiusCm');
  if (
    k.relocateMinCm !== undefined &&
    k.relocateMaxCm !== undefined &&
    k.relocateMinCm > k.relocateMaxCm
  )
    fail(`${at}.relocateMinCm`, 'must not exceed relocateMaxCm');
  if (k.walkSpeedFedCmS !== undefined && k.walkSpeedFedCmS > num('walkSpeedCmS'))
    fail(`${at}.walkSpeedFedCmS`, 'must not exceed walkSpeedCmS');
  if (k.sprintSpeedCmS !== undefined && k.sprintSpeedCmS < num('walkSpeedCmS'))
    fail(`${at}.sprintSpeedCmS`, 'must be at least walkSpeedCmS');
}

/** The biome block against the predators file: animals, keys per role, one area event, spawn cap. */
export function ruleBiomePredators(b: BiomeDef, p: PredatorsDef): void {
  const label = `biome(${b.id}).predators`;
  const seen = new Set<string>();
  let events = 0;
  let spawn = 0;
  const area = (b.world.worldWidthCm * b.world.worldHeightCm) / 10_000;
  b.predators.animals.forEach((a, i) => {
    const at = `${label}.animals[${i}]`;
    const kind = p.kinds.find((x) => x.id === a.animal);
    if (kind === undefined) fail(`${at}.animal`, `${a.animal} is not in predators.json`);
    if (seen.has(a.animal)) fail(`${at}.animal`, `duplicate ${a.animal}`);
    seen.add(a.animal);
    if (a.seasonFromGameDays > a.seasonToGameDays)
      fail(`${at}.seasonFromGameDays`, 'must not exceed seasonToGameDays');
    if (kind.role === 'areaEvent') {
      events++;
      if (events > 1) fail(at, 'a biome has at most one area event (the bird)');
      for (const key of ['visitsPerGameDay', 'maxKillsPerVisitCount'] as const)
        if (a[key] === undefined) fail(`${at}.${key}`, 'is required for the bird');
      for (const key of ['densityPerSquareMetreCount', 'light'] as const)
        if (a[key] !== undefined) fail(`${at}.${key}`, 'is not used by the bird');
    } else {
      if (a.densityPerSquareMetreCount === undefined)
        fail(`${at}.densityPerSquareMetreCount`, 'is required for a hunter');
      for (const key of [
        'visitsPerGameDay',
        'maxKillsPerVisitCount',
        'maxCanopyShadeFraction',
      ] as const)
        if (a[key] !== undefined) fail(`${at}.${key}`, 'is only used by the bird');
      spawn += Math.round(a.densityPerSquareMetreCount * area);
    }
  });
  if (spawn > MAX_SPAWN_COUNT)
    fail(`${label}.animals`, `the spawn total ${spawn} is over ${MAX_SPAWN_COUNT}`);
}
