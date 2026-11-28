/** URL parameters that choose the world: `?scenario=`, `?seed=`, `?ants=`, `?dots=`, `?replay=`. */
export const DEFAULT_SCENARIO = 'trail-toy';
export const DEFAULT_SEED = 1;
/** Largest initial ant count the UI offers (the bench scenario). */
export const MAX_ANTS = 20_000;
/** Scenarios of the data package the "New world" control offers, in display order. */
export const SCENARIO_CHOICES = ['trail-toy', 'two-sources', 'bench-20k'] as const;

export interface WorldParams {
  scenario: string;
  seed: number;
  /** Undefined = the scenario's own ant count. */
  antCount: number | undefined;
  /** Same-origin URL of an FLG1 log to replay headless, or null. */
  replay: string | null;
}

export interface WorldChoice {
  scenario: string;
  seed: number;
  antCount?: number;
}

const SCENARIO_RE = /^(?:[a-z0-9][a-z0-9-]{0,40}|stub:\d{1,6})$/;

function uint(raw: string | null): number | null {
  if (raw === null || !/^\d{1,10}$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) ? n : null;
}

export function parseWorldParams(search: string): WorldParams {
  const p = new URLSearchParams(search);
  let scenario = p.get('scenario') ?? '';
  if (!SCENARIO_RE.test(scenario)) scenario = DEFAULT_SCENARIO;
  const dots = uint(p.get('dots'));
  if (p.get('scenario') === null && dots !== null && dots > 0) scenario = `stub:${dots}`;
  const seedRaw = uint(p.get('seed'));
  const seed = seedRaw !== null && seedRaw < 2 ** 32 ? seedRaw : DEFAULT_SEED;
  const ants = uint(p.get('ants'));
  const replay = p.get('replay');
  return {
    scenario,
    seed,
    antCount: ants === null ? undefined : Math.min(ants, MAX_ANTS),
    replay: replay !== null && /^\/(?!\/)[\w./-]{1,200}$/.test(replay) ? replay : null,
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
