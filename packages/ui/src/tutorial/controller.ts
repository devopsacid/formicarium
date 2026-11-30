import { WarState } from '@formicarium/protocol';
import { en } from '../i18n/en.ts';
import type { MessageKey } from '../i18n/index.ts';
import type { KeyValueStore } from '../hud-store.ts';
import { emptyRecord, readRecord, writeRecord, type TutorialRecord } from './record.ts';
import {
  CHAPTERS,
  STEP_IDS,
  TOTAL_STEPS,
  chapterOf,
  runSeconds,
  stepDef,
  berryLoads,
} from './steps.ts';
import type {
  Anchor,
  ChapterId,
  GhostId,
  Outcome,
  StepId,
  StepRuntime,
  StepStatus,
  TutorialFacts,
  TutorialStatus,
} from './types.ts';

/** How long a step's "done" text shows before the next step starts. */
export const DONE_MS = 2500;
/**
 * The stale-meadow offer needs fewer than this many berry loads after 150 sim s. The doc says 3, but
 * the unaided colony takes 3 loads by about 60 s on seed 1 (measured), so 3 would never fire; 10
 * is the M6 target and separates "trail missing or late" (about 9 at 160 s) from a good trail (150+).
 */
export const STALE_LOADS = 10;
const WAR_WINNER_A = 0;
const WAR_WINNER_B = 1;

export interface TutorialEffects {
  /** Send the pause intent (the start of a chapter, a skipped M4). */
  pause(paused: boolean): void;
  speed(level: 1): void;
  /** Reload into a chapter (the page navigates). */
  goTutorial(chapter: ChapterId, step: StepId, seed: number): void;
  /** Reload into an ordinary world (the end screen's buttons). */
  goWorld(scenario: string, seed: number): void;
  ghost(id: GhostId): void;
}

export interface TutorialView {
  active: boolean;
  chapter: ChapterId | null;
  step: StepId | null;
  /** 1-based over both chapters. */
  index: number;
  total: number;
  steps: Partial<Record<StepId, StepStatus>>;
  /** `active`: the goal; `done`: the done text for a moment; `review`: shown again after Back. */
  phase: 'active' | 'done' | 'review';
  title: MessageKey | null;
  goal: MessageKey | null;
  progress: { key: MessageKey; n: number } | null;
  /** The stuck hint now showing (a tutorial hint bubble), if any. */
  hint: { key: MessageKey; anchor: Anchor | null; showMe: boolean; id: string } | null;
  /** Where the coach mark sits. */
  coach: Anchor | null;
  canBack: boolean;
  canSkip: boolean;
  /** The step has its own Next button (M1, D1, and every done or review card). */
  canNext: boolean;
  atFinal: boolean;
  showMe: GhostId | null;
  stale: boolean;
  leaving: boolean;
  collapsed: boolean;
  /** The war ended during D3: the war banner offers Continue. */
  warOver: boolean;
  end: { outcome: Outcome; learnedDuel: boolean } | null;
}

const OFF: TutorialView = {
  active: false,
  chapter: null,
  step: null,
  index: 0,
  total: TOTAL_STEPS,
  steps: {},
  phase: 'active',
  title: null,
  goal: null,
  progress: null,
  hint: null,
  coach: null,
  canBack: false,
  canSkip: false,
  canNext: false,
  atFinal: false,
  showMe: null,
  stale: false,
  leaving: false,
  collapsed: false,
  warOver: false,
  end: null,
};

export interface TutorialController {
  get(): TutorialView;
  subscribe(listener: (v: TutorialView) => void): () => void;
  /** The stored record (status for the menu and the hints). */
  record(): TutorialRecord;
  /** Start (or resume) a chapter; the world must already be loading with the matching scenario. */
  begin(chapter: ChapterId, step: StepId, seed: number): void;
  update(f: TutorialFacts): void;
  next(): void;
  back(): void;
  skip(): void;
  showMe(): void;
  dismissHint(): void;
  toggleCollapsed(): void;
  askLeave(): void;
  confirmLeave(): void;
  cancelLeave(): void;
  toDuel(): void;
  finishMeadow(): void;
  /** The war banner's Continue (D3 ended). */
  continueAfterWar(): void;
  closeEnd(keepWatching?: boolean): void;
  retryDuel(): void;
  goWorld(scenario: string): void;
  staleRestart(): void;
  staleCarryOn(): void;
  /** A save was loaded or the app hit a problem: leave tutorial mode, remember it. */
  suspend(): void;
  /** Clear the stored progress (menu "start again"). */
  reset(): void;
  isActive(): boolean;
}

export interface ControllerOptions {
  storage: () => KeyValueStore | null;
  now: () => number;
  effects: TutorialEffects;
}

const firstUnfinished = (r: TutorialRecord, chapter: ChapterId): StepId => {
  const def = CHAPTERS.find((c) => c.id === chapter);
  for (const s of def?.steps ?? []) {
    const st = r.steps[s.id];
    if (st !== 'done' && st !== 'skipped' && st !== 'missed') return s.id;
  }
  return (def?.steps[0]?.id ?? 'm1') as StepId;
};

/** The chapter and step the menu's "Continue the tutorial" starts, from the stored record. */
export function continueTarget(r: TutorialRecord): { chapter: ChapterId; step: StepId } {
  if (r.status === 'done-meadow') return { chapter: 'duel', step: 'd1' };
  if (r.status === 'done' || r.status === 'never') return { chapter: 'meadow', step: 'm1' };
  return { chapter: r.chapter, step: firstUnfinished(r, r.chapter) };
}

/** True if `key` has a `.touch` variant in the English catalog. */
const hasTouch = (key: string): boolean => `${key}.touch` in en;
export function textKey(key: MessageKey, touch: boolean): MessageKey {
  return touch && hasTouch(key) ? (`${key}.touch` as MessageKey) : key;
}

export function createTutorialController(opts: ControllerOptions): TutorialController {
  const { effects } = opts;
  let rec: TutorialRecord = readRecord(opts.storage, opts.now());
  let view: TutorialView = OFF;
  const listeners = new Set<(v: TutorialView) => void>();

  // run state, valid while `view.active`
  let stepId: StepId | null = null;
  let rt: StepRuntime | null = null;
  let phase: 'active' | 'done' | 'review' = 'active';
  let doneUntil = 0;
  let doneText: MessageKey | null = null;
  const chapterMemo: Record<string, number> = {};
  let statuses: Partial<Record<StepId, StepStatus>> = {};
  let hint: TutorialView['hint'] = null;
  let hintShown = new Set<string>();
  let ghostCoach: Anchor | null = null;
  let staleOpen = false;
  let staleDismissed = false;
  let leaving = false;
  let collapsed = false;
  let warOver = false;
  let ending: { outcome: Outcome; open: boolean } | null = null;
  let lastFacts: TutorialFacts | null = null;
  let pendingNext = false;
  let duelSeed = rec.duelSeed;
  let chapterId: ChapterId | null = null;

  const emit = (): void => {
    for (const l of [...listeners]) l(view);
  };
  const persist = (status: TutorialStatus, outcome?: Outcome): void => {
    rec = {
      status,
      chapter: chapterId ?? rec.chapter,
      step: stepId ?? rec.step,
      steps: { ...statuses },
      duelSeed,
      ...(outcome === undefined ? {} : { outcome }),
      updatedAt: opts.now(),
    };
    writeRecord(opts.storage, rec);
  };

  const touch = (): boolean => lastFacts?.touch ?? false;

  const rebuild = (): void => {
    if (chapterId === null || (stepId === null && ending === null)) {
      view = OFF;
      emit();
      return;
    }
    const def = stepId === null ? null : stepDef(stepId);
    const f = lastFacts;
    const idx = stepId === null ? TOTAL_STEPS : STEP_IDS.indexOf(stepId) + 1;
    const override = def !== null && f !== null && rt !== null ? (def.text?.(f, rt) ?? null) : null;
    const goalKey: MessageKey | null =
      def === null
        ? null
        : phase === 'done' && doneText !== null
          ? doneText
          : textKey(override ?? def.goal, touch());
    const coach: Anchor | null =
      hint?.anchor ??
      ghostCoach ??
      (hint !== null && def?.anchor !== undefined ? def.anchor : null);
    const isFinal = stepId === 'm10';
    view = {
      active: true,
      chapter: chapterId,
      step: stepId,
      index: idx,
      total: TOTAL_STEPS,
      steps: { ...statuses },
      phase,
      title: def?.title ?? null,
      goal: goalKey,
      progress:
        def !== null && f !== null && rt !== null && phase === 'active'
          ? (def.progress?.(f, rt) ?? null)
          : null,
      hint: phase === 'active' ? hint : null,
      coach: phase === 'active' ? coach : null,
      canBack:
        def !== null &&
        def.back &&
        stepIndexInChapter(stepId as StepId) > 0 &&
        phase !== 'done' &&
        !(f !== null && rt !== null && def.blockBack?.(f, rt) === true),
      canSkip: def !== null && stepId !== 'm10' && phase === 'active' && ending === null,
      canNext:
        def !== null && !isFinal && (phase !== 'active' || def.manual === true) && ending === null,
      atFinal: isFinal,
      showMe: def?.showMe !== undefined && phase === 'active' ? def.showMe : null,
      stale: staleOpen,
      leaving,
      collapsed,
      warOver,
      end:
        ending !== null && ending.open
          ? { outcome: ending.outcome, learnedDuel: learnedDuel() }
          : null,
    };
    emit();
  };

  const learnedDuel = (): boolean => chapterId === 'duel';

  function stepIndexInChapter(id: StepId): number {
    return chapterOf(id).steps.findIndex((s) => s.id === id);
  }

  const enter = (id: StepId, mode: 'active' | 'review'): void => {
    stepId = id;
    chapterId = chapterOf(id).id;
    phase = mode;
    hint = null;
    ghostCoach = null;
    doneText = null;
    // the step's clock starts now, from the newest facts: what the player does before the next
    // update (up to a quarter second) already counts
    pendingNext = false;
    rt = mode === 'active' && lastFacts !== null ? makeRuntime(lastFacts) : null;
    if (mode === 'active') statuses[id] = 'active';
    persist('running');
  };

  const makeRuntime = (f: TutorialFacts): StepRuntime => {
    const r: StepRuntime = {
      startedTick: f.tick,
      startedSeq: f.seq,
      startedVisibleMs: f.visibleMs,
      startedPlayMs: f.playMs,
      memo: {},
      chapter: chapterMemo,
      shownStuck: [],
    };
    stepDef(stepId as StepId).onStart?.(f, r);
    return r;
  };

  const finishRun = (outcome: Outcome, open: boolean): void => {
    const status: TutorialStatus = outcome === 'meadow' ? 'done-meadow' : 'done';
    ending = { outcome, open };
    stepId = outcome === 'meadow' ? null : stepId;
    persist(status, outcome);
    rebuild();
  };

  const advance = (): void => {
    if (stepId === null) return;
    const chapter = chapterOf(stepId);
    const i = stepIndexInChapter(stepId);
    const nextDef = chapter.steps[i + 1];
    if (nextDef === undefined) return;
    enter(nextDef.id, 'active');
    rebuild();
  };

  const complete = (f: TutorialFacts): void => {
    const id = stepId as StepId;
    const def = stepDef(id);
    statuses[id] = 'done';
    if (id === 'm3' && chapterMemo.berry0 === undefined && f.pileStock[1] !== undefined)
      chapterMemo.berry0 = f.pileStock[1];
    if (id === 'd3') {
      const war = f.war;
      let outcome: Outcome = 'timeout';
      if (war !== null && war.state === WarState.ENDED) {
        outcome =
          war.winner === WAR_WINNER_A ? 'win' : war.winner === WAR_WINNER_B ? 'loss' : 'draw';
        warOver = true;
        ending = { outcome, open: false };
        persist('done', outcome);
        rebuild();
        return;
      }
      finishRun(outcome, true);
      return;
    }
    const text = (rt !== null ? def.doneText?.(f, rt) : null) ?? def.done ?? null;
    if (text === null) {
      advance();
      return;
    }
    phase = 'done';
    doneText = textKey(text, f.touch);
    doneUntil = opts.now() + DONE_MS;
    hint = null;
    persist('running');
    rebuild();
  };

  const api: TutorialController = {
    get: () => view,
    subscribe(l) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    record: () => rec,
    isActive: () => view.active && (ending === null || !ending.open) && stepId !== null,

    begin(chapter, step, seed) {
      chapterId = chapter;
      duelSeed = chapter === 'duel' ? seed : rec.duelSeed;
      statuses = {};
      const def = CHAPTERS.find((c) => c.id === chapter);
      const at = def?.steps.findIndex((s) => s.id === step) ?? -1;
      def?.steps.forEach((s, i) => {
        if (at >= 0 && i < at)
          statuses[s.id] = rec.chapter === chapter ? (rec.steps[s.id] ?? 'done') : 'done';
      });
      ending = null;
      warOver = false;
      staleOpen = false;
      leaving = false;
      for (const k of Object.keys(chapterMemo)) delete chapterMemo[k];
      hintShown = new Set();
      effects.pause(true);
      enter(def?.steps[at >= 0 ? at : 0]?.id ?? 'm1', 'active');
      rebuild();
    },

    update(f) {
      lastFacts = f;
      if (stepId === null || chapterId === null || ending !== null) {
        if (ending?.open === false && warOver) rebuild();
        return;
      }
      if (!f.paused && chapterMemo.run === undefined) chapterMemo.run = f.tick;
      if (rt === null) {
        rt = makeRuntime(f);
        if (pendingNext) rt.memo.next = 1;
        pendingNext = false;
      }
      const def = stepDef(stepId);
      if (phase === 'done') {
        if (opts.now() >= doneUntil) advance();
        return;
      }
      if (phase === 'review') {
        rebuild();
        return;
      }
      // the war ended before the alarm stroke: nothing left to teach in D2
      if (stepId === 'd2' && f.war?.state === WarState.ENDED && !def.success(f, rt)) {
        statuses.d2 = 'missed';
        statuses.d3 = 'skipped';
        stepId = 'd3';
        finishRun('skipped', false);
        warOver = true;
        rebuild();
        return;
      }
      if (def.success(f, rt)) {
        complete(f);
        return;
      }
      const stuck = def.stuck(f, rt);
      if (stuck !== null) {
        const id = `${stuck.key}${stuck.id ?? ''}`;
        if (!hintShown.has(id)) {
          hintShown.add(id);
          hint = {
            key: textKey(stuck.key, f.touch),
            anchor: stuck.anchor ?? def.anchor ?? null,
            showMe: stuck.showMe === true && def.showMe !== undefined,
            id,
          };
        }
      }
      // the stale-meadow offer: M4 to M6, the trail was missing or late and nothing arrives
      if (
        !staleOpen &&
        !staleDismissed &&
        chapterId === 'meadow' &&
        (stepId === 'm4' || stepId === 'm5' || stepId === 'm6') &&
        (chapterMemo.skipped_m3 === 1 || (chapterMemo.trailTick ?? 0) > 300) &&
        runSeconds(f, rt) >= 150 &&
        berryLoads(f, rt) < STALE_LOADS
      )
        staleOpen = true;
      rebuild();
    },

    next() {
      if (stepId === null || ending !== null) return;
      if (phase === 'done' || phase === 'review') {
        if (phase === 'review') statuses[stepId] = statuses[stepId] ?? 'done';
        advance();
        return;
      }
      const def = stepDef(stepId);
      if (def.manual === true) {
        // a click before the first update has no facts to judge yet: the update applies it
        if (rt === null) pendingNext = true;
        else {
          rt.memo.next = 1;
          if (lastFacts !== null && def.success(lastFacts, rt)) complete(lastFacts);
        }
      }
    },

    back() {
      if (stepId === null || !view.canBack) return;
      const chapter = chapterOf(stepId);
      const prev = chapter.steps[stepIndexInChapter(stepId) - 1];
      if (prev === undefined) return;
      statuses[stepId] = 'pending';
      enter(prev.id, 'review');
      rebuild();
    },

    skip() {
      if (stepId === null || !view.canSkip) return;
      const id = stepId;
      statuses[id] = 'skipped';
      chapterMemo[`skipped_${id}`] = 1;
      const stock = lastFacts?.pileStock[1];
      if (id === 'm3' && chapterMemo.berry0 === undefined && stock !== undefined)
        chapterMemo.berry0 = stock;
      if (id === 'm4') {
        effects.speed(1);
        effects.pause(false);
      }
      if (id === 'd3') {
        finishRun('skipped', true);
        return;
      }
      advance();
    },

    showMe() {
      const def = stepId === null ? null : stepDef(stepId);
      if (def?.showMe === undefined) return;
      ghostCoach = def.anchor ?? null;
      effects.ghost(def.showMe);
      rebuild();
      setTimeout(() => {
        ghostCoach = null;
        if (view.active) rebuild();
      }, 4000);
    },

    dismissHint() {
      hint = null;
      rebuild();
    },
    toggleCollapsed() {
      collapsed = !collapsed;
      rebuild();
    },
    askLeave() {
      leaving = true;
      rebuild();
    },
    cancelLeave() {
      leaving = false;
      rebuild();
    },
    confirmLeave() {
      leaving = false;
      persist('left');
      stepId = null;
      chapterId = null;
      ending = null;
      view = OFF;
      emit();
    },
    toDuel() {
      if (stepId !== 'm10') return;
      statuses.m10 = 'done';
      rec = {
        ...rec,
        status: 'running',
        chapter: 'duel',
        step: 'd1',
        steps: {},
        updatedAt: opts.now(),
      };
      writeRecord(opts.storage, rec);
      effects.goTutorial('duel', 'd1', rec.duelSeed);
    },
    finishMeadow() {
      if (stepId !== 'm10') return;
      statuses.m10 = 'done';
      finishRun('meadow', true);
    },
    continueAfterWar() {
      if (ending === null) return;
      ending = { ...ending, open: true };
      warOver = false;
      rebuild();
    },
    closeEnd() {
      ending = null;
      stepId = null;
      chapterId = null;
      view = OFF;
      emit();
    },
    retryDuel() {
      duelSeed += 1;
      rec = {
        ...rec,
        status: 'running',
        chapter: 'duel',
        step: 'd1',
        steps: {},
        duelSeed,
        updatedAt: opts.now(),
      };
      writeRecord(opts.storage, rec);
      effects.goTutorial('duel', 'd1', duelSeed);
    },
    goWorld(scenario) {
      effects.goWorld(scenario, 1);
    },
    staleRestart() {
      staleOpen = false;
      effects.goTutorial('meadow', 'm3', 1);
    },
    staleCarryOn() {
      staleOpen = false;
      staleDismissed = true;
      chapterMemo.carryOn = 1;
      rebuild();
    },
    suspend() {
      if (stepId === null && ending === null) return;
      persist('suspended');
      stepId = null;
      chapterId = null;
      ending = null;
      view = OFF;
      emit();
    },
    reset() {
      rec = emptyRecord(opts.now());
      writeRecord(opts.storage, rec);
    },
  };
  return api;
}
