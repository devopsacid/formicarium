export const PACKAGE_NAME = '@formicarium/data';
export * from './types.ts';
export * from './validate.ts';

import scenariosJson from './scenarios.json';
import tuningJson from './tuning.json';
import type { ScenarioDef, Tuning } from './types.ts';
import { validateScenario, validateTuning } from './validate.ts';

/** Validated gameplay tunables. */
export const TUNING: Tuning = validateTuning(tuningJson);

/** Validated scenario definitions. */
export const SCENARIOS: readonly ScenarioDef[] = (scenariosJson as unknown[]).map((s) =>
  validateScenario(s),
);

export function getScenario(id: string): ScenarioDef {
  const s = SCENARIOS.find((x) => x.id === id);
  if (s === undefined) throw new Error(`unknown scenario ${id}`);
  return s;
}

/**
 * The data bundle as UTF-8 bytes (the data is ASCII): tuning then scenarios in file order. The
 * sim hashes these with murmur3_32 to get the `dataHash` of FLG1 headers (ADR-004).
 */
export const DATA_BUNDLE_BYTES: Uint8Array = (() => {
  const text = JSON.stringify({ tuning: TUNING, scenarios: SCENARIOS });
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c > 127) throw new Error('data bundle must be ASCII');
    out[i] = c;
  }
  return out;
})();
