import { PheromoneType, WarState } from '@formicarium/protocol';
import { strokeDistanceTo, strokeDistanceToSegment, touches } from './geometry.ts';
import type {
  AckedStroke,
  Anchor,
  ChapterDef,
  Point,
  StepDef,
  StepId,
  StepRuntime,
  StuckHint,
  TutorialFacts,
} from './types.ts';

/** Tick = 100 ms. */
const TICKS_PER_S = 10;
const ENTRANCE_R_CM = 15;
const BERRY_PILE = 1;
/** A no-entry footprint must stay this far (plus its brush radius) from the entrance. */
const NEST_CLEAR_CM = 20;
const STROKE_SPREAD = 15;

const control = (id: string): Anchor => ({ kind: 'control', id });
const point = (p: Point): Anchor => ({
  kind: 'world',
  at: `point:${Math.round(p.x)},${Math.round(p.y)}`,
});

const since = (f: TutorialFacts, s: StepRuntime): number => f.visibleMs - s.startedVisibleMs;
const strokesOf = (f: TutorialFacts, s: StepRuntime, pheromone: number): AckedStroke[] =>
  f.strokes.filter((k) => k.seq > s.startedSeq && k.pheromone === pheromone);
const entrance = (f: TutorialFacts, colony = 0): Point | null => {
  const e = f.entrances.find((x) => x.colony === colony);
  return e === undefined ? null : { x: e.x, y: e.y };
};
const berry = (f: TutorialFacts): Point | null => {
  const p = f.piles[BERRY_PILE];
  return p === undefined ? null : { x: p.x, y: p.y };
};

/** Berry units taken since the M3 baseline. */
export function berryLoads(f: TutorialFacts, s: StepRuntime): number {
  const base = s.chapter.berry0;
  const now = f.pileStock[BERRY_PILE];
  if (base === undefined || now === undefined) return 0;
  return Math.max(0, base - now);
}

/** Sim seconds since time was first started in this chapter (0 while it never ran). */
export function runSeconds(f: TutorialFacts, s: StepRuntime): number {
  const run = s.chapter.run;
  return run === undefined ? 0 : (f.tick - run) / TICKS_PER_S;
}

/** The food strokes of M3 together touch the entrance and the berry. */
export function trailLaid(
  strokes: readonly AckedStroke[],
  from: Point | null,
  to: Point | null,
): { nest: boolean; berry: boolean } {
  let nest = false;
  let far = false;
  for (const k of strokes) {
    if (from !== null && touches(k, from, ENTRANCE_R_CM)) nest = true;
    if (to !== null && touches(k, to, ENTRANCE_R_CM)) far = true;
  }
  return { nest, berry: far };
}

/** A no-entry stroke too close to the entrance (footprint within 20 cm + brush radius). */
export function nearNest(stroke: AckedStroke, at: Point): boolean {
  return strokeDistanceTo(stroke.points, at) < NEST_CLEAR_CM + stroke.radiusCm;
}

/** A no-entry stroke that crosses the trail (some part within 15 cm) and stays clear of the nest. */
export function qualifiesNoEntry(stroke: AckedStroke, from: Point, to: Point): boolean {
  return (
    strokeDistanceToSegment(stroke.points, from, to) <= STROKE_SPREAD && !nearNest(stroke, from)
  );
}

const never = (): StuckHint | null => null;

const m1: StepDef = {
  id: 'm1',
  chapter: 'meadow',
  title: 'tutorial.m1.title',
  goal: 'tutorial.m1.goal',
  back: false,
  manual: true,
  success: (_f, s) => s.memo.next === 1,
  stuck: never,
};

const m2: StepDef = {
  id: 'm2',
  chapter: 'meadow',
  title: 'tutorial.m2.title',
  goal: 'tutorial.m2.goal',
  done: 'tutorial.m2.done',
  back: true,
  onStart(f, s) {
    s.memo.cx = f.camera.cx;
    s.memo.cy = f.camera.cy;
    s.memo.zoom = f.camera.zoom;
    s.memo.w = f.camera.viewWcm;
    s.memo.moved = 0;
    s.memo.zoomed = 0;
    s.memo.settled = f.cameraFraming ? 0 : 1;
  },
  success(f, s) {
    // the app frames the nest on a phone shortly after the start: that is not the player's move
    if (f.cameraFraming || s.memo.settled === 0) {
      s.memo.cx = f.camera.cx;
      s.memo.cy = f.camera.cy;
      s.memo.zoom = f.camera.zoom;
      s.memo.w = f.camera.viewWcm;
      s.memo.moved = 0;
      s.memo.zoomed = 0;
      if (!f.cameraFraming) s.memo.settled = 1;
      return false;
    }
    // measured against the width visible now: at the whole-world zoom the camera cannot pan at all
    const moved =
      Math.hypot(f.camera.cx - (s.memo.cx as number), f.camera.cy - (s.memo.cy as number)) /
      f.camera.viewWcm;
    s.memo.moved = Math.max(s.memo.moved ?? 0, moved);
    const z = Math.abs(f.camera.zoom / (s.memo.zoom as number) - 1);
    s.memo.zoomed = Math.max(s.memo.zoomed ?? 0, z);
    return (s.memo.moved as number) >= 0.25 && (s.memo.zoomed as number) >= 0.3;
  },
  stuck: (f, s) =>
    since(f, s) >= 20_000 ? { key: 'tutorial.m2.stuck', anchor: control('view.reset') } : null,
};

const m3: StepDef = {
  id: 'm3',
  chapter: 'meadow',
  title: 'tutorial.m3.title',
  goal: 'tutorial.m3.goal',
  done: 'tutorial.m3.done',
  back: true,
  showMe: 'trail',
  anchor: control('tools.brush'),
  success(f, s) {
    const food = strokesOf(f, s, PheromoneType.FoodTrail);
    const laid = trailLaid(food, entrance(f), berry(f));
    if (!(laid.nest && laid.berry)) return false;
    if (f.pileStock[BERRY_PILE] !== undefined) s.chapter.berry0 = f.pileStock[BERRY_PILE];
    s.chapter.trailTick = Math.max(...food.map((k) => k.tick));
    return true;
  },
  stuck(f, s) {
    const food = strokesOf(f, s, PheromoneType.FoodTrail);
    const last = food[food.length - 1];
    if (last === undefined) {
      if (f.tool !== 'brush' && since(f, s) >= 15_000)
        return { key: 'tutorial.m3.stuckTool', anchor: control('tools.brush') };
      return since(f, s) >= 40_000 ? { key: 'tutorial.m3.stuck', showMe: true } : null;
    }
    // a drag arrives as many small strokes: judge the whole line, once the pointer has paused
    if (last.atMs !== undefined && f.visibleMs - last.atMs < 700) return null;
    const laid = trailLaid(food, entrance(f), berry(f));
    const tag = `@${last.seq}`;
    const first = food[0] as AckedStroke;
    if (laid.berry && !laid.nest)
      return {
        key: 'tutorial.m3.missNest',
        anchor: point({ x: first.points[0] as number, y: first.points[1] as number }),
        id: tag,
      };
    if (laid.nest && !laid.berry) return { key: 'tutorial.m3.missBerry', id: tag };
    return { key: 'tutorial.m3.stuck', showMe: true, id: tag };
  },
};

const m4: StepDef = {
  id: 'm4',
  chapter: 'meadow',
  title: 'tutorial.m4.title',
  goal: 'tutorial.m4.goal',
  back: true,
  anchor: control('time.speed1'),
  blockBack: (_f, s) => s.chapter.run !== undefined,
  text: (f) => (f.paused ? null : 'tutorial.m4.watch'),
  success: (f, s) => !f.paused && runSeconds(f, s) >= 12,
  stuck: (f, s) =>
    f.paused && since(f, s) >= 15_000
      ? { key: 'tutorial.m4.stuck', anchor: control('time.speed1') }
      : null,
};

const m5: StepDef = {
  id: 'm5',
  chapter: 'meadow',
  title: 'tutorial.m5.title',
  goal: 'tutorial.m5.goal',
  done: 'tutorial.m5.done',
  back: true,
  anchor: control('overlay.food'),
  success(f, s) {
    const ev = f.overlayToggles.filter(
      (e) => e.seq > s.startedSeq && e.type === PheromoneType.FoodTrail,
    );
    const off = ev.findIndex((e) => !e.on);
    return off >= 0 && ev.slice(off + 1).some((e) => e.on);
  },
  stuck: (f, s) =>
    since(f, s) >= 15_000 ? { key: 'tutorial.m5.stuck', anchor: control('overlay.food') } : null,
};

const m6: StepDef = {
  id: 'm6',
  chapter: 'meadow',
  title: 'tutorial.m6.title',
  goal: 'tutorial.m6.goal',
  done: 'tutorial.m6.done',
  back: false,
  showMe: 'speed',
  anchor: control('time.speed3'),
  onStart(f, s) {
    if (s.chapter.berry0 === undefined && f.pileStock[BERRY_PILE] !== undefined)
      s.chapter.berry0 = f.pileStock[BERRY_PILE];
  },
  success(f, s) {
    const loads = berryLoads(f, s);
    const fast = f.speedIntents.some((i) => i.level === 3 || i.level === 10);
    if (loads >= 10 && (fast || s.chapter.carryOn === 1)) return true;
    if (loads >= 20) {
      s.memo.noSpeed = 1;
      return true;
    }
    return false;
  },
  doneText: (_f, s) => (s.memo.noSpeed === 1 ? 'tutorial.m6.doneNoSpeed' : null),
  progress: (f, s) => ({ key: 'tutorial.progress.loads', n: Math.min(10, berryLoads(f, s)) }),
  stuck: (f, s) =>
    runSeconds(f, s) >= 90 && berryLoads(f, s) < 3
      ? {
          key: 'tutorial.m6.stuck',
          anchor: { kind: 'world', at: `pile:${BERRY_PILE}` },
        }
      : null,
};

const m7: StepDef = {
  id: 'm7',
  chapter: 'meadow',
  title: 'tutorial.m7.title',
  goal: 'tutorial.m7.goal',
  done: 'tutorial.m7.done',
  back: true,
  anchor: control('tools.inspect'),
  success: (f) => f.inspectOpen?.kind === 'entity',
  stuck(f, s) {
    const t = since(f, s);
    if (t < 25_000) return null;
    const a = entrance(f);
    const b = berry(f);
    if (t >= 50_000 && a !== null && b !== null)
      return {
        key: 'tutorial.m7.stuck',
        anchor: point({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }),
        id: '@pin',
      };
    return { key: 'tutorial.m7.stuck', anchor: control('tools.inspect') };
  },
};

const m8: StepDef = {
  id: 'm8',
  chapter: 'meadow',
  title: 'tutorial.m8.title',
  goal: 'tutorial.m8.goal',
  done: 'tutorial.m8.done',
  back: true,
  showMe: 'noEntry',
  anchor: control('brush.noEntry'),
  blockBack: (_f, s) => s.memo.counted !== undefined,
  text: (_f, s) => (s.memo.counted === undefined ? null : 'tutorial.m8.watch'),
  success(f, s) {
    const a = entrance(f);
    const b = berry(f);
    if (a === null || b === null) return false;
    if (s.memo.counted === undefined) {
      const hit = strokesOf(f, s, PheromoneType.NoEntry).find((k) => qualifiesNoEntry(k, a, b));
      if (hit !== undefined) s.memo.counted = hit.tick;
    }
    return s.memo.counted !== undefined && f.tick - s.memo.counted >= 20 * TICKS_PER_S;
  },
  stuck(f, s) {
    const a = entrance(f);
    const b = berry(f);
    const ne = strokesOf(f, s, PheromoneType.NoEntry);
    if (a !== null) {
      const bad = ne.find((k) => nearNest(k, a));
      if (bad !== undefined)
        return {
          key: 'tutorial.m8.nearNest',
          anchor: point({ x: bad.points[0] as number, y: bad.points[1] as number }),
          id: `@${bad.seq}`,
        };
    }
    if (b !== null && s.memo.counted === undefined && since(f, s) >= 30_000)
      return { key: 'tutorial.m8.stuck', showMe: true };
    return null;
  },
};

const m9: StepDef = {
  id: 'm9',
  chapter: 'meadow',
  title: 'tutorial.m9.title',
  goal: 'tutorial.m9.goal',
  done: 'tutorial.m9.done',
  back: true,
  anchor: control('saves.open'),
  onStart(f, s) {
    s.memo.saved0 = f.savedToasts;
  },
  success: (f, s) => f.savesPanelOpen || f.savedToasts > (s.memo.saved0 ?? 0),
  stuck: (f, s) =>
    since(f, s) >= 20_000 ? { key: 'tutorial.m9.stuck', anchor: control('saves.open') } : null,
};

const m10: StepDef = {
  id: 'm10',
  chapter: 'meadow',
  title: 'tutorial.m10.title',
  goal: 'tutorial.m10.goal',
  back: true,
  manual: true,
  // finished by the two buttons (toDuel, finish), never by facts
  success: () => false,
  stuck: never,
};

const d1: StepDef = {
  id: 'd1',
  chapter: 'duel',
  title: 'tutorial.d1.title',
  goal: 'tutorial.d1.goal',
  back: false,
  manual: true,
  anchor: control('war.panel'),
  success: (f, s) => s.memo.next === 1 && f.war !== null,
  stuck: never,
};

/** Colony A's row of the war panel, or null. */
const rowA = (f: TutorialFacts): { fighting: number } | null => f.war?.colonies[0] ?? null;

const d2: StepDef = {
  id: 'd2',
  chapter: 'duel',
  title: 'tutorial.d2.title',
  goal: 'tutorial.d2.goal',
  done: 'tutorial.d2.done',
  back: false,
  showMe: 'alarm',
  anchor: control('brush.alarm'),
  success(f, s) {
    const a = rowA(f);
    // FIGHTING flickers from tick to tick and the facts are sampled four times a second, so a
    // clash also counts once anyone is hurt or dead
    const clashed = f.war?.colonies.some((c) => c.fighting > 0 || c.injured > 0 || c.deadCum > 0);
    if (a !== null && clashed === true && s.memo.fightSeq === undefined) {
      s.memo.fightSeq = f.seq;
      s.memo.fightVisible = f.visibleMs;
    }
    if (s.memo.fightSeq === undefined) return false;
    const alarms = f.strokes.filter(
      (k) => k.pheromone === PheromoneType.Alarm && k.seq > (s.memo.fightSeq as number),
    );
    // over a fighting ant of A, or over the arena centre where the sugar drop draws the fight
    // (a fighter far out may sit under a panel, and the clash is rarely far from the sugar)
    const targets: Point[] = [...f.fightPoints, { x: 100, y: 60 }];
    return alarms.some((k) => targets.some((p) => strokeDistanceTo(k.points, p) <= 25));
  },
  stuck(f, s) {
    const fight = s.memo.fightSeq;
    if (fight === undefined) {
      const early = f.strokes.filter(
        (k) => k.pheromone === PheromoneType.Alarm && k.seq > s.startedSeq,
      );
      const last = early[early.length - 1];
      if (last !== undefined) return { key: 'tutorial.d2.early', id: `@${last.seq}` };
      return f.paused && since(f, s) >= 15_000
        ? { key: 'tutorial.d2.stuckPlay', anchor: control('time.speed1') }
        : null;
    }
    if (f.visibleMs - (s.memo.fightVisible ?? f.visibleMs) >= 15_000 && !f.paused)
      return { key: 'tutorial.d2.stuck', anchor: control('brush.alarm') };
    return null;
  },
};

const d3: StepDef = {
  id: 'd3',
  chapter: 'duel',
  title: 'tutorial.d3.title',
  goal: 'tutorial.d3.goal',
  back: false,
  anchor: control('brush.alarm'),
  onStart(f, s) {
    s.memo.alarmStrokes = f.strokes.filter((k) => k.pheromone === PheromoneType.Alarm).length;
  },
  success: (f, s) => (f.war !== null && f.war.state === WarState.ENDED) || runSeconds(f, s) >= 240,
  stuck(f, s) {
    const n = f.strokes.filter((k) => k.pheromone === PheromoneType.Alarm).length;
    return n <= (s.memo.alarmStrokes ?? 0) && !f.paused && since(f, s) >= 45_000
      ? { key: 'tutorial.d3.stuck' }
      : null;
  },
};

export const CHAPTERS: readonly ChapterDef[] = [
  {
    id: 'meadow',
    scenario: 'tutorial-meadow',
    seed: 1,
    steps: [m1, m2, m3, m4, m5, m6, m7, m8, m9, m10],
  },
  { id: 'duel', scenario: 'tutorial-duel', seed: 1, steps: [d1, d2, d3] },
];

export const ALL_STEPS: readonly StepDef[] = CHAPTERS.flatMap((c) => c.steps);
export const STEP_IDS: readonly StepId[] = ALL_STEPS.map((s) => s.id);
export const TOTAL_STEPS = ALL_STEPS.length;

export function stepDef(id: StepId): StepDef {
  return ALL_STEPS.find((s) => s.id === id) as StepDef;
}
export function chapterOf(id: StepId): ChapterDef {
  return CHAPTERS.find((c) => c.steps.some((s) => s.id === id)) as ChapterDef;
}
