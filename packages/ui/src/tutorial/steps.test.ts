import { PheromoneType, WarState, type WarPanel } from '@formicarium/protocol';
import { describe, expect, it } from 'vitest';
import { nearNest, qualifiesNoEntry, stepDef } from './steps.ts';
import { makeFacts, stroke } from './testing.ts';
import { strokeDistanceTo, strokeDistanceToSegment, touches } from './geometry.ts';
import type { StepId, StepRuntime, TutorialFacts } from './types.ts';

function rt(f: TutorialFacts, id: StepId, chapter: Record<string, number> = {}): StepRuntime {
  const r: StepRuntime = {
    startedTick: f.tick,
    startedSeq: f.seq,
    startedVisibleMs: f.visibleMs,
    startedPlayMs: f.playMs,
    memo: {},
    chapter,
    shownStuck: [],
  };
  stepDef(id).onStart?.(f, r);
  return r;
}

const NEST = { x: 120, y: 150 };
const BERRY = { x: 230, y: 90 };

describe('geometry', () => {
  it('measures to the segments, not only the points', () => {
    const pts = [100, 150, 300, 150];
    expect(strokeDistanceTo(pts, { x: 200, y: 160 })).toBe(10);
    expect(touches({ points: pts, radiusCm: 5 }, { x: 200, y: 160 }, 5)).toBe(true);
    expect(touches({ points: pts, radiusCm: 1 }, { x: 200, y: 180 }, 5)).toBe(false);
  });
  it('knows when two segments cross', () => {
    expect(
      strokeDistanceToSegment([100, 100, 100, 200], { x: 50, y: 150 }, { x: 150, y: 150 }),
    ).toBe(0);
    expect(
      strokeDistanceToSegment([100, 100, 100, 120], { x: 50, y: 150 }, { x: 150, y: 150 }),
    ).toBe(30);
  });
});

describe('M2 camera', () => {
  const m2 = stepDef('m2');
  it('needs a pan of a quarter of the view and a 30 % zoom, in any order', () => {
    const f0 = makeFacts();
    const r = rt(f0, 'm2');
    expect(m2.success(makeFacts({ camera: { cx: 260, cy: 150, zoom: 2, viewWcm: 400 } }), r)).toBe(
      false,
    );
    expect(m2.success(makeFacts({ camera: { cx: 310, cy: 150, zoom: 3, viewWcm: 300 } }), r)).toBe(
      true,
    );
  });
  it('remembers the pan if the camera comes back before the zoom', () => {
    const r = rt(makeFacts(), 'm2');
    m2.success(makeFacts({ camera: { cx: 300, cy: 150, zoom: 2, viewWcm: 400 } }), r);
    expect(m2.success(makeFacts({ camera: { cx: 200, cy: 150, zoom: 4, viewWcm: 200 } }), r)).toBe(
      true,
    );
  });
  it('does not count the automatic phone framing as the player moving the view', () => {
    const r = rt(makeFacts({ cameraFraming: true }), 'm2');
    const framed = makeFacts({ camera: { cx: 180, cy: 120, zoom: 2.7, viewWcm: 144 } });
    // the framing is still pending: whatever the camera does is not the player's
    const pending = { ...framed, cameraFraming: true };
    expect(m2.success(pending, r)).toBe(false);
    // it lands: the new view is the baseline, not a pan plus a zoom
    expect(m2.success(framed, r)).toBe(false);
    // the player then pans a quarter of the view and zooms 30 %
    const moved = makeFacts({ camera: { cx: 230, cy: 120, zoom: 3.6, viewWcm: 108 } });
    expect(m2.success(moved, r)).toBe(true);
  });
  it('shows the stuck hint after 20 s', () => {
    const r = rt(makeFacts(), 'm2');
    expect(m2.stuck(makeFacts({ visibleMs: 19_000 }), r)).toBeNull();
    expect(m2.stuck(makeFacts({ visibleMs: 21_000 }), r)?.key).toBe('tutorial.m2.stuck');
  });
});

describe('M3 trail', () => {
  const m3 = stepDef('m3');
  it('accepts one stroke from the nest to the berry and records the baseline', () => {
    const chapter: Record<string, number> = {};
    const r = rt(makeFacts(), 'm3', chapter);
    const f = makeFacts({ strokes: [stroke(1, 0, [120, 150, 230, 90])] });
    expect(m3.success(f, r)).toBe(true);
    expect(chapter.berry0).toBe(1500);
  });
  it('accepts separate strokes that together touch both', () => {
    const r = rt(makeFacts(), 'm3');
    const a = stroke(1, 0, [118, 150, 170, 120]);
    const b = stroke(2, 0, [170, 120, 228, 92]);
    expect(m3.success(makeFacts({ strokes: [a] }), r)).toBe(false);
    expect(m3.success(makeFacts({ strokes: [a, b] }), r)).toBe(true);
  });
  it('ignores strokes of other types and strokes from before the step', () => {
    const f0 = makeFacts({ seq: 5, strokes: [stroke(3, 0, [120, 150, 230, 90])] });
    const r = rt(f0, 'm3');
    expect(m3.success(f0, r)).toBe(false);
    expect(m3.success(makeFacts({ seq: 6, strokes: [stroke(6, 4, [120, 150, 230, 90])] }), r)).toBe(
      false,
    );
  });
  it('names what was missed', () => {
    const r = rt(makeFacts(), 'm3');
    const missNest = makeFacts({ strokes: [stroke(1, 0, [160, 120, 230, 90])] });
    expect(m3.stuck(missNest, r)?.key).toBe('tutorial.m3.missNest');
    const missBerry = makeFacts({ strokes: [stroke(1, 0, [120, 150, 150, 140])] });
    expect(m3.stuck(missBerry, r)?.key).toBe('tutorial.m3.missBerry');
    const other = makeFacts({ strokes: [stroke(1, 0, [300, 250, 320, 260])] });
    expect(m3.stuck(other, r)).toMatchObject({ key: 'tutorial.m3.stuck', showMe: true });
  });
  it('points at the Brush button when the tool is not chosen after 15 s', () => {
    const r = rt(makeFacts(), 'm3');
    expect(m3.stuck(makeFacts({ visibleMs: 14_000 }), r)).toBeNull();
    expect(m3.stuck(makeFacts({ visibleMs: 16_000 }), r)).toMatchObject({
      key: 'tutorial.m3.stuckTool',
      anchor: { kind: 'control', id: 'tools.brush' },
    });
    expect(m3.stuck(makeFacts({ visibleMs: 16_000, tool: 'brush' }), r)).toBeNull();
  });
});

describe('M4 and M5', () => {
  it('M4 watches 12 sim s after time starts', () => {
    const m4 = stepDef('m4');
    const chapter: Record<string, number> = { run: 100 };
    const r = rt(makeFacts(), 'm4', chapter);
    expect(m4.success(makeFacts({ paused: false, tick: 150 }), r)).toBe(false);
    expect(m4.text?.(makeFacts({ paused: false, tick: 150 }), r)).toBe('tutorial.m4.watch');
    expect(m4.success(makeFacts({ paused: false, tick: 221 }), r)).toBe(true);
    expect(m4.success(makeFacts({ paused: true, tick: 300 }), r)).toBe(false);
  });
  it('M5 needs the food overlay off and then on', () => {
    const m5 = stepDef('m5');
    const r = rt(makeFacts(), 'm5');
    const off = { seq: 1, type: 0, on: false, playMs: 0 };
    const on = { seq: 2, type: 0, on: true, playMs: 0 };
    expect(m5.success(makeFacts({ overlayToggles: [off] }), r)).toBe(false);
    expect(m5.success(makeFacts({ overlayToggles: [on, off] }), r)).toBe(false);
    expect(m5.success(makeFacts({ overlayToggles: [off, on] }), r)).toBe(true);
    expect(
      m5.success(
        makeFacts({
          overlayToggles: [
            { ...off, type: 4 },
            { ...on, type: 4 },
          ],
        }),
        r,
      ),
    ).toBe(false);
  });
});

describe('M6 berry loads', () => {
  const m6 = stepDef('m6');
  const chapter = (): Record<string, number> => ({ berry0: 1500, run: 0 });
  it('needs 10 loads and a 3x or 10x intent', () => {
    const r = rt(makeFacts(), 'm6', chapter());
    expect(m6.success(makeFacts({ pileStock: [150, 1491] }), r)).toBe(false);
    const fast = { speedIntents: [{ seq: 1, level: 3 as const, tick: 5 }] };
    expect(m6.success(makeFacts({ pileStock: [150, 1490], ...fast }), r)).toBe(true);
  });
  it('finishes on 20 loads without a speed intent, with its own text', () => {
    const r = rt(makeFacts(), 'm6', chapter());
    const f = makeFacts({ pileStock: [150, 1480] });
    expect(m6.success(f, r)).toBe(true);
    expect(m6.doneText?.(f, r)).toBe('tutorial.m6.doneNoSpeed');
  });
  it('lets "carry on" finish on 10 loads alone', () => {
    const r = rt(makeFacts(), 'm6', { ...chapter(), carryOn: 1 });
    expect(m6.success(makeFacts({ pileStock: [150, 1490] }), r)).toBe(true);
  });
  it('caps the progress at 10 and gives a stuck hint after 90 sim s with under 3 loads', () => {
    const r = rt(makeFacts(), 'm6', chapter());
    expect(m6.progress?.(makeFacts({ pileStock: [150, 1470] }), r)).toEqual({
      key: 'tutorial.progress.loads',
      n: 10,
    });
    expect(m6.stuck(makeFacts({ paused: false, tick: 800 }), r)).toBeNull();
    expect(m6.stuck(makeFacts({ paused: false, tick: 950 }), r)).toMatchObject({
      key: 'tutorial.m6.stuck',
      anchor: { kind: 'world', at: 'pile:1' },
    });
    expect(m6.stuck(makeFacts({ paused: false, tick: 950, pileStock: [150, 1495] }), r)).toBeNull();
  });
});

describe('M8 no entry', () => {
  const m8 = stepDef('m8');
  it('counts a line across the trail whose footprint stays clear of the nest', () => {
    expect(qualifiesNoEntry(stroke(1, 4, [168, 107, 182, 133]), NEST, BERRY)).toBe(true);
  });
  it('rejects a footprint within 20 cm + radius of the entrance', () => {
    const near = stroke(1, 4, [135, 160, 135, 140]);
    expect(nearNest(near, NEST)).toBe(true);
    expect(qualifiesNoEntry(near, NEST, BERRY)).toBe(false);
    // 15 cm from the entrance, as in e2e E7
    expect(nearNest(stroke(1, 4, [135, 140, 135, 160]), NEST)).toBe(true);
  });
  it('rejects a line that misses the trail', () => {
    expect(qualifiesNoEntry(stroke(1, 4, [300, 250, 320, 260]), NEST, BERRY)).toBe(false);
  });
  it('completes after 20 sim s of watching, and warns at once about the nest', () => {
    const r = rt(makeFacts(), 'm8');
    const ok = stroke(1, PheromoneType.NoEntry, [168, 107, 182, 133], { tick: 100 });
    expect(m8.success(makeFacts({ tick: 100, strokes: [ok] }), r)).toBe(false);
    expect(m8.text?.(makeFacts(), r)).toBe('tutorial.m8.watch');
    expect(m8.success(makeFacts({ tick: 301, strokes: [ok] }), r)).toBe(true);
    const r2 = rt(makeFacts(), 'm8');
    const bad = stroke(2, PheromoneType.NoEntry, [135, 140, 135, 160]);
    expect(m8.stuck(makeFacts({ strokes: [bad] }), r2)).toMatchObject({
      key: 'tutorial.m8.nearNest',
      anchor: { kind: 'world', at: 'point:135,140' },
    });
    expect(m8.success(makeFacts({ tick: 400, strokes: [bad] }), r2)).toBe(false);
  });
  it('forbids Back once a stroke counted', () => {
    const r = rt(makeFacts(), 'm8');
    expect(m8.blockBack?.(makeFacts(), r)).toBe(false);
    r.memo.counted = 5;
    expect(m8.blockBack?.(makeFacts(), r)).toBe(true);
  });
});

function warPanel(over: Partial<WarPanel> & { fighting?: number } = {}): WarPanel {
  const row = (fighting: number) => ({
    alive: 10,
    inside: 0,
    fighting,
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
  });
  const { fighting, ...rest } = over;
  return {
    state: WarState.RUNNING,
    colonyCount: 2,
    playerColony: 0,
    winner: 255,
    endReason: 0,
    endTick: 0,
    maxTick: 0,
    colonies: [row(fighting ?? 0), row(0)],
    ...rest,
  };
}

describe('D2 alarm', () => {
  const d2 = stepDef('d2');
  const alarm = (seq: number, pts: number[]) => stroke(seq, PheromoneType.Alarm, pts);
  it('does not count an alarm stroke before any fight, and says so', () => {
    const r = rt(makeFacts({ war: warPanel() }), 'd2');
    const f = makeFacts({ war: warPanel(), seq: 1, strokes: [alarm(1, [100, 60, 101, 60])] });
    expect(d2.success(f, r)).toBe(false);
    expect(d2.stuck(f, r)?.key).toBe('tutorial.d2.early');
  });
  it('counts an alarm stroke over the arena centre after the fight started', () => {
    const r = rt(makeFacts({ war: warPanel() }), 'd2');
    const fight = makeFacts({ war: warPanel({ fighting: 3 }), seq: 1, paused: false });
    expect(d2.success(fight, r)).toBe(false);
    const f = makeFacts({
      war: warPanel({ fighting: 3 }),
      seq: 2,
      strokes: [alarm(2, [100, 60, 110, 60])],
    });
    expect(d2.success(f, r)).toBe(true);
  });
  it('takes the positions of fighting ants as well as the arena centre', () => {
    const r = rt(makeFacts({ war: warPanel() }), 'd2');
    d2.success(makeFacts({ war: warPanel({ fighting: 2 }), seq: 1 }), r);
    const base = { war: warPanel({ fighting: 2 }), seq: 2, fightPoints: [{ x: 60, y: 30 }] };
    const elsewhere = makeFacts({ ...base, strokes: [alarm(2, [20, 100, 25, 100])] });
    expect(d2.success(elsewhere, r)).toBe(false);
    expect(d2.success(makeFacts({ ...base, strokes: [alarm(2, [70, 40, 75, 40])] }), r)).toBe(true);
    expect(d2.success(makeFacts({ ...base, strokes: [alarm(2, [100, 60, 105, 60])] }), r)).toBe(
      true,
    );
  });
  it('asks to start time after 15 s of pause', () => {
    const r = rt(makeFacts({ war: warPanel() }), 'd2');
    expect(d2.stuck(makeFacts({ war: warPanel(), visibleMs: 16_000 }), r)?.key).toBe(
      'tutorial.d2.stuckPlay',
    );
  });
});
