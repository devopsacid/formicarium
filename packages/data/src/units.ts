/**
 * Allowed unit suffixes of numeric data keys (ADR-001 rule: units live in names; ADR-005 §3).
 * Longer suffixes first is not required: a key only has to end with one of them.
 */
export const UNIT_SUFFIXES = [
  // M0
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
  // ADR-005 §3
  'RealDays',
  'RealYears',
  'PerRealDay',
  'Sec',
  'GameDays',
  'PerGameDay',
  'Mm',
  'Mg',
  'Ug',
  'UgSugar',
  'UgPrey',
  'C',
  'Ratio',
  // added by S1-A: area and force, used by the nest and (M4) bite
  'Cm2',
  'Mn',
] as const;

export type UnitSuffix = (typeof UNIT_SUFFIXES)[number];

export function hasUnitSuffix(key: string, suffix: string): boolean {
  return key.length > suffix.length && key.endsWith(suffix);
}
