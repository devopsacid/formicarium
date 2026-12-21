/**
 * "Skip to next event" in the time bar (protocol 8): when the button works, what it says while a
 * skip runs, and the text for the reason a skip stopped. No DOM.
 */
import { FoundingState, NestWarState, SkipEvent } from '@formicarium/protocol';
import { foundingPhase } from '../founding/founding-state.ts';
import type { HudState } from '../hud-store.ts';
import { formatNumber, t, type MessageKey } from '../i18n/index.ts';
import { formatClock, worldClock } from '../clock.ts';

/** Why the button cannot start a skip: no living colony, the queen waits for a site, the colony ended. */
export type SkipBlock = 'noColony' | 'needsSite' | 'ended';

/** Why a skip ended, as the page keeps it for the note. */
export interface SkipNotice {
  event: number;
  detail: number;
}

/** The `SkipNotice.event` of a blocked press (not a worker event: the worker never sees it). */
export const SKIP_NOTICE_NO_COLONY = 100;

/** The key that starts or stops a skip. */
export const SKIP_KEY = 'K';

export function skipBlock(state: Pick<HudState, 'foundingInput' | 'founding'>): SkipBlock | null {
  const { foundingInput: input, founding: model } = state;
  if (!input.living || input.panel === null) return 'noColony';
  const phase = foundingPhase(input, model);
  if (phase === FoundingState.ENDED) return 'ended';
  // the queen takes a site pick on the next tick: after the click the skip may start
  if (phase === FoundingState.LANDED && !model.siteChosen) return 'needsSite';
  return null;
}

/** The note for a press the button refused. */
export function skipBlockNotice(block: SkipBlock): SkipNotice {
  const event =
    block === 'needsSite'
      ? SkipEvent.NEEDS_SITE
      : block === 'ended'
        ? SkipEvent.COLONY_ENDED
        : SKIP_NOTICE_NO_COLONY;
  return { event, detail: 0 };
}

export function skipBlockText(block: SkipBlock): string {
  return t(`skip.block.${block}` as MessageKey);
}

/** The note for the event a skip ended on; null for a cancel (nothing to say) and for no event. */
export function skipStopText(event: number, detail: number): string | null {
  switch (event) {
    case SKIP_NOTICE_NO_COLONY:
      return t('skip.block.noColony');
    case SkipEvent.CAP:
      return t('skip.stop.cap');
    case SkipEvent.UNAVAILABLE:
      return t('skip.stop.unavailable');
    case SkipEvent.NEEDS_SITE:
      return t('skip.block.needsSite');
    case SkipEvent.COLONY_ENDED:
      return t('skip.block.ended');
    case SkipEvent.DUG_IN:
      return t('skip.stop.dugIn');
    case SkipEvent.SEALED:
      return t('skip.stop.sealed');
    case SkipEvent.FIRST_WORKERS:
      return t('skip.stop.firstWorkers');
    case SkipEvent.NEST_OPEN:
      return t('skip.stop.nestOpen');
    case SkipEvent.FIRST_EGG:
      return t('skip.stop.firstEgg');
    case SkipEvent.FIRST_LARVA:
      return t('skip.stop.firstLarva');
    case SkipEvent.FIRST_PUPA:
      return t('skip.stop.firstPupa');
    case SkipEvent.FIRST_WORKER:
      return t('skip.stop.firstWorker');
    case SkipEvent.WORKER_MILESTONE:
      return t('skip.stop.workers', { n: formatNumber(detail) });
    case SkipEvent.SEASON:
      return t('skip.stop.season', { season: t(`clock.season.${detail & 3}` as MessageKey) });
    case SkipEvent.RAIN:
      return t('skip.stop.rain');
    case SkipEvent.QUEEN_DIED:
      return t('skip.stop.queenDied');
    case SkipEvent.NEST_ATTACKED:
      return t(
        detail === NestWarState.RAIDED_OUT
          ? 'skip.stop.nestRaided'
          : detail === NestWarState.BREACHED
            ? 'skip.stop.nestBreached'
            : 'skip.stop.nestAttacked',
      );
    case SkipEvent.WAR_ENDED:
      return t('skip.stop.warEnded');
    case SkipEvent.BIRD:
      return t('skip.stop.bird');
    case SkipEvent.FIRST_PREDATOR_KILL:
      return t('skip.stop.firstPredatorKill');
    default:
      return null;
  }
}

/** Game time passed since the skip began, "2 d 04:20", from the sim ticks. */
export function skipElapsed(ticks: number): string {
  const n = Math.max(0, ticks);
  const clock = worldClock(n);
  return t('skip.span', { days: clock.day - 1, time: formatClock(clock) });
}
