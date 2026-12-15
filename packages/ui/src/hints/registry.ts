import { PheromoneType, NestWarState, WarState } from '@formicarium/protocol';
import { nearNest } from '../tutorial/steps.ts';
import { strokeDistanceTo } from '../tutorial/geometry.ts';
import type { AckedStroke, Anchor } from '../tutorial/types.ts';
import type { HintDef, HintFacts, HintMemo } from './types.ts';

const MIN = 60_000;
const ENTRANCE_R_CM = 15;

const control = (id: string): Anchor => ({ kind: 'control', id });
const worldPoint = (x: number, y: number): Anchor => ({
  kind: 'world',
  at: `point:${Math.round(x)},${Math.round(y)}`,
});

/** The player's colony: 255 (observer) and non-war worlds read as colony 0. */
export const ownColony = (f: HintFacts): number => {
  const p = f.war?.playerColony;
  return p === undefined || p === 255 ? 0 : p;
};
const ownEntrances = (f: HintFacts): { x: number; y: number }[] =>
  f.entrances.filter((e) => e.colony === ownColony(f));
const strokesOf = (f: HintFacts, pheromone: number): AckedStroke[] =>
  f.strokes.filter((k) => k.pheromone === pheromone);

/** Strokes newer than the memo's cursor; advances the cursor. */
function fresh(f: HintFacts, m: HintMemo, pheromone: number): AckedStroke[] {
  const cursor = m.cursor ?? 0;
  const out = strokesOf(f, pheromone).filter((k) => k.seq > cursor);
  const last = out[out.length - 1];
  if (last !== undefined) m.cursor = last.seq;
  return out;
}

const touchesEntrance = (k: AckedStroke, f: HintFacts): boolean =>
  ownEntrances(f).some((e) => strokeDistanceTo(k.points, e) <= ENTRANCE_R_CM + k.radiusCm);
const startsAtEntrance = (k: AckedStroke, f: HintFacts): boolean =>
  ownEntrances(f).some(
    (e) =>
      Math.hypot((k.points[0] as number) - e.x, (k.points[1] as number) - e.y) <=
      ENTRANCE_R_CM + k.radiusCm,
  );

const aRow = (f: HintFacts) => f.war?.colonies[ownColony(f)] ?? null;
const bRow = (f: HintFacts) => f.war?.colonies.find((_, i) => i !== ownColony(f)) ?? null;
const running = (f: HintFacts): boolean => f.war?.state === WarState.RUNNING;

/** The scale of play time in this load: first time `running` was seen, then ms since. */
function sinceRunning(f: HintFacts, m: HintMemo): number {
  if (!running(f)) return -1;
  m.runningAt ??= f.playMs;
  return f.playMs - m.runningAt;
}

/** The 19 hints of docs/design/tutorial-and-hints.md section 2.2, in table order. */
export const HINTS: readonly HintDef[] = [
  {
    id: 'tutorialOffer',
    priority: 3,
    scope: ['toy'],
    key: 'hint.tutorialOffer',
    trigger: (f) => f.playMs >= 180_000 && f.tutorialStatus === 'never' && f.introDismissed,
    learned: (f) => f.tutorialStatus !== 'never',
    anchor: () => control('world.tutorial'),
  },
  {
    id: 'zoomIn',
    priority: 3,
    scope: ['any'],
    key: 'hint.zoomIn',
    keyTouch: 'hint.zoomIn.touch',
    trigger(f, m) {
      m.zoom0 ??= f.camera.zoom;
      return f.playMs >= 45_000 && f.antPx < 2 && Math.abs(f.camera.zoom / m.zoom0 - 1) < 0.01;
    },
    learned: (f, m) => m.zoom0 !== undefined && Math.abs(f.camera.zoom / m.zoom0 - 1) >= 0.3,
    anchor: () => ({ kind: 'free' }),
    retiredByChapter: 'meadow',
  },
  {
    id: 'brushFirst',
    priority: 2,
    scope: ['toy'],
    key: 'hint.brushFirst',
    trigger: (f) =>
      f.playMs >= MIN &&
      ownEntrances(f).length > 0 && // a founding world has no nest to paint from yet
      strokesOf(f, PheromoneType.FoodTrail).length === 0,
    learned: (f) => strokesOf(f, PheromoneType.FoodTrail).length > 0,
    anchor: () => control('tools.brush'),
    retiredByChapter: 'meadow',
  },
  {
    id: 'trailFromNest',
    priority: 2,
    scope: ['toy'],
    key: 'hint.trailFromNest',
    oncePer: 'run',
    trigger(f, m) {
      for (const k of fresh(f, m, PheromoneType.FoodTrail)) {
        if (!touchesEntrance(k, f)) {
          m.hit = 1;
          m.px = k.points[0] as number;
          m.py = k.points[1] as number;
        }
      }
      return m.hit === 1;
    },
    learned(f) {
      const food = strokesOf(f, PheromoneType.FoodTrail);
      const lastThree = food.slice(-3);
      return lastThree.length === 3 && lastThree.every((k) => startsAtEntrance(k, f));
    },
    anchor: (_f, m) => worldPoint(m.px ?? 0, m.py ?? 0),
  },
  {
    id: 'paintEarly',
    priority: 3,
    scope: ['toy'],
    key: 'hint.paintEarly',
    trigger: (f) =>
      f.tick < 300 &&
      f.paused &&
      ownEntrances(f).length > 0 &&
      strokesOf(f, PheromoneType.FoodTrail).length === 0,
    learned: (f) => strokesOf(f, PheromoneType.FoodTrail).some((k) => k.tick < 300),
    anchor: () => control('tools.brush'),
    retiredByChapter: 'meadow',
  },
  {
    id: 'speedUp',
    priority: 3,
    scope: ['toy', 'playedWar'],
    key: 'hint.speedUp',
    trigger: (f) => f.playMs >= 180_000 && f.speed === 1 && f.speedIntents.length === 0,
    learned: (f) => f.speedIntents.some((i) => i.level === 3 || i.level === 10),
    anchor: () => control('time.speed3'),
    retiredByChapter: 'meadow',
  },
  {
    id: 'overlays',
    priority: 4,
    scope: ['toy'],
    key: 'hint.overlays',
    trigger: (f) => f.playMs >= 240_000 && f.overlayToggles.length === 0,
    learned: (f) => f.overlayToggles.length > 0,
    anchor: () => control('overlay.legend'),
    retiredByChapter: 'meadow',
  },
  {
    id: 'inspect',
    priority: 4,
    scope: ['toy'],
    key: 'hint.inspect',
    keyTouch: 'hint.inspect.touch',
    trigger(f, m) {
      if (f.inspectOpen !== null) m.seen = 1;
      return f.playMs >= 300_000 && m.seen !== 1;
    },
    learned: (f, m) => f.inspectOpen !== null || m.seen === 1,
    anchor: () => control('tools.inspect'),
    retiredByChapter: 'meadow',
  },
  {
    id: 'noEntryNest',
    priority: 1,
    scope: ['toy', 'playedWar'],
    key: 'hint.noEntryNest',
    oncePer: 'run',
    trigger(f, m) {
      for (const k of fresh(f, m, PheromoneType.NoEntry)) {
        const e = ownEntrances(f).find((en) => nearNest(k, en));
        if (e !== undefined) {
          m.px = k.points[0] as number;
          m.py = k.points[1] as number;
          m.hit = 1;
        }
      }
      return m.hit === 1;
    },
    anchor: (_f, m) => worldPoint(m.px ?? 0, m.py ?? 0),
  },
  {
    id: 'pileEmpty',
    priority: 3,
    scope: ['toy'],
    key: 'hint.pileEmpty',
    oncePer: 'run',
    trigger(f, m) {
      let hit = m.hit === 1;
      f.pileStock.forEach((amount, i) => {
        const prev = m[`s${i}`];
        if (prev !== undefined && prev > 0 && amount === 0) {
          hit = true;
          m.pile = i;
        }
        m[`s${i}`] = amount;
      });
      if (hit) m.hit = 1;
      return hit;
    },
    anchor: (_f, m) => ({ kind: 'world', at: `pile:${m.pile ?? 0}` }),
  },
  {
    id: 'saveFirst',
    priority: 4,
    scope: ['nonTutorial'],
    key: 'hint.saveFirst',
    trigger: (f) => f.playMs >= 300_000 && !f.everSavedByHand && f.savedToasts === 0,
    learned: (f) => f.everSavedByHand || f.savedToasts > 0 || f.savesPanelOpen,
    anchor: () => control('saves.open'),
    retiredByChapter: 'meadow',
  },
  {
    id: 'quickload',
    priority: 4,
    scope: ['any'],
    key: 'hint.quickload',
    trigger: (f) => f.quicksaves > 0 && !f.everQuickloaded,
    learned: (f) => f.everQuickloaded || f.quickloads > 0,
    anchor: () => control('saves.open'),
  },
  {
    id: 'lang',
    priority: 3,
    scope: ['any'],
    key: 'hint.lang',
    trigger(f) {
      if (f.localeChosen) return false;
      const langs = f.browserLanguages.map((l) => l.toLowerCase().split(/[-_]/)[0]);
      return f.locale === 'en' ? langs.some((l) => l === 'sk' || l === 'cs') : langs.includes('en');
    },
    learned: (f) => f.localeChosen,
    anchor: () => control('lang.group'),
  },
  {
    id: 'warFirst',
    priority: 2,
    scope: ['playedWar'],
    key: 'hint.warFirst',
    trigger: (f, m) => sinceRunning(f, m) >= 3000,
    anchor: () => control('war.panel'),
    retiredByChapter: 'duel',
  },
  {
    id: 'warAlarm',
    priority: 1,
    scope: ['playedWar'],
    key: 'hint.warAlarm',
    oncePer: 'war',
    trigger(f, m) {
      const a = aRow(f);
      if (a === null || a.fighting <= 0 || !running(f)) {
        delete m.since;
        return false;
      }
      m.since ??= f.tick;
      return f.tick - m.since >= 100 && strokesOf(f, PheromoneType.Alarm).length === 0;
    },
    learned: (f) => strokesOf(f, PheromoneType.Alarm).length > 0,
    anchor: () => control('brush.alarm'),
    retiredByChapter: 'duel',
  },
  {
    id: 'warLosing',
    priority: 2,
    scope: ['playedWar'],
    key: 'hint.warLosing',
    oncePer: 'war',
    count: (f) => aRow(f)?.alive ?? 0,
    vars: (f) => ({ enemy: bRow(f)?.alive ?? 0 }),
    trigger(f, m) {
      const a = aRow(f);
      const b = bRow(f);
      if (a === null || b === null || !running(f)) return false;
      const losing = a.alive * 3 < b.alive * 2 && a.deadCum * 5 >= a.startAnts;
      if (!losing) {
        delete m.since;
        return false;
      }
      m.since ??= f.tick;
      return f.tick - m.since >= 200;
    },
    anchor: () => control('war.panel'),
  },
  {
    id: 'warRaid',
    priority: 1,
    scope: ['playedWar'],
    key: 'hint.warRaid',
    oncePer: 'war',
    trigger(f, m) {
      const state = aRow(f)?.nestState ?? 0;
      const edge = state === NestWarState.UNDER_ATTACK && m.prev !== NestWarState.UNDER_ATTACK;
      m.prev = state;
      return edge;
    },
    anchor: (f) => ({ kind: 'world', at: `colonyNest:${ownColony(f)}` }),
  },
  {
    id: 'warBreached',
    priority: 0,
    scope: ['playedWar'],
    key: 'hint.warBreached',
    oncePer: 'war',
    trigger(f, m) {
      const state = aRow(f)?.nestState ?? 0;
      const edge = state === NestWarState.BREACHED && m.prev !== NestWarState.BREACHED;
      m.prev = state;
      return edge;
    },
    anchor: (f) => ({ kind: 'world', at: `colonyNest:${ownColony(f)}` }),
  },
  {
    id: 'warObserver',
    priority: 4,
    scope: ['watchedWar'],
    key: 'hint.warObserver',
    trigger: (f, m) => sinceRunning(f, m) >= 5000,
    learned: (f) => f.abSwitched,
    anchor: () => control('war.overlayColony'),
  },
];
