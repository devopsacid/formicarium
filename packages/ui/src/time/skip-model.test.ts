import { FoundingState, NestWarState, SkipEvent, type NestBuildPanel } from '@formicarium/protocol';
import { describe, expect, it } from 'vitest';
import { initialFounding, type FoundingInput } from '../founding/founding-state.ts';
import { setLocale } from '../i18n/index.ts';
import {
  SKIP_NOTICE_NO_COLONY,
  skipBlock,
  skipBlockNotice,
  skipElapsed,
  skipStopText,
} from './skip-model.ts';

const input = (state: number, over: Partial<FoundingInput> = {}): FoundingInput => ({
  panel: { foundingState: state } as NestBuildPanel,
  living: true,
  nestAvailable: false,
  ...over,
});

describe('skipBlock', () => {
  it('blocks without a living colony', () => {
    expect(
      skipBlock({ foundingInput: input(0, { living: false }), founding: initialFounding }),
    ).toBe('noColony');
    expect(
      skipBlock({
        foundingInput: { panel: null, living: false, nestAvailable: false },
        founding: initialFounding,
      }),
    ).toBe('noColony');
  });
  it('blocks while the queen waits for a site, until the player has clicked', () => {
    const landed = input(FoundingState.LANDED);
    expect(skipBlock({ foundingInput: landed, founding: initialFounding })).toBe('needsSite');
    expect(
      skipBlock({ foundingInput: landed, founding: { ...initialFounding, siteChosen: true } }),
    ).toBeNull();
  });
  it('does not block a colony that starts with a nest, nor the walk, the dig or an open nest', () => {
    expect(
      skipBlock({
        foundingInput: input(FoundingState.LANDED, { nestAvailable: true }),
        founding: initialFounding,
      }),
    ).toBeNull();
    for (const s of [FoundingState.WALKING, FoundingState.DIGGING, FoundingState.SEALED])
      expect(skipBlock({ foundingInput: input(s), founding: initialFounding })).toBeNull();
  });
  it('blocks when the colony has ended', () => {
    expect(
      skipBlock({ foundingInput: input(FoundingState.ENDED), founding: initialFounding }),
    ).toBe('ended');
  });
});

describe('skip texts', () => {
  it('has a note for each stop event, none for a cancel', () => {
    setLocale('en');
    const events = Object.values(SkipEvent).filter(
      (e) => e !== SkipEvent.NONE && e !== SkipEvent.CANCELLED,
    );
    for (const e of events) expect(skipStopText(e, 5), `event ${e}`).toEqual(expect.any(String));
    expect(skipStopText(SkipEvent.CANCELLED, 0)).toBeNull();
    expect(skipStopText(SkipEvent.SEALED, 0)).toBe('The queen has sealed herself in.');
    expect(skipStopText(SkipEvent.BIRD, 0)).toBe('A bird has appeared over the colony.');
    expect(skipStopText(SkipEvent.FIRST_PREDATOR_KILL, 0)).toBe(
      'A predator has caught its first forager.',
    );
    expect(skipStopText(SkipEvent.WORKER_MILESTONE, 25)).toBe('The colony has reached 25 workers.');
    expect(skipStopText(SkipEvent.SEASON, 2)).toBe('A new season begins: Autumn.');
    expect(skipStopText(SkipEvent.NEST_ATTACKED, NestWarState.BREACHED)).toBe(
      'The nest has been breached.',
    );
  });
  it('notes a refused press', () => {
    setLocale('en');
    expect(skipBlockNotice('noColony').event).toBe(SKIP_NOTICE_NO_COLONY);
    expect(skipStopText(skipBlockNotice('needsSite').event, 0)).toContain('nest site');
  });
  it('formats the elapsed game time', () => {
    setLocale('en');
    expect(skipElapsed(0)).toBe('0 d 00:00');
    expect(skipElapsed(7200 + 1800)).toBe('1 d 06:00');
  });
});
