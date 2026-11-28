/**
 * Game setup (ADR-009 section 6.3): what the New Game screen composes. Ids match
 * `^[a-z0-9_.]+$` (biome `garden`, start `lasius_niger.colony10`). Pure helpers, no data imports.
 */

export type Difficulty = 0 | 1 | 2;
export const DIFFICULTY_COUNT = 3;
/** Difficulty ids on the wire and in the log: easy, normal, hard. */
export const DifficultyLevel = { EASY: 0, NORMAL: 1, HARD: 2 } as const;

export interface GameSetup {
  biome: string;
  start: string;
  difficulty: Difficulty;
}

const ID_CHARS = /^[a-z0-9_.]+$/;

export function isSetupId(id: unknown): id is string {
  return typeof id === 'string' && id.length > 0 && id.length <= 120 && ID_CHARS.test(id);
}

export function isDifficulty(d: unknown): d is Difficulty {
  return d === 0 || d === 1 || d === 2;
}

export function isGameSetup(s: unknown): s is GameSetup {
  if (typeof s !== 'object' || s === null) return false;
  const o = s as Record<string, unknown>;
  return isSetupId(o['biome']) && isSetupId(o['start']) && isDifficulty(o['difficulty']);
}

/** Header id of a composed setup: `<biome>/<start>` (difficulty has its own header byte). */
export function setupId(setup: Pick<GameSetup, 'biome' | 'start'>): string {
  return `${setup.biome}/${setup.start}`;
}

/** Inverse of `setupId`; null when the id is not exactly `<biome>/<start>` with valid ids. */
export function parseSetupId(id: string): { biome: string; start: string } | null {
  const slash = id.indexOf('/');
  if (slash < 0 || id.indexOf('/', slash + 1) >= 0) return null;
  const biome = id.slice(0, slash);
  const start = id.slice(slash + 1);
  return isSetupId(biome) && isSetupId(start) ? { biome, start } : null;
}
