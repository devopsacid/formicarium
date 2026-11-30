import {
  NestWarState,
  WAR_NONE_COLONY,
  WarEndReason,
  WarProfileId,
  WarState,
  type WarColonyRow,
  type WarPanel,
} from '@formicarium/protocol';
import type { MessageKey } from '../i18n/index.ts';

/** Ticks per minute of world time (10 ticks per second). */
const TICKS_PER_MINUTE = 600;

/** True while a war scenario runs or has ended (layout 5 `WAR_STATE` is not 0). */
export function isWar(panel: WarPanel | null): panel is WarPanel {
  return panel !== null && panel.state !== WarState.NONE && panel.colonies.length > 0;
}

/** Observer mode: the computer runs every colony (`WAR_PLAYER_COLONY` is 255). */
export function isObserver(panel: WarPanel): boolean {
  return panel.playerColony === WAR_NONE_COLONY;
}

/** The player's colony, or null when watching. */
export function playerColonyOf(panel: WarPanel | null): number | null {
  if (!isWar(panel) || isObserver(panel)) return null;
  return panel.playerColony < panel.colonyCount ? panel.playerColony : null;
}

/** Colony letter: A, B, C, D. */
export function colonyLetter(colony: number): string {
  return String.fromCharCode(65 + Math.min(Math.max(Math.trunc(colony) || 0, 0), 25));
}

export type WarOutcome = { kind: 'running' } | { kind: 'win'; colony: number } | { kind: 'draw' };

/** What the battle came to: still running, a winner, or a draw. */
export function outcomeOf(panel: WarPanel): WarOutcome {
  if (panel.state !== WarState.ENDED) return { kind: 'running' };
  if (panel.winner !== WAR_NONE_COLONY && panel.winner < panel.colonyCount)
    return { kind: 'win', colony: panel.winner };
  return { kind: 'draw' };
}

const REASON_KEYS: Readonly<Record<number, MessageKey>> = {
  [WarEndReason.ELIMINATION]: 'war.reason.elimination',
  [WarEndReason.RAIDED_OUT]: 'war.reason.raidedOut',
  [WarEndReason.TIMEOUT]: 'war.reason.timeout',
};

/** Message key of the end reason; null when the sim gave none. */
export function reasonKey(reason: number): MessageKey | null {
  return REASON_KEYS[reason] ?? null;
}

const NEST_KEYS: Readonly<Record<number, MessageKey>> = {
  [NestWarState.OK]: 'war.nest.ok',
  [NestWarState.UNDER_ATTACK]: 'war.nest.underAttack',
  [NestWarState.BREACHED]: 'war.nest.breached',
  [NestWarState.RAIDED_OUT]: 'war.nest.raidedOut',
};

export function nestStateKey(state: number): MessageKey {
  return NEST_KEYS[state] ?? 'war.nest.ok';
}

const PROFILE_KEYS: Readonly<Record<number, MessageKey>> = {
  [WarProfileId.GENERIC]: 'war.profile.generic',
  [WarProfileId.LASIUS_NIGER]: 'war.profile.lasiusNiger',
  [WarProfileId.TETRAMORIUM_CAESPITUM]: 'war.profile.tetramoriumCaespitum',
};

export function profileKey(profileId: number): MessageKey {
  return PROFILE_KEYS[profileId] ?? 'war.profile.generic';
}

/** Length of the battle in minutes of world time: one decimal below 10 minutes, whole above. */
export function durationMinutes(endTick: number): number {
  const m = Math.max(0, endTick) / TICKS_PER_MINUTE;
  return m < 10 ? Math.round(m * 10) / 10 : Math.round(m);
}

/** Raid pressure as a whole percent (the word is pressure * 255 / breach units). */
export function pressurePercent(q8: number): number {
  return Math.min(100, Math.max(0, Math.round((q8 * 100) / 255)));
}

/** The numbers the war panel rows show, in row order. */
export type StatId = 'alive' | 'fighting' | 'injured' | 'dead' | 'kills' | 'food';
export const STAT_ROWS: readonly { id: StatId; key: MessageKey }[] = [
  { id: 'alive', key: 'war.hud.alive' },
  { id: 'fighting', key: 'war.hud.fighting' },
  { id: 'injured', key: 'war.hud.injured' },
  { id: 'dead', key: 'war.hud.dead' },
  { id: 'kills', key: 'war.hud.kills' },
  { id: 'food', key: 'war.hud.food' },
];

export function statValue(row: WarColonyRow, id: StatId): number {
  switch (id) {
    case 'alive':
      return row.alive;
    case 'fighting':
      return row.fighting;
    case 'injured':
      return row.injured;
    case 'dead':
      return row.deadCum;
    case 'kills':
      return row.killsCum;
    case 'food':
      return row.foodStore;
  }
}

/** Short tab text of the folded panel: the alive counts, "40 : 40". */
export function aliveSummary(panel: WarPanel): string {
  return panel.colonies.map((c) => String(c.alive)).join(' : ');
}
