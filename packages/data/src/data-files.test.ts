import { describe, expect, it } from 'vitest';
import {
  ALL_SCENARIOS,
  BIBLIOGRAPHY,
  DATA_BUNDLE_BYTES,
  DATA_FILES,
  FOODS,
  SCHEMAS,
  SPECIES,
  TUNING,
  canonicalDataFor,
  dataBytesFor,
  getScenario,
  getSpecies,
  lintSchema,
  validateBibliography,
  validateFoods,
  validateSpecies,
  type DataFiles,
  type ScenarioDef,
  type SpeciesDef,
} from './index.ts';

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const text = (b: Uint8Array): string => String.fromCharCode(...b);

describe('schema files', () => {
  it.each(Object.entries(SCHEMAS))('%s schema is inside the subset', (_name, doc) => {
    expect(() => lintSchema(doc)).not.toThrow();
  });
  it('root schemas have titles for the generated types', () => {
    for (const doc of Object.values(SCHEMAS)) expect(doc.title).toBeTruthy();
  });
});

describe('species lasius_niger: values of docs/design/m1-colony-numbers.md', () => {
  const sp = getSpecies('lasius_niger');
  it.each([
    ['worker bodyLengthMm (N1.1)', sp.castes.worker.bodyLengthMm, 4],
    ['worker speedCmS (N1.1)', sp.castes.worker.speedCmS, 3],
    ['worker lifespan (N1.2)', sp.castes.worker.lifespanPotentialRealDays, 500],
    [
      'forager hazard (N1.2; 0.005 since the M1.9 balance pass, the range floor)',
      sp.castes.worker.foragerHazardPerRealDay,
      0.005,
    ],
    ['rest metabolism (N1.3)', sp.castes.worker.metabolismRestUgSugarPerRealDay, 20],
    ['crop capacity (N1.3)', sp.castes.worker.cropCapacityUgSugar, 100],
    ['reserve capacity (N1.3)', sp.castes.worker.reserveCapacityUgSugar, 10],
    ['walk ratio (N1.3)', sp.activityFactor.walkRatio, 3],
    ['carry ratio (N1.3)', sp.activityFactor.carryRatio, 5],
    ['sugar load (N1.4)', sp.castes.worker.sugarLoadUgSugar, 100],
    ['prey load (N1.4)', sp.castes.worker.preyLoadUgPrey, 100],
    ['queen metabolism (N2)', sp.castes.queen.metabolismRestUgSugarPerRealDay, 130],
    ['egg base (N2)', sp.castes.queen.eggBaseRatePerRealDay, 1],
    ['eggs per worker (N2)', sp.castes.queen.eggsPerWorkerPerRealDay, 0.04],
    ['egg max (N2)', sp.castes.queen.eggMaxRatePerRealDay, 100],
    ['protein per egg (N2)', sp.castes.queen.proteinPerEggUgPrey, 40],
    ['queen lifespan years (N2)', sp.castes.queen.lifespanRealYears, 20],
    ['egg days (N3.1)', sp.brood.eggDurationRealDays, 12],
    ['larva days (N3.1)', sp.brood.larvaDurationRealDays, 18],
    ['pupa days (N3.1)', sp.brood.pupaDurationRealDays, 18],
    ['protein per worker (N3.2)', sp.brood.proteinPerWorkerRaisedRealUgPrey, 1000],
    ['larva sugar (N3.2)', sp.brood.larvaSugarPerWorkerRaisedRealUgSugar, 500],
    ['stall limit (N3.2)', sp.brood.larvaStallLimitRealDays, 3],
    ['recovery (N3.3)', sp.brood.cannibalismRecoveryFraction, 0.5],
    ['callow (N4.2)', sp.castes.worker.callowRealDays, 5],
    ['nurse end (N4.2)', sp.castes.worker.nurseBiasEndRealDays, 30],
    ['forage start (N4.2)', sp.castes.worker.forageBiasStartRealDays, 60],
  ])('%s = %s', (_name, actual, expected) => {
    expect(actual).toBe(expected);
  });
  it('cannibalism order is egg, larvaYoung, larvaOld (N3.3)', () => {
    expect(sp.brood.cannibalismOrder).toEqual(['egg', 'larvaYoung', 'larvaOld']);
  });
  it('carries the confidence code and review flag of the numbers file', () => {
    expect(sp.sources['/castes/worker/bodyLengthMm']).toEqual({
      keys: ['seifert2007'],
      conf: 'Ln',
      verify: true,
    });
    expect(sp.sources['/castes/worker/reserveCapacityUgSugar']?.verify).toBe(false);
    expect(sp.sources['/castes/worker/freshMassMg']).toMatchObject({ conf: 'des', verify: true });
  });
  it('tuning.colony holds the design values of the numbers file', () => {
    const c = TUNING.colony;
    expect(c.deathCueDelaySec).toBe(60);
    expect(c.policyRampGameDays).toBe(1);
    expect(c.corpseDecayToGoneGameDays).toBe(2);
    expect(c.queenLayingSatietyWindowGameDays).toBe(0.5);
    expect(c.trophallaxisTransferFraction).toBe(0.5);
    expect(c.thresholdBaseQ8).toBe(128);
    expect(c.thresholdAgeBiasQ8).toBe(48);
    expect(c.policyTaskBiasMaxShiftQ8).toBe(40);
    // sugar 2 and prey 3 since the M1.9 balance pass (docs/design/m1-balance-log.md)
    expect(Object.values(c.loadMultiplier)).toEqual([1, 1, 2, 3, 1, 1]);
  });
});

describe('validators', () => {
  it('validateSpecies rejects a missing sources entry and unknown keys', () => {
    const s = clone(getSpecies('lasius_niger')) as SpeciesDef & { extra?: number };
    delete s.sources['/brood/eggDurationRealDays'];
    expect(() => validateSpecies(s, BIBLIOGRAPHY)).toThrow(/eggDurationRealDays/);
    const t = clone(getSpecies('lasius_niger')) as SpeciesDef & { extra?: number };
    t.extra = 1;
    expect(() => validateSpecies(t, BIBLIOGRAPHY)).toThrow(/extra/);
  });
  it('validateFoods and validateBibliography accept the shipped files', () => {
    expect(() => validateFoods(clone(FOODS), BIBLIOGRAPHY)).not.toThrow();
    expect(() => validateBibliography(clone(BIBLIOGRAPHY))).not.toThrow();
  });
  it('rejects a bibliography entry with an unknown status', () => {
    const b = clone(BIBLIOGRAPHY);
    (b.entries['spec'] as { status: string }).status = 'maybe';
    expect(() => validateBibliography(b)).toThrow(/status/);
  });
});

describe('data hash input (ADR-005 section 8)', () => {
  it('is canonical JSON: the same for any key order', () => {
    const reverseKeys = (v: unknown): unknown =>
      Array.isArray(v)
        ? v.map(reverseKeys)
        : v !== null && typeof v === 'object'
          ? Object.fromEntries(
              Object.entries(v)
                .reverse()
                .map(([k, x]) => [k, reverseKeys(x)]),
            )
          : v;
    const reordered = { ...DATA_FILES, tuning: reverseKeys(DATA_FILES.tuning) } as DataFiles;
    expect(canonicalDataFor(reordered, 'trail-toy')).toBe(
      canonicalDataFor(DATA_FILES, 'trail-toy'),
    );
    expect(canonicalDataFor(reordered, 'm1-colony')).toBe(
      canonicalDataFor(DATA_FILES, 'm1-colony'),
    );
  });
  it('a toy run hashes no species, no foods and no colony tuning', () => {
    const t = canonicalDataFor(DATA_FILES, 'trail-toy');
    expect(t.startsWith('{"foods":null,"scenario":{')).toBe(true);
    expect(t).toContain('"species":[]');
    expect(t).not.toContain('physiologyPeriodTicks');
    expect(t).not.toContain('commonName');
  });
  it('a living run hashes its species, foods and tuning, without sources and names', () => {
    const t = canonicalDataFor(DATA_FILES, 'm1-colony');
    expect(t).toContain('"id":"lasius_niger"');
    expect(t).toContain('physiologyPeriodTicks');
    expect(t).toContain('"honeydew"');
    expect(t).not.toContain('"sources"');
    expect(t).not.toContain('Black garden ant');
  });
  it('adding a scenario changes no other scenario bytes', () => {
    const extra: ScenarioDef = { ...clone(getScenario('trail-toy')), id: 'extra-toy' };
    const files: DataFiles = { ...DATA_FILES, scenarios: [...ALL_SCENARIOS, extra] };
    for (const s of ALL_SCENARIOS) {
      expect(canonicalDataFor(files, s.id)).toBe(canonicalDataFor(DATA_FILES, s.id));
    }
  });
  it('editing living-model data leaves the toy bytes alone, and the living bytes change', () => {
    const t = clone(TUNING);
    t.colony.thresholdBaseQ8 = 100;
    const files: DataFiles = { ...DATA_FILES, tuning: t };
    expect(canonicalDataFor(files, 'trail-toy')).toBe(canonicalDataFor(DATA_FILES, 'trail-toy'));
    expect(canonicalDataFor(files, 'm1-colony')).not.toBe(
      canonicalDataFor(DATA_FILES, 'm1-colony'),
    );
    const u = clone(TUNING);
    u.ant.followGain = 5;
    expect(canonicalDataFor({ ...DATA_FILES, tuning: u }, 'trail-toy')).not.toBe(
      canonicalDataFor(DATA_FILES, 'trail-toy'),
    );
  });
  it('a citation or name edit changes nothing', () => {
    const sp = clone(SPECIES[0] as SpeciesDef);
    sp.commonName = 'Other name';
    sp.sources['/castes/worker/speedCmS'] = { keys: ['spec'], conf: 'gen', verify: false };
    const files: DataFiles = { ...DATA_FILES, species: [sp] };
    expect(canonicalDataFor(files, 'm1-colony')).toBe(canonicalDataFor(DATA_FILES, 'm1-colony'));
  });
  it('the bundle is ASCII, and DATA_BUNDLE_BYTES is the golden scenario', () => {
    expect(DATA_BUNDLE_BYTES).toEqual(dataBytesFor('trail-toy'));
    expect(text(DATA_BUNDLE_BYTES)[0]).toBe('{');
    expect(() => dataBytesFor('nope')).toThrow(/nope/);
  });
});
