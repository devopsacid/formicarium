import type { WarPanel } from '@formicarium/protocol';
import type { MessageKey } from '../i18n/index.ts';

/** Chapters, steps and outcomes of the tutorial (docs/design/tutorial-and-hints.md section 3). */
export type ChapterId = 'meadow' | 'duel';
export type StepId =
  'm1' | 'm2' | 'm3' | 'm4' | 'm5' | 'm6' | 'm7' | 'm8' | 'm9' | 'm10' | 'd1' | 'd2' | 'd3';
export type StepStatus = 'pending' | 'active' | 'done' | 'skipped' | 'missed';
export type Outcome = 'win' | 'loss' | 'draw' | 'timeout' | 'meadow' | 'skipped';
export type TutorialStatus = 'never' | 'running' | 'done-meadow' | 'done' | 'left' | 'suspended';

/** Where a hint or a coach mark points. */
export type Anchor =
  | { kind: 'control'; id: string }
  | { kind: 'world'; at: string } // 'entrance:0' | 'pile:1' | 'point:x,y' | 'colonyNest:0'
  | { kind: 'free' };

export interface AckedStroke {
  /** Event order across the whole run (see `TutorialFacts.seq`). */
  seq: number;
  pheromone: number;
  radiusCm: number;
  /** x0, y0, x1, y1, ... in cm. */
  points: readonly number[];
  tick: number;
  playMs: number;
  /** Page-visible ms when the ack arrived: a drag arrives as many small strokes, so "finished" is a pause. */
  atMs?: number;
}

export interface OverlayToggle {
  seq: number;
  type: number;
  on: boolean;
  playMs: number;
}

export interface SpeedIntent {
  seq: number;
  level: 1 | 3 | 10;
  tick: number;
}

export interface Point {
  x: number;
  y: number;
}

/**
 * Facts the controller reads; all of them are observable on the client. Deviations from the doc's
 * type: events carry a `seq` (a counter over all events) so "since the step started" works while
 * the world is paused (play time does not advance then), `visibleMs` is page-visible wall time,
 * and `inspectOpen.kind` is the inspect target kind.
 */
export interface TutorialFacts {
  /** Event counter: every stroke, toggle and speed intent takes the next number. */
  seq: number;
  tick: number;
  paused: boolean;
  speed: 1 | 3 | 10;
  /** Page-visible real ms since load, paused or not (the tutorial's stuck timers). */
  visibleMs: number;
  /** Page-visible and not paused ms since load (hint timers). */
  playMs: number;
  /** True while the app still has an automatic camera framing to apply (a phone's first view). */
  cameraFraming: boolean;
  camera: { cx: number; cy: number; zoom: number; viewWcm: number };
  tool: 'pan' | 'brush' | 'inspect' | 'blueprint' | 'predator';
  brushType: number;
  overlays: readonly number[];
  /** Pile stock by pile index (aggregate word 8 + i). */
  pileStock: readonly number[];
  entrances: readonly { x: number; y: number; colony: number }[];
  piles: readonly { x: number; y: number; r: number }[];
  strokes: readonly AckedStroke[];
  speedIntents: readonly SpeedIntent[];
  inspectOpen: { kind: 'entity' | 'pile' | 'zone' | 'cell' | 'ground' | 'room' | 'animal' } | null;
  savesPanelOpen: boolean;
  savedToasts: number;
  war: WarPanel | null;
  /** Positions (cm) of colony A ants flagged FIGHTING; empty when the client cannot tell. */
  fightPoints: readonly Point[];
  overlayToggles: readonly OverlayToggle[];
  /** The last pointer was touch, or the primary pointer is coarse. */
  touch: boolean;
}

export interface StepRuntime {
  startedTick: number;
  startedSeq: number;
  startedVisibleMs: number;
  startedPlayMs: number;
  /** Step-local memory (camera at start, tick of the first fight, ...). Steps may write to it. */
  memo: Record<string, number>;
  /** Memory shared by the steps of the chapter (berry stock at M3's end, tick time started). */
  chapter: Record<string, number>;
  shownStuck: readonly string[];
}

export interface StuckHint {
  /** The base key; the controller picks `<key>.touch` on touch when the catalog has it. */
  key: MessageKey;
  /** Coach mark or world pin for the hint (default: the step's anchor). */
  anchor?: Anchor;
  /** Offer "Show me" with this hint. */
  showMe?: boolean;
  /** Distinguishes hints that share a key (one per stroke): shown once per id. */
  id?: string;
}

export type GhostId = 'trail' | 'noEntry' | 'speed' | 'alarm';

export interface StepDef {
  id: StepId;
  chapter: ChapterId;
  title: MessageKey;
  goal: MessageKey;
  done?: MessageKey;
  back: boolean;
  /** True when Back must not be offered right now (time already started, a stroke counted). */
  blockBack?(f: TutorialFacts, s: StepRuntime): boolean;
  /** `Next` button completes the step (M1, D1). */
  manual?: boolean;
  /** Ghost animation of "Show me". */
  showMe?: GhostId;
  /** Coach mark while the step is active. */
  anchor?: Anchor;
  /** Pure given the facts and the runtime memo (which it may update). */
  success(f: TutorialFacts, s: StepRuntime): boolean;
  /** Pure: which stuck hint to show now, if any. The controller shows each key once. */
  stuck(f: TutorialFacts, s: StepRuntime): StuckHint | null;
  /** Optional override of the card text (a "watch" sub-state). */
  text?(f: TutorialFacts, s: StepRuntime): MessageKey | null;
  /** Optional: replace the done text (M6 without speed). */
  doneText?(f: TutorialFacts, s: StepRuntime): MessageKey | null;
  /** Called once when the step becomes active (the controller fills `s` first). */
  onStart?(f: TutorialFacts, s: StepRuntime): void;
  /** Progress line (M6 loads). */
  progress?(f: TutorialFacts, s: StepRuntime): { key: MessageKey; n: number } | null;
}

export interface ChapterDef {
  id: ChapterId;
  scenario: 'tutorial-meadow' | 'tutorial-duel';
  seed: number;
  steps: readonly StepDef[];
}
