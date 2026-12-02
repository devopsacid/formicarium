import type { AckedStroke, TutorialFacts } from './types.ts';

/** Hand-made facts for the unit tests: the meadow layout of docs/design (entrance, crumb, berry). */
export function makeFacts(over: Partial<TutorialFacts> = {}): TutorialFacts {
  return {
    seq: 0,
    tick: 0,
    paused: true,
    speed: 1,
    visibleMs: 0,
    playMs: 0,
    cameraFraming: false,
    camera: { cx: 200, cy: 150, zoom: 2, viewWcm: 400 },
    tool: 'pan',
    brushType: 0,
    overlays: [0, 1, 4],
    pileStock: [150, 1500],
    entrances: [{ x: 120, y: 150, colony: 0 }],
    piles: [
      { x: 165, y: 170, r: 8 },
      { x: 230, y: 90, r: 10 },
    ],
    strokes: [],
    speedIntents: [],
    inspectOpen: null,
    savesPanelOpen: false,
    savedToasts: 0,
    war: null,
    fightPoints: [],
    overlayToggles: [],
    touch: false,
    ...over,
  };
}

export function stroke(
  seq: number,
  pheromone: number,
  points: number[],
  over: Partial<AckedStroke> = {},
): AckedStroke {
  return { seq, pheromone, radiusCm: 12, points, tick: seq, playMs: 0, ...over };
}
