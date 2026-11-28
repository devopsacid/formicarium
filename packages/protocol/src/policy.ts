/**
 * Player policy intents (ADR-008 section g.1) and their log record payload (section i.5).
 * Pure: no `Math` beyond the allow-list, no allocation outside the codec helpers' results.
 */

/** Policy ids, fixed forever. */
export const PolicyKey = {
  FORAGE_BIAS: 0,
  NURSE_BIAS: 1,
  DIG_BIAS: 2,
  GUARD_BIAS: 3,
  CASTE_MAJOR_PCT: 4,
  CASTE_REPRO_PCT: 5,
  RISK: 6,
  /** ADR-009 section 6.4: scales the budding threshold; ignored without the `budding` mechanic. */
  EXPANSION: 7,
} as const;
export type PolicyKey = (typeof PolicyKey)[keyof typeof PolicyKey];
export const POLICY_KEY_COUNT = 8;

export interface PolicyIntent {
  kind: 'policy';
  colony: number;
  key: PolicyKey;
  /** Integer within `policyRange(key)`. */
  value: number;
}

/** Inclusive integer range per key, indexed by key id. */
export const POLICY_MIN: readonly number[] = [-100, -100, -100, -100, 0, 0, -100, -100];
export const POLICY_MAX: readonly number[] = [100, 100, 100, 100, 100, 100, 100, 100];

export function isPolicyKey(key: unknown): key is PolicyKey {
  return typeof key === 'number' && Number.isInteger(key) && key >= 0 && key < POLICY_KEY_COUNT;
}

/** True when `value` is an integer inside the key's range (false for an unknown key). */
export function isPolicyValue(key: number, value: number): boolean {
  if (!isPolicyKey(key) || !Number.isInteger(value)) return false;
  return value >= (POLICY_MIN[key] as number) && value <= (POLICY_MAX[key] as number);
}

/** Default value of every key: neutral (0) for biases and RISK, 0 for the caste percentages. */
export const POLICY_DEFAULT = 0;

/** Log payload bytes of a `policy` record: u8 colony, u8 key, i8 value, u8 0. */
export const POLICY_PAYLOAD_BYTES = 4;

/** Write the payload at byte `at` of `view` (the 4 bytes must be zero or are overwritten). */
export function writePolicyPayload(view: DataView, at: number, intent: PolicyIntent): void {
  view.setUint8(at, intent.colony);
  view.setUint8(at + 1, intent.key);
  view.setInt8(at + 2, intent.value);
  view.setUint8(at + 3, 0);
}

/**
 * Read a payload. Throws on a non-zero pad byte, an unknown key or an out-of-range value, so the
 * reader rejects what the writer could never have produced.
 */
export function readPolicyPayload(
  view: DataView,
  at: number,
): { colony: number; key: PolicyKey; value: number } {
  const colony = view.getUint8(at);
  const key = view.getUint8(at + 1);
  const value = view.getInt8(at + 2);
  if (view.getUint8(at + 3) !== 0) throw new Error('policy record pad byte is not zero');
  if (!isPolicyKey(key)) throw new Error(`unknown policy key ${key}`);
  if (!isPolicyValue(key, value))
    throw new Error(`policy value ${value} out of range for key ${key}`);
  return { colony, key, value };
}
