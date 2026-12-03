import { describe, expect, it } from 'vitest';
import {
  BIBLIOGRAPHY,
  DATA_FILES,
  FOODS,
  MATERIALS,
  SPECIES,
  TUNING,
  type DataFiles,
  type SpeciesDef,
} from '@formicarium/data';
import { buildDataReport, dataReportCommand, formatDataReport } from './data-report.ts';

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

describe('fm data-report', () => {
  const r = buildDataReport(DATA_FILES, BIBLIOGRAPHY);

  it('counts every sourced value by confidence code (species, foods and materials)', () => {
    const sourced =
      SPECIES.reduce((n, s) => n + Object.keys(s.sources).length, 0) +
      Object.keys(FOODS.sources).length +
      Object.keys(MATERIALS.sources).length;
    expect(r.counts.total).toBe(sourced);
    expect(
      r.counts.byConf.Ln + r.counts.byConf.rel + r.counts.byConf.gen + r.counts.byConf.des,
    ).toBe(sourced);
    // body lengths, queen lifespan, worker mass and lifespan (R.1), founding brood ratio (M2-D)
    expect(r.counts.byConf.Ln).toBe(6);
    expect(r.counts.byConf.des).toBeGreaterThan(30);
  });

  it('lists exactly the rows with verify: true, each with value, unit, keys and source status', () => {
    const verifyEntries =
      SPECIES.reduce((n, s) => n + Object.values(s.sources).filter((x) => x.verify).length, 0) +
      Object.values(FOODS.sources).filter((x) => x.verify).length +
      Object.values(MATERIALS.sources).filter((x) => x.verify).length;
    expect(r.review).toHaveLength(verifyEntries);
    expect(r.counts.verify).toBe(verifyEntries);
    const speed = r.review.find((x) => x.pointer === '/castes/worker/speedCmS');
    expect(speed).toMatchObject({
      file: 'species/lasius_niger',
      value: 3,
      unit: 'CmS',
      conf: 'des',
    });
    expect(speed?.description).toMatch(/walking speed/i);
    const body = r.review.find((x) => x.pointer === '/castes/worker/bodyLengthMm');
    expect(body?.keys).toEqual([{ key: 'seifert2007', status: 'to-verify' }]);
    expect(
      r.review.find((x) => x.pointer === '/castes/worker/reserveCapacityUgSugar'),
    ).toBeUndefined();
  });

  it('lists the M2 rows: materials, the species founding block and the M2 tuning sections', () => {
    const span = r.review.find((x) => x.pointer === '/materials/topsoil/spanMoistCm');
    expect(span).toMatchObject({ file: 'materials', value: 8, unit: 'Cm', conf: 'des' });
    const shaft = r.review.find((x) => x.pointer === '/foundingParams/foundingShaftDepthCm');
    expect(shaft).toMatchObject({ file: 'species/lasius_niger', value: 10, conf: 'des' });
    const rows = r.tuningReview.map((x) => x.pointer);
    expect(rows).toContain('/water/drownHazardPerGameHour');
    expect(rows).toContain('/founding/foundingHazardPerGameHour');
    expect(rows).toContain('/collapse/rainWetDepthCm');
    expect(rows).not.toContain('/soil/grainsPerCellCount');
  });

  it('lists the tuning rows the numbers file marks for review', () => {
    const rows = r.tuningReview.map((x) => x.pointer);
    expect(rows).toContain('/colony/sourceFeedS');
    expect(rows).toContain('/colony/deathCueDelaySec');
    expect(rows).toContain('/colony/middenMinDistanceFromEntranceCm');
    expect(rows).not.toContain('/colony/thresholdBaseQ8');
    expect(r.tuningReview.find((x) => x.pointer === '/colony/sourceFeedS')?.value).toBe(
      TUNING.colony.sourceFeedS,
    );
  });

  it('lists the bibliography keys still to verify that the data cites, with the pointers citing them', () => {
    const k = r.keysToVerify.find((x) => x.key === 'seifert2007');
    expect(k?.usedBy).toContain('species/lasius_niger/castes/worker/bodyLengthMm');
    expect(r.keysToVerify.map((x) => x.key)).not.toContain('holldobler2009'); // not cited by any value
    expect(r.keysToVerify.every((x) => BIBLIOGRAPHY.entries[x.key]?.status === 'to-verify')).toBe(
      true,
    );
  });

  it('follows a verify flag when it is edited', () => {
    const sp = clone(SPECIES[0] as SpeciesDef);
    sp.sources['/castes/worker/speedCmS'] = { keys: ['spec'], conf: 'des', verify: false };
    const files: DataFiles = { ...DATA_FILES, species: [sp] };
    const x = buildDataReport(files, BIBLIOGRAPHY);
    expect(x.review.find((y) => y.pointer === '/castes/worker/speedCmS')).toBeUndefined();
    expect(x.counts.verify).toBe(r.counts.verify - 1);
  });

  it('formats a readable review list and summary', () => {
    const text = formatDataReport(r);
    expect(text).toContain('values by confidence');
    expect(text).toContain('to review: ' + r.counts.verify);
    expect(text).toContain('/castes/worker/freshMassMg');
    expect(text).toContain('seifert2007');
  });

  it('the command prints and exits 0', () => {
    const out = dataReportCommand([]);
    expect(out.code).toBe(0);
    expect(out.lines.join('\n')).toContain('review');
    expect(dataReportCommand(['--bogus']).code).toBe(2);
  });
});
