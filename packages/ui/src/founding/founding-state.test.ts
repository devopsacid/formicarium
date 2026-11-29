import { describe, expect, it } from 'vitest';
import { DeathCause, FoundingState, type NestBuildPanel } from '@formicarium/protocol';
import {
  bannerOf,
  canPickSite,
  chooseSite,
  foundingPhase,
  guideFor,
  initialFounding,
  nextFounding,
  runEndOf,
  type FoundingInput,
  type FoundingModel,
} from './founding-state.ts';

const panel = (state: number, extra: Partial<NestBuildPanel> = {}): NestBuildPanel =>
  ({ foundingState: state, runEndCause: 0, naniticsEclosed: 0, ...extra }) as NestBuildPanel;
const input = (
  state: number,
  over: Partial<FoundingInput> = {},
  extra: Partial<NestBuildPanel> = {},
): FoundingInput => ({
  panel: panel(state, extra),
  living: true,
  nestAvailable: true,
  ...over,
});

describe('founding phase', () => {
  it('shows LANDED only for a living colony without a nest (zeros of an older layout are not LANDED)', () => {
    expect(foundingPhase(input(0, { nestAvailable: false }), initialFounding)).toBe(
      FoundingState.LANDED,
    );
    expect(foundingPhase(input(0, { nestAvailable: true }), initialFounding)).toBeNull();
    expect(
      foundingPhase(input(0, { living: false, nestAvailable: false }), initialFounding),
    ).toBeNull();
    expect(
      foundingPhase({ panel: null, living: true, nestAvailable: false }, initialFounding),
    ).toBeNull();
  });

  it('shows WALKING to NANITICS as they are', () => {
    for (const s of [1, 2, 3, 4]) expect(foundingPhase(input(s), initialFounding)).toBe(s);
  });

  it('shows OPEN only after the founding states were seen', () => {
    expect(foundingPhase(input(5), initialFounding)).toBeNull();
    const seen = nextFounding(initialFounding, input(4));
    expect(seen.seenFounding).toBe(true);
    expect(foundingPhase(input(5), seen)).toBe(FoundingState.OPEN);
  });

  it('ignores a state beyond the table', () => {
    expect(foundingPhase(input(9), initialFounding)).toBeNull();
  });
});

describe('banner', () => {
  it('lets the player pick a site while LANDED or WALKING only', () => {
    const landed = input(0, { nestAvailable: false });
    expect(canPickSite(landed, initialFounding)).toBe(true);
    expect(canPickSite(input(1), initialFounding)).toBe(true);
    expect(canPickSite(input(2), initialFounding)).toBe(false);
    expect(bannerOf(initialFounding, landed)).toMatchObject({
      phase: 0,
      canPick: true,
      guide: 'foundingQueen',
    });
    expect(bannerOf(initialFounding, input(3))).toMatchObject({
      phase: 3,
      canPick: false,
      guide: 'claustralReserves',
    });
  });

  it('follows the stub through every phase with its field-guide entry', () => {
    let m: FoundingModel = initialFounding;
    const seen: [number, string | null][] = [];
    for (const s of [0, 1, 2, 3, 4, 5]) {
      const i = input(s, { nestAvailable: s >= 2 });
      m = nextFounding(m, i);
      const b = bannerOf(m, i);
      seen.push([b?.phase ?? -1, b?.guide ?? null]);
    }
    expect(seen).toEqual([
      [0, 'foundingQueen'],
      [1, 'foundingQueen'],
      [2, null],
      [3, 'claustralReserves'],
      [4, 'nanitics'],
      [5, null],
    ]);
  });

  it('counts the nanitics in the NANITICS banner and remembers a chosen site until digging starts', () => {
    expect(bannerOf(initialFounding, input(4, {}, { naniticsEclosed: 2 }))?.nanitics).toBe(2);
    let m = chooseSite(initialFounding);
    expect(bannerOf(m, input(1))?.siteChosen).toBe(true);
    m = nextFounding(m, input(2));
    expect(m.siteChosen).toBe(false);
  });

  it('hides the OPEN banner once dismissed and has none for ENDED', () => {
    const seen = nextFounding(initialFounding, input(3));
    expect(bannerOf(seen, input(5))).not.toBeNull();
    expect(bannerOf({ ...seen, openDismissed: true }, input(5))).toBeNull();
    expect(bannerOf(seen, input(6))).toBeNull();
  });

  it('maps phases to guide entries', () => {
    expect(guideFor(2)).toBeNull();
    expect(guideFor(5)).toBeNull();
  });
});

describe('run end', () => {
  it('shows the cause of the last death when the colony ended', () => {
    const e = runEndOf(initialFounding, input(6, {}, { runEndCause: DeathCause.PREDATION }));
    expect(e).toEqual({ cause: DeathCause.PREDATION, founding: false });
  });

  it('says it was a founding failure when the founding states were seen', () => {
    const seen = nextFounding(initialFounding, input(1));
    expect(runEndOf(seen, input(6))?.founding).toBe(true);
  });

  it('is null while the colony lives, for a toy scenario, and after "keep watching"', () => {
    expect(runEndOf(initialFounding, input(5))).toBeNull();
    expect(runEndOf(initialFounding, input(6, { living: false }))).toBeNull();
    expect(runEndOf({ ...initialFounding, endedDismissed: true }, input(6))).toBeNull();
  });
});
