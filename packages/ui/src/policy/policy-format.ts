import { POLICY_MAX, POLICY_MIN, PolicyKey } from '@formicarium/protocol';
import { formatNumber, type MessageKey } from '../i18n/index.ts';

/**
 * Largest threshold shift a bias slider can ask for, in Q8 units of threshold (ADR-008 g.1:
 * `policyTaskBiasMaxShiftQ8` in `tuning.json`). The main thread may not import the data package,
 * so the number is repeated here; it only scales the "in effect" read-out, never what is sent.
 */
export const POLICY_BIAS_MAX_SHIFT_Q8 = 40;

/** Whether the species of the running colony has a major caste (none of the M1 species does). */
export const SPECIES_HAS_MAJORS = false;

export interface PolicySliderSpec {
  key: PolicyKey;
  /** DOM id suffix and test hook. */
  id: string;
  label: MessageKey;
  /** Shows a target and a ramped value; the caste and risk sliders have none. */
  ramped: boolean;
  min: number;
  max: number;
  step: number;
  /** A short note under the slider (missing: none). */
  note?: MessageKey;
}

const spec = (
  key: PolicyKey,
  id: string,
  label: MessageKey,
  ramped: boolean,
  note?: MessageKey,
): PolicySliderSpec => ({
  key,
  id,
  label,
  ramped,
  min: POLICY_MIN[key] as number,
  max: POLICY_MAX[key] as number,
  step: 5,
  ...(note === undefined ? {} : { note }),
});

/** The task bias sliders, in the order of the task bar of the population section. */
export const TASK_SLIDERS: readonly PolicySliderSpec[] = [
  spec(PolicyKey.FORAGE_BIAS, 'forage', 'policy.forage', true),
  spec(PolicyKey.NURSE_BIAS, 'nurse', 'policy.nurse', true),
  spec(PolicyKey.DIG_BIAS, 'dig', 'policy.dig', true),
  spec(PolicyKey.GUARD_BIAS, 'guard', 'policy.guard', true),
];
export const RISK_SLIDER = spec(PolicyKey.RISK, 'risk', 'policy.risk', false, 'policy.risk.note');
export const CASTE_SLIDER = spec(
  PolicyKey.CASTE_MAJOR_PCT,
  'caste',
  'policy.caste',
  false,
  'policy.caste.note',
);

/**
 * A ramped bias (Q8 threshold shift, negative = more workers) as a slider value, rounded. The
 * sim ramps towards `targetQ8 = -value * maxShift / 100`, so this is the inverse.
 */
export function effectiveSliderValue(biasEffQ8: number): number {
  const v = Math.round((-biasEffQ8 * 100) / POLICY_BIAS_MAX_SHIFT_Q8);
  return v === 0 ? 0 : v; // no negative zero
}

/** "+25", "-10", "0": a signed whole number with a real minus sign for reading and speech. */
export function signedValue(v: number): string {
  return v > 0 ? `+${formatNumber(v)}` : v < 0 ? `−${formatNumber(-v)}` : '0';
}

export const clampPolicy = (key: number, v: number): number =>
  Math.min(Math.max(Math.round(v), POLICY_MIN[key] as number), POLICY_MAX[key] as number);
