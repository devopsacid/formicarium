import { STUBS_ENABLED } from '../stubs-enabled.ts';
import { KNOWN_SCENARIOS } from './scenario-table.ts';

/** URL parameters that choose the world: `?scenario=`, `?seed=`, `?ants=`, `?dots=`, `?replay=`. */
export const DEFAULT_SCENARIO = 'trail-toy';
export const DEFAULT_SEED = 1;
/** Largest initial ant count the UI offers (the bench scenario). */
export const MAX_ANTS = 20_000;

export interface WorldParams {
  scenario: string;
  seed: number;
  /** Undefined = the scenario's own ant count. */
  antCount: number | undefined;
  /** Same-origin URL of an FLG1 log to replay headless, or null. */
  replay: string | null;
  /** `?scenario=` named something that is not a scenario (shown as an error, nothing starts). */
  unknownScenario: string | null;
  /** `?replay=` was given but is not an acceptable same-origin path. */
  replayRejected: boolean;
}

export interface WorldChoice {
  scenario: string;
  seed: number;
  antCount?: number;
}

/** Same-origin absolute path of plain segments: no `..`, `.`, `//`, query, scheme or escapes. */
export function isSafeReplayPath(path: string): boolean {
  if (path.length > 200 || !/^(?:\/[A-Za-z0-9_.-]+)+$/.test(path)) return false;
  return path.split('/').every((segment) => segment !== '.' && segment !== '..');
}

/** Stub scenarios (dev and e2e builds): N dots, the v2 to v4 fixtures, the scripted wars. */
const STUB_ID = 'stub:(?:\\d{1,6}|v[234]|v4-founding|v4-ended|war|war-watch|war-draw)';
const SCENARIO_RE = new RegExp(`^(?:[a-z0-9][a-z0-9-]{0,40}|${STUB_ID})$`);
const STUB_RE = new RegExp(`^${STUB_ID}$`);

function uint(raw: string | null): number | null {
  if (raw === null || !/^\d{1,10}$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) ? n : null;
}

/** `stubs`: whether `stub:N` scenarios exist in this build (dev and e2e builds only). */
export function parseWorldParams(search: string, stubs: boolean = STUBS_ENABLED): WorldParams {
  const p = new URLSearchParams(search);
  const requested = p.get('scenario');
  let scenario = requested ?? '';
  if (!SCENARIO_RE.test(scenario)) scenario = DEFAULT_SCENARIO;
  const known =
    requested !== null &&
    (KNOWN_SCENARIOS.includes(requested) || (stubs && STUB_RE.test(requested)));
  const unknownScenario =
    requested !== null && requested !== '' && !known ? requested.slice(0, 60) : null;
  if (unknownScenario !== null) scenario = DEFAULT_SCENARIO;
  const dots = uint(p.get('dots'));
  if (stubs && p.get('scenario') === null && dots !== null && dots > 0) scenario = `stub:${dots}`;
  const seedRaw = uint(p.get('seed'));
  const seed = seedRaw !== null && seedRaw < 2 ** 32 ? seedRaw : DEFAULT_SEED;
  const ants = uint(p.get('ants'));
  const replay = p.get('replay');
  return {
    scenario,
    seed,
    // 0 means "not set", like the form: the scenario's own count
    antCount: ants === null || ants === 0 ? undefined : Math.min(ants, MAX_ANTS),
    unknownScenario,
    replay: replay !== null && isSafeReplayPath(replay) ? replay : null,
    replayRejected: replay !== null && !isSafeReplayPath(replay),
  };
}

/** Query string for `choice`, keeping unrelated parameters (bridge mode) of `current`. */
export function worldSearch(current: string, choice: WorldChoice): string {
  const p = new URLSearchParams(current);
  for (const key of ['dots', 'replay', 'ants']) p.delete(key);
  p.set('scenario', choice.scenario);
  p.set('seed', String(choice.seed));
  if (choice.antCount !== undefined) p.set('ants', String(choice.antCount));
  return `?${p.toString()}`;
}

/** `?debug=1` opens the developer panel (the same panel as the "..." menu item). */
export function debugRequested(search: string): boolean {
  return new URLSearchParams(search).get('debug') === '1';
}
