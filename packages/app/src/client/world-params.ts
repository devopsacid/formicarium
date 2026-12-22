import { STUBS_ENABLED } from '../stubs-enabled.ts';
import { CHAPTERS, isStepId, type ChapterId, type StepId } from '@formicarium/ui';
import { KNOWN_SCENARIOS, PREDATORS_REAL_ENABLED, predatorsSwitchOf } from './scenario-table.ts';

/** URL parameters that choose the world: `?scenario=`, `?seed=`, `?ants=`, `?dots=`, `?replay=`. */
export const DEFAULT_SCENARIO = 'env-garden';
export const DEFAULT_SEED = 1;
/** Largest initial ant count the UI offers (the bench scenario). */
export const MAX_ANTS = 20_000;

/** `?tutorial=meadow|duel&step=m3`: valid only with the chapter's own scenario. */
export interface TutorialParam {
  chapter: ChapterId;
  /** Undefined = the chapter's first step. */
  step: StepId | null;
}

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
  /** Tutorial mode, or null (no parameter, an unknown value, or the wrong scenario). */
  tutorial: TutorialParam | null;
  /**
   * The run's predators flag (`?predators=1|0`, ADR-015 section 6.4): the URL value, else the
   * scenario's default; false for a world without the switch and for a build without predators.
   */
  predators: boolean;
}

export interface WorldChoice {
  scenario: string;
  seed: number;
  antCount?: number;
  /** The predators switch; undefined = the scenario's default. Dropped for a world without the switch. */
  predators?: boolean;
  /** Start a tutorial chapter in this world (the only way `tutorial` reaches the URL). */
  tutorial?: { chapter: ChapterId; step: StepId };
}

/** Same-origin absolute path of plain segments: no `..`, `.`, `//`, query, scheme or escapes. */
export function isSafeReplayPath(path: string): boolean {
  if (path.length > 200 || !/^(?:\/[A-Za-z0-9_.-]+)+$/.test(path)) return false;
  return path.split('/').every((segment) => segment !== '.' && segment !== '..');
}

/** Stub scenarios (dev and e2e builds): N dots, the v2 to v4 fixtures, the scripted wars. */
const STUB_ID =
  'stub:(?:\\d{1,6}|v[234]|v4-founding|v4-ended|war|war-watch|war-draw|predators|predators-paused)';
const SCENARIO_RE = new RegExp(`^(?:[a-z0-9][a-z0-9-]{0,40}|${STUB_ID})$`);
const STUB_RE = new RegExp(`^${STUB_ID}$`);
/** Tools-only scenarios the e2e budget specs start by URL (dev and e2e builds only, like the stubs). */
const E2E_ONLY_SCENARIOS: readonly string[] = ['bench-20k-nest'];

function uint(raw: string | null): number | null {
  if (raw === null || !/^\d{1,10}$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) ? n : null;
}

function parseTutorial(
  raw: string | null,
  step: string | null,
  scenario: string,
): TutorialParam | null {
  const chapter = CHAPTERS.find((c) => c.id === raw);
  if (chapter === undefined || chapter.scenario !== scenario) return null;
  const known = isStepId(step) && chapter.steps.some((s) => s.id === step);
  return { chapter: chapter.id, step: known ? (step as StepId) : null };
}

/** Whether this build can run predators at all: the real sim has them, or the stub backend is in the build. */
function predatorsBuild(stubs: boolean): boolean {
  return PREDATORS_REAL_ENABLED || stubs;
}

/** Whether this build can run predators at all (the World dialog shows the switch only then). */
export function predatorsOffered(stubs: boolean = STUBS_ENABLED): boolean {
  return predatorsBuild(stubs);
}

/** The flag a run starts with: the URL value (anything but `0`) else the scenario's default. */
function predatorsFlag(raw: string | null, scenario: string, stubs: boolean): boolean {
  const sw = predatorsSwitchOf(scenario);
  if (sw === 'hidden' || !predatorsBuild(stubs)) return false;
  if (raw === null) return sw === 'on';
  return raw !== '0';
}

/** `stubs`: whether `stub:N` scenarios exist in this build (dev and e2e builds only). */
export function parseWorldParams(search: string, stubs: boolean = STUBS_ENABLED): WorldParams {
  const p = new URLSearchParams(search);
  const requested = p.get('scenario');
  let scenario = requested ?? '';
  if (!SCENARIO_RE.test(scenario)) scenario = DEFAULT_SCENARIO;
  const known =
    requested !== null &&
    (KNOWN_SCENARIOS.includes(requested) ||
      (stubs && (STUB_RE.test(requested) || E2E_ONLY_SCENARIOS.includes(requested))));
  const unknownScenario =
    requested !== null && requested !== '' && !known ? requested.slice(0, 60) : null;
  if (unknownScenario !== null) scenario = DEFAULT_SCENARIO;
  const dots = uint(p.get('dots'));
  if (stubs && p.get('scenario') === null && dots !== null && dots > 0) scenario = `stub:${dots}`;
  const seedRaw = uint(p.get('seed'));
  const seed = seedRaw !== null && seedRaw < 2 ** 32 ? seedRaw : DEFAULT_SEED;
  const ants = uint(p.get('ants'));
  const replay = p.get('replay');
  const tutorial = parseTutorial(p.get('tutorial'), p.get('step'), scenario);
  return {
    scenario,
    seed,
    // 0 means "not set", like the form: the scenario's own count
    antCount: ants === null || ants === 0 ? undefined : Math.min(ants, MAX_ANTS),
    unknownScenario,
    replay: replay !== null && isSafeReplayPath(replay) ? replay : null,
    replayRejected: replay !== null && !isSafeReplayPath(replay),
    tutorial,
    predators: predatorsFlag(p.get('predators'), scenario, stubs),
  };
}

/** Query string for `choice`, keeping unrelated parameters (bridge mode) of `current`. */
export function worldSearch(
  current: string,
  choice: WorldChoice,
  stubs: boolean = STUBS_ENABLED,
): string {
  const p = new URLSearchParams(current);
  for (const key of ['dots', 'replay', 'ants', 'tutorial', 'step', 'predators']) p.delete(key);
  p.set('scenario', choice.scenario);
  p.set('seed', String(choice.seed));
  if (choice.antCount !== undefined) p.set('ants', String(choice.antCount));
  const sw = predatorsSwitchOf(choice.scenario);
  if (sw !== 'hidden' && predatorsBuild(stubs))
    p.set('predators', (choice.predators ?? sw === 'on') ? '1' : '0');
  if (choice.tutorial !== undefined) {
    p.set('tutorial', choice.tutorial.chapter);
    p.set('step', choice.tutorial.step);
  }
  return `?${p.toString()}`;
}

/** `?debug=1` opens the developer panel (the same panel as the "..." menu item). */
export function debugRequested(search: string): boolean {
  return new URLSearchParams(search).get('debug') === '1';
}
