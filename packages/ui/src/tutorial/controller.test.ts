import { describe, expect, it, vi } from 'vitest';
import type { KeyValueStore } from '../hud-store.ts';
import {
  DONE_MS,
  continueTarget,
  createTutorialController,
  textKey,
  type TutorialEffects,
} from './controller.ts';
import { TUTORIAL_KEY, readRecord } from './record.ts';
import { makeFacts, stroke } from './testing.ts';
import type { TutorialFacts } from './types.ts';

function memoryStorage(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
  };
}

function setup() {
  const storage = memoryStorage();
  let now = 1000;
  const effects = {
    pause: vi.fn(),
    speed: vi.fn(),
    goTutorial: vi.fn(),
    goWorld: vi.fn(),
    ghost: vi.fn(),
  } satisfies TutorialEffects;
  const c = createTutorialController({ storage: () => storage, now: () => now, effects });
  return {
    c,
    storage,
    effects,
    tick(ms: number) {
      now += ms;
    },
  };
}

/** Run `update` and let the "done" text pass so the next step starts. */
function finish(t: ReturnType<typeof setup>, f: TutorialFacts): void {
  t.c.update(f);
  t.tick(DONE_MS + 1);
  t.c.update(f);
}

describe('tutorial controller', () => {
  it('starts paused at M1 and writes the record', () => {
    const t = setup();
    t.c.begin('meadow', 'm1', 1);
    expect(t.effects.pause).toHaveBeenCalledWith(true);
    t.c.update(makeFacts());
    expect(t.c.get()).toMatchObject({
      active: true,
      step: 'm1',
      index: 1,
      total: 13,
      canBack: false,
    });
    expect(readRecord(() => t.storage, 0)).toMatchObject({
      status: 'running',
      chapter: 'meadow',
      step: 'm1',
    });
  });

  it('keeps a Next pressed before the first update', () => {
    const t = setup();
    t.c.begin('meadow', 'm1', 1);
    t.c.next();
    t.c.update(makeFacts());
    expect(t.c.get().step).toBe('m2');
  });

  it('moves on with Next, shows the done text, and advances after 2.5 s', () => {
    const t = setup();
    t.c.begin('meadow', 'm1', 1);
    t.c.update(makeFacts());
    t.c.next();
    expect(t.c.get().step).toBe('m2');
    const f = makeFacts({ camera: { cx: 320, cy: 150, zoom: 4, viewWcm: 200 } });
    t.c.update(makeFacts());
    t.c.update(f);
    expect(t.c.get()).toMatchObject({ step: 'm2', phase: 'done', goal: 'tutorial.m2.done' });
    t.tick(DONE_MS - 100);
    t.c.update(f);
    expect(t.c.get().step).toBe('m2');
    t.tick(200);
    t.c.update(f);
    expect(t.c.get()).toMatchObject({ step: 'm3', phase: 'active' });
    expect(readRecord(() => t.storage, 0).steps).toMatchObject({
      m1: 'done',
      m2: 'done',
      m3: 'active',
    });
  });

  it('Back shows the previous card again without completing it, and Next returns', () => {
    const t = setup();
    t.c.begin('meadow', 'm5', 1);
    const f = makeFacts({ paused: false, tick: 500 });
    t.c.update(f);
    expect(t.c.get().canBack).toBe(true);
    t.c.back();
    t.c.update(f);
    expect(t.c.get()).toMatchObject({ step: 'm4', phase: 'review', canNext: true });
    expect(t.effects.pause).toHaveBeenCalledTimes(1); // the world is not touched
    t.c.next();
    expect(t.c.get()).toMatchObject({ step: 'm5', phase: 'active' });
  });

  it('refuses Back from M4 once time started', () => {
    const t = setup();
    t.c.begin('meadow', 'm4', 1);
    t.c.update(makeFacts());
    expect(t.c.get().canBack).toBe(true);
    t.c.update(makeFacts({ paused: false, tick: 20 }));
    expect(t.c.get().canBack).toBe(false);
  });

  it('skipping M4 starts time at 1x', () => {
    const t = setup();
    t.c.begin('meadow', 'm4', 1);
    t.c.update(makeFacts());
    t.c.skip();
    expect(t.effects.speed).toHaveBeenCalledWith(1);
    expect(t.effects.pause).toHaveBeenLastCalledWith(false);
    expect(t.c.get().step).toBe('m5');
  });

  it('shows the stuck hint once and with the coach mark on its anchor', () => {
    const t = setup();
    t.c.begin('meadow', 'm3', 1);
    t.c.update(makeFacts());
    expect(t.c.get().hint).toBeNull();
    t.c.update(makeFacts({ visibleMs: 16_000 }));
    expect(t.c.get().hint?.key).toBe('tutorial.m3.stuckTool');
    expect(t.c.get().coach).toEqual({ kind: 'control', id: 'tools.brush' });
    t.c.dismissHint();
    t.c.update(makeFacts({ visibleMs: 17_000 }));
    expect(t.c.get().hint).toBeNull();
  });

  it('uses the touch text on a touch device', () => {
    expect(textKey('tutorial.m2.goal', true)).toBe('tutorial.m2.goal.touch');
    expect(textKey('tutorial.m2.done', true)).toBe('tutorial.m2.done');
    const t = setup();
    t.c.begin('meadow', 'm2', 1);
    t.c.update(makeFacts({ touch: true }));
    expect(t.c.get().goal).toBe('tutorial.m2.goal.touch');
  });

  it('leaves with a confirm, remembers it, and the world keeps going', () => {
    const t = setup();
    t.c.begin('meadow', 'm3', 1);
    t.c.update(makeFacts());
    t.c.askLeave();
    expect(t.c.get().leaving).toBe(true);
    t.c.cancelLeave();
    expect(t.c.get().leaving).toBe(false);
    t.c.askLeave();
    t.c.confirmLeave();
    expect(t.c.get().active).toBe(false);
    expect(t.c.isActive()).toBe(false);
    expect(readRecord(() => t.storage, 0).status).toBe('left');
    expect(continueTarget(readRecord(() => t.storage, 0))).toEqual({
      chapter: 'meadow',
      step: 'm3',
    });
  });

  it('completes M3 with a real stroke and records the berry baseline for M6', () => {
    const t = setup();
    t.c.begin('meadow', 'm3', 1);
    t.c.update(makeFacts());
    finish(t, makeFacts({ seq: 1, strokes: [stroke(1, 0, [120, 150, 230, 90], { tick: 4 })] }));
    expect(t.c.get().step).toBe('m4');
  });

  it('offers a restart when the trail was skipped and 150 sim s bring nothing', () => {
    const t = setup();
    t.c.begin('meadow', 'm3', 1);
    t.c.update(makeFacts());
    t.c.skip();
    t.c.update(makeFacts({ paused: false, tick: 10 }));
    t.c.update(makeFacts({ paused: false, tick: 1400 }));
    expect(t.c.get().stale).toBe(false);
    t.c.update(makeFacts({ paused: false, tick: 1600 }));
    expect(t.c.get().stale).toBe(true);
    t.c.staleRestart();
    expect(t.effects.goTutorial).toHaveBeenCalledWith('meadow', 'm3', 1);
  });

  it('M10 goes on to the duel through storage and the URL', () => {
    const t = setup();
    t.c.begin('meadow', 'm10', 1);
    t.c.update(makeFacts());
    expect(t.c.get()).toMatchObject({ atFinal: true, canSkip: false });
    t.c.toDuel();
    expect(t.effects.goTutorial).toHaveBeenCalledWith('duel', 'd1', 1);
    expect(readRecord(() => t.storage, 0)).toMatchObject({ chapter: 'duel', step: 'd1' });
  });

  it('M10 Finish here opens the meadow end screen and sets done-meadow', () => {
    const t = setup();
    t.c.begin('meadow', 'm10', 1);
    t.c.update(makeFacts());
    t.c.finishMeadow();
    expect(t.c.get().end).toEqual({ outcome: 'meadow', learnedDuel: false });
    expect(readRecord(() => t.storage, 0)).toMatchObject({
      status: 'done-meadow',
      outcome: 'meadow',
    });
    expect(continueTarget(t.c.record())).toEqual({ chapter: 'duel', step: 'd1' });
    t.c.closeEnd();
    expect(t.c.get().active).toBe(false);
  });

  it('suspends when a save is loaded', () => {
    const t = setup();
    t.c.begin('meadow', 'm6', 1);
    t.c.update(makeFacts());
    t.c.suspend();
    expect(t.c.get().active).toBe(false);
    expect(readRecord(() => t.storage, 0).status).toBe('suspended');
  });

  it('works with storage that throws', () => {
    const bad: KeyValueStore = {
      getItem() {
        throw new Error('blocked');
      },
      setItem() {
        throw new Error('blocked');
      },
    };
    const c = createTutorialController({
      storage: () => bad,
      now: () => 0,
      effects: { pause() {}, speed() {}, goTutorial() {}, goWorld() {}, ghost() {} },
    });
    c.begin('duel', 'd1', 3);
    c.update(makeFacts());
    expect(c.get()).toMatchObject({ active: true, step: 'd1' });
  });

  it('ignores a malformed record', () => {
    const storage = memoryStorage();
    storage.setItem(TUTORIAL_KEY, '{"status":"bogus","step":"zz","steps":{"m1":"nope"}}');
    expect(readRecord(() => storage, 5)).toMatchObject({ status: 'never', step: 'm1', steps: {} });
    storage.setItem(TUTORIAL_KEY, 'not json');
    expect(readRecord(() => storage, 5).status).toBe('never');
  });
});

describe('tutorial duel end', () => {
  it('waits for the war banner Continue before the end screen, and names the winner', async () => {
    const { WarState } = await import('@formicarium/protocol');
    const t = setup();
    t.c.begin('duel', 'd3', 1);
    const row = {
      alive: 5,
      inside: 0,
      fighting: 0,
      injured: 0,
      deadCum: 0,
      killsCum: 0,
      foodStore: 0,
      foodDeliveredCum: 0,
      corpsesRetrievedCum: 0,
      raidPressureQ8: 0,
      nestState: 0,
      control: 1,
      profileId: 1,
      startAnts: 24,
    };
    const war = (state: number, winner: number) => ({
      state,
      colonyCount: 2,
      playerColony: 0,
      winner,
      endReason: 1,
      endTick: 900,
      maxTick: 0,
      colonies: [row, row],
    });
    t.c.update(makeFacts({ paused: false, tick: 10, war: war(WarState.RUNNING, 255) }));
    expect(t.c.get().end).toBeNull();
    t.c.update(makeFacts({ paused: false, tick: 900, war: war(WarState.ENDED, 0) }));
    expect(t.c.get()).toMatchObject({ warOver: true, end: null });
    t.c.continueAfterWar();
    expect(t.c.get().end).toEqual({ outcome: 'win', learnedDuel: true });
    expect(readRecord(() => t.storage, 0)).toMatchObject({ status: 'done', outcome: 'win' });
    t.c.retryDuel();
    expect(t.effects.goTutorial).toHaveBeenCalledWith('duel', 'd1', 2);
  });

  it('ends with the skipped outcome when the war is over before any alarm stroke', async () => {
    const { WarState } = await import('@formicarium/protocol');
    const t = setup();
    t.c.begin('duel', 'd2', 1);
    const row = {
      alive: 5,
      inside: 0,
      fighting: 0,
      injured: 0,
      deadCum: 0,
      killsCum: 0,
      foodStore: 0,
      foodDeliveredCum: 0,
      corpsesRetrievedCum: 0,
      raidPressureQ8: 0,
      nestState: 0,
      control: 1,
      profileId: 1,
      startAnts: 24,
    };
    t.c.update(
      makeFacts({
        paused: false,
        tick: 900,
        war: {
          state: WarState.ENDED,
          colonyCount: 2,
          playerColony: 0,
          winner: 1,
          endReason: 1,
          endTick: 900,
          maxTick: 0,
          colonies: [row, row],
        },
      }),
    );
    t.c.continueAfterWar();
    expect(t.c.get().end?.outcome).toBe('skipped');
    expect(t.c.record().steps).toMatchObject({ d2: 'missed', d3: 'skipped' });
  });
});
