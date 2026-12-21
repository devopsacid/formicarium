/**
 * "Skip to next event" (ADR-004 addendum 2026-12-21, protocol 8): the events that stop a skip and
 * the pure rule that finds them. A skip is not an input: the worker only runs ticks faster, so it
 * is not logged and a replay never sees it. The rule reads the aggregates the worker already
 * writes (words of layouts 2, 4, 5 and 6) and allocates nothing.
 */
import { ColonyFlag } from './aggregates-v2.ts';
import { FoundingState } from './aggregates-v4.ts';
import { BirdState } from './predators.ts';
import { Agg } from './snapshot-layout.ts';
import { DEFAULT_DAYS_PER_SEASON, SEASONS_PER_YEAR, TICKS_PER_DAY } from './time.ts';
import { NestWarState, WarCol, WarState } from './war-panel.ts';

/** Why a skip ended or was refused (`skipEnd.event`). Values are wire values: append only. */
export const SkipEvent = {
  /** No event: the rule found nothing. */
  NONE: 0,
  /** The player cancelled (Pause, a speed button, or the skip button again). */
  CANCELLED: 1,
  /** The hard cap of `SKIP_CAP_TICKS` ran out. */
  CAP: 2,
  /** Refused at the start: the queen is waiting for a nest site, only the player can end that. */
  NEEDS_SITE: 3,
  /** Refused at the start, or stopped: the colony has ended. */
  COLONY_ENDED: 4,
  /** Founding state DIGGING: the queen has picked the spot and started to dig in. */
  DUG_IN: 5,
  /** Founding state SEALED: the queen has sealed the nest and settled in. */
  SEALED: 6,
  /** Founding state NANITICS: the first workers hatched. */
  FIRST_WORKERS: 7,
  /** Founding state OPEN: the workers opened the nest. */
  NEST_OPEN: 8,
  FIRST_EGG: 9,
  FIRST_LARVA: 10,
  FIRST_PUPA: 11,
  /** The first worker of a colony that did not found (detail 1). */
  FIRST_WORKER: 12,
  /** Worker count reached a milestone of `SKIP_WORKER_MILESTONES` (detail = the milestone). */
  WORKER_MILESTONE: 13,
  /** A new season began (detail = season 0..3). */
  SEASON: 14,
  RAIN: 15,
  QUEEN_DIED: 16,
  /** The player's nest came under attack or worse (detail = `NestWarState`). */
  NEST_ATTACKED: 17,
  WAR_ENDED: 18,
  /** The worker has no run (or it halted). */
  UNAVAILABLE: 19,
  /** Protocol 9: a bird event begins (`Agg.BIRD_STATE` goes from NONE to CIRCLING). */
  BIRD: 20,
  /** Protocol 9: the first predator kill of the run (a latch; single later kills never stop a skip). */
  FIRST_PREDATOR_KILL: 21,
} as const;
export type SkipEvent = (typeof SkipEvent)[keyof typeof SkipEvent];

/** Longest skip, in ticks: one game season (a season change always stops it earlier). */
export const SKIP_CAP_TICKS = DEFAULT_DAYS_PER_SEASON * TICKS_PER_DAY;
/** The host looks at the aggregates every this many ticks while skipping (0.5 s of sim time). */
export const skipCheckEvery = 5;
/** Worker counts that stop a skip: the first worker, then these. */
export const SKIP_WORKER_MILESTONES: readonly number[] = [
  1, 5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10_000,
];

const SEASON_TICKS = DEFAULT_DAYS_PER_SEASON * TICKS_PER_DAY;

function predatorKills(agg: Int32Array): number {
  return (agg[Agg.PRED_KILLS_HUNTER_CUM] as number) + (agg[Agg.PRED_KILLS_BIRD_CUM] as number);
}

function milestoneIndex(workers: number): number {
  let n = 0;
  while (n < SKIP_WORKER_MILESTONES.length && (SKIP_WORKER_MILESTONES[n] as number) <= workers) n++;
  return n;
}

/**
 * The stop rule. One instance lives as long as the run in the worker: the "first egg" style
 * latches persist across skips, so a first is reported once. `begin` takes the baseline of a new
 * skip; `check` returns the event the aggregates show now (or NONE) and moves the baseline on.
 * `detail` carries the number that belongs to the last event (milestone, season, war state).
 */
export class SkipWatch {
  /** Number that goes with the last event reported by `check`. */
  detail = 0;
  private startTick = 0;
  private founding = 0;
  private season = 0;
  private rain = 0;
  private queenAlive = false;
  private warState = 0;
  private nestWar = 0;
  private eggSeen = false;
  private larvaSeen = false;
  private pupaSeen = false;
  private milestoneReached = 0;
  private birdState = 0;
  private predatorKillSeen = false;

  constructor(private readonly capTicks: number = SKIP_CAP_TICKS) {}

  begin(agg: Int32Array, tick: number): void {
    this.startTick = tick;
    this.detail = 0;
    this.founding = agg[Agg.FOUNDING_STATE] as number;
    this.season = Math.floor(tick / SEASON_TICKS);
    this.rain = agg[Agg.RAIN_ACTIVE] as number;
    this.queenAlive = ((agg[Agg.COLONY_FLAGS] as number) & ColonyFlag.QUEEN_ALIVE) !== 0;
    this.warState = agg[Agg.WAR_STATE] as number;
    this.nestWar = this.playerNestState(agg);
    this.eggSeen ||= (agg[Agg.EGGS] as number) > 0 || (agg[Agg.EGGS_LAID_CUM] as number) > 0;
    this.larvaSeen ||= (agg[Agg.LARVAE] as number) > 0;
    this.pupaSeen ||= (agg[Agg.PUPAE] as number) > 0 || (agg[Agg.ECLOSED_CUM] as number) > 0;
    this.milestoneReached = Math.max(
      this.milestoneReached,
      milestoneIndex(agg[Agg.WORKERS] as number),
    );
    this.birdState = agg[Agg.BIRD_STATE] as number;
    this.predatorKillSeen ||= predatorKills(agg) > 0;
  }

  private playerNestState(agg: Int32Array): number {
    const colony = agg[Agg.WAR_PLAYER_COLONY] as number;
    if ((agg[Agg.WAR_STATE] as number) === WarState.NONE || colony >= 8) return 0;
    return agg[
      Agg.COLONY_TABLE_FIRST + Agg.COLONY_ROW_WORDS * colony + WarCol.NEST_STATE
    ] as number;
  }

  check(agg: Int32Array, tick: number): SkipEvent {
    const flags = agg[Agg.COLONY_FLAGS] as number;
    const living = (flags & ColonyFlag.LIVING_MODEL) !== 0;
    let found: SkipEvent = SkipEvent.NONE;
    let detail = 0;
    const hit = (event: SkipEvent, d = 0): void => {
      if (found === SkipEvent.NONE) {
        found = event;
        detail = d;
      }
    };

    // every baseline moves on in each check, so an event is reported once
    const founding = agg[Agg.FOUNDING_STATE] as number;
    const foundingMoved = living && founding !== this.founding;
    const queenAlive = (flags & ColonyFlag.QUEEN_ALIVE) !== 0;
    const queenDied = living && this.queenAlive && !queenAlive;
    const warState = agg[Agg.WAR_STATE] as number;
    const nestWar = this.playerNestState(agg);
    const season = Math.floor(tick / SEASON_TICKS);
    const rain = agg[Agg.RAIN_ACTIVE] as number;
    const workers = agg[Agg.WORKERS] as number;
    const milestone = milestoneIndex(workers);

    if (foundingMoved && founding === FoundingState.ENDED) hit(SkipEvent.COLONY_ENDED);
    if (queenDied) hit(SkipEvent.QUEEN_DIED);
    if (foundingMoved) {
      if (founding === FoundingState.DIGGING) hit(SkipEvent.DUG_IN);
      else if (founding === FoundingState.SEALED) hit(SkipEvent.SEALED);
      else if (founding === FoundingState.NANITICS) hit(SkipEvent.FIRST_WORKERS);
      else if (founding === FoundingState.OPEN) hit(SkipEvent.NEST_OPEN);
    }
    if (warState === WarState.ENDED && this.warState === WarState.RUNNING) hit(SkipEvent.WAR_ENDED);
    if (nestWar > this.nestWar && nestWar !== NestWarState.OK)
      hit(SkipEvent.NEST_ATTACKED, nestWar);
    if (rain !== 0 && this.rain === 0) hit(SkipEvent.RAIN);
    if (season > this.season) hit(SkipEvent.SEASON, season % SEASONS_PER_YEAR);
    if (living) {
      const egg = (agg[Agg.EGGS] as number) > 0 || (agg[Agg.EGGS_LAID_CUM] as number) > 0;
      if (egg && !this.eggSeen) hit(SkipEvent.FIRST_EGG);
      if ((agg[Agg.LARVAE] as number) > 0 && !this.larvaSeen) hit(SkipEvent.FIRST_LARVA);
      const pupa = (agg[Agg.PUPAE] as number) > 0 || (agg[Agg.ECLOSED_CUM] as number) > 0;
      if (pupa && !this.pupaSeen) hit(SkipEvent.FIRST_PUPA);
      if (milestone > this.milestoneReached)
        hit(
          milestone === 1 ? SkipEvent.FIRST_WORKER : SkipEvent.WORKER_MILESTONE,
          SKIP_WORKER_MILESTONES[milestone - 1] as number,
        );
    }
    const bird = agg[Agg.BIRD_STATE] as number;
    if (bird === BirdState.CIRCLING && this.birdState === BirdState.NONE) hit(SkipEvent.BIRD);
    const killSeen = predatorKills(agg) > 0;
    if (killSeen && !this.predatorKillSeen) hit(SkipEvent.FIRST_PREDATOR_KILL);
    if (tick - this.startTick >= this.capTicks) hit(SkipEvent.CAP);

    this.founding = founding;
    this.queenAlive = queenAlive;
    this.warState = warState;
    this.nestWar = nestWar;
    this.season = Math.max(this.season, season);
    this.rain = rain;
    this.birdState = bird;
    this.predatorKillSeen ||= killSeen;
    if (living) {
      this.eggSeen ||= (agg[Agg.EGGS] as number) > 0 || (agg[Agg.EGGS_LAID_CUM] as number) > 0;
      this.larvaSeen ||= (agg[Agg.LARVAE] as number) > 0;
      this.pupaSeen ||= (agg[Agg.PUPAE] as number) > 0 || (agg[Agg.ECLOSED_CUM] as number) > 0;
      this.milestoneReached = Math.max(this.milestoneReached, milestone);
    }
    this.detail = detail;
    return found;
  }
}
