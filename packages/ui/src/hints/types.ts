import type { MessageKey } from '../i18n/index.ts';
import type { Anchor, ChapterId, TutorialFacts, TutorialStatus } from '../tutorial/types.ts';

export type HintId =
  | 'tutorialOffer'
  | 'zoomIn'
  | 'brushFirst'
  | 'trailFromNest'
  | 'paintEarly'
  | 'speedUp'
  | 'overlays'
  | 'inspect'
  | 'noEntryNest'
  | 'pileEmpty'
  | 'saveFirst'
  | 'quickload'
  | 'lang'
  | 'warFirst'
  | 'warAlarm'
  | 'warLosing'
  | 'warRaid'
  | 'warBreached'
  | 'warObserver';

export type HintScope = 'toy' | 'playedWar' | 'watchedWar' | 'any' | 'nonTutorial';

/** TutorialFacts plus the cross-run bits the hints read. */
export interface HintFacts extends TutorialFacts {
  scenario: string;
  warMode: 'none' | 'played' | 'watched';
  tutorialStatus: TutorialStatus;
  /** The tutorial tracker is open (tutorial mode owns all guidance). */
  tutorialActive: boolean;
  introDismissed: boolean;
  locale: 'en' | 'sk';
  localeChosen: boolean;
  browserLanguages: readonly string[];
  everSavedByHand: boolean;
  everQuickloaded: boolean;
  /** Quicksaves made in this page load (F5 toasts). */
  quicksaves: number;
  /** F9 loads... never counted in a load that was loaded; a quickload suspends nothing here. */
  quickloads: number;
  /** The A/B overlay switch was used in this load. */
  abSwitched: boolean;
  /** Ant length on screen at the current zoom, px. */
  antPx: number;
  /** Wall clock (ms) for how long a bubble stays: never scaled by the test-only time multiplier. */
  nowMs: number;
  /** Any quiet-moment surface is open (intro, confirm, saves, banners, problem, young toast). */
  modalOpen: boolean;
}

export type HintMemo = Record<string, number>;

export interface HintDef {
  id: HintId;
  /** 0 = most urgent; 0 and 1 are warnings. */
  priority: 0 | 1 | 2 | 3 | 4;
  scope: readonly HintScope[];
  key: MessageKey;
  keyTouch?: MessageKey;
  count?(f: HintFacts): number;
  vars?(f: HintFacts): Record<string, string | number>;
  /** True when the trigger holds now. May update the hint's memo (edge detectors, timers). */
  trigger(f: HintFacts, m: HintMemo): boolean;
  /** The player already knows this: retire it for good. */
  learned?(f: HintFacts, m: HintMemo): boolean;
  oncePer?: 'run' | 'war';
  anchor(f: HintFacts, m: HintMemo): Anchor;
  /** Completing this chapter retires the hint. */
  retiredByChapter?: ChapterId;
  autoHideMs?: number;
}

/** What the bubble shows. */
export interface ShownHint {
  id: HintId;
  priority: number;
  key: MessageKey;
  anchor: Anchor;
  vars: Record<string, string | number>;
  count: number | null;
  /** Wall-clock ms when it was shown (for the auto-hide). */
  shownAtMs: number;
  autoHideMs: number;
}

export interface HintStored {
  enabled: boolean;
  dismissed: HintId[];
  shown: Partial<Record<HintId, { count: number; lastPlayMs: number }>>;
  retired: HintId[];
  everSavedByHand: boolean;
  everQuickloaded: boolean;
  /** Total play time over all visits at the last write. */
  playMsTotal: number;
}
