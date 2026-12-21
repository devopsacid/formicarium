import {
  PHASE_COUNT,
  PheromoneType,
  type BridgeMode,
  type NestBuildPanel,
  type ReplayReport,
  type SpeedLevel,
} from '@formicarium/protocol';

import type { SkipNotice } from './time/skip-model.ts';
import type { QualityId, ViewMode } from './view3d/view3d-settings.ts';
import type { ChapterId, StepId, TutorialStatus } from './tutorial/types.ts';
import {
  initialFounding,
  type FoundingInput,
  type FoundingModel,
} from './founding/founding-state.ts';

export type ToolId = 'pan' | 'brush' | 'inspect' | 'blueprint' | 'predator';
/** Room colour of the nest view, one exclusive choice (the renderer's `RoomColourMode`). */
export type RoomColourChoice = 'departments' | 'temperature' | 'humidity' | 'co2' | 'none';
export const ROOM_COLOUR_CHOICES: readonly RoomColourChoice[] = [
  'departments',
  'temperature',
  'humidity',
  'co2',
  'none',
];
/** What the visible error panel is about. `unknownScenario` means nothing runs; `noWebgl` only means nothing is drawn (the sim, HUD and time bar keep working). */
export type ProblemKind = 'noWebgl' | 'unknownScenario' | 'worker' | 'render';
export interface Problem {
  kind: ProblemKind;
  /** The offending name or the error text, as the message needs it. */
  detail: string;
}
/** The run is not shown at all for these. */
export const FATAL_PROBLEMS: readonly ProblemKind[] = ['unknownScenario'];
/** Brush types: food trail and no entry (ADR-004 section 7), and alarm in a war (ADR-011). */
export type BrushType =
  typeof PheromoneType.FoodTrail | typeof PheromoneType.NoEntry | typeof PheromoneType.Alarm;
/** Overlay types the toggles control, in key order 1, 2, 3. */
export const OVERLAY_TYPES = [
  PheromoneType.FoodTrail,
  PheromoneType.Home,
  PheromoneType.NoEntry,
] as const;
/** In a war the Alarm overlay joins them, key 4. */
export const WAR_OVERLAY_TYPES = [...OVERLAY_TYPES, PheromoneType.Alarm] as const;

export interface HudState {
  bridge: BridgeMode | null;
  tick: number;
  tickMs: number;
  entities: number;
  fps: number;
  lagTicks: number;
  /** Cumulative publishes skipped because no buffer was free (aggregate 203). */
  skipped: number;
  speed: SpeedLevel;
  paused: boolean;
  /** A skip to the next event runs (protocol 8) and the tick it began at (for the elapsed time). */
  skipping: boolean;
  skipFromTick: number;
  /** Why the last skip stopped, shown for a few seconds; null when there is nothing to say. */
  skipNotice: SkipNotice | null;
  error: string | null;
  tool: ToolId;
  brushType: BrushType;
  /** Field cells, 1..16. */
  brushRadius: number;
  /** 1..255. */
  brushStrength: number;
  /** Pheromone types whose overlay is on. */
  overlays: number[];
  toolsOpen: boolean;
  /** The developer panel's body is expanded (the panel itself is shown when `developerPanel`). */
  debugOpen: boolean;
  /** The developer panel (the former debug readout) is shown: `?debug=1` or the menu item. */
  developerPanel: boolean;
  /** The top bar's "..." menu is open. */
  menuOpen: boolean;
  /** The World dialog (scenario, seed, ants) is open. */
  worldOpen: boolean;
  /** The help and keyboard shortcuts dialog is open. */
  helpOpen: boolean;
  /** The Layers sheet of the phone layout (overlay toggles, colony switch, nest layers) is open. */
  layersOpen: boolean;
  /** UI scale in percent (80, 100, 125 or 150), applied by the app as `--ui-scale`. */
  uiScale: number;
  /** The view shown: 2D (default) or the three.js 3D view (ADR-012 section 4.1). */
  view: ViewMode;
  /** The 3D chunk: `ready` (or not asked for yet), `loading`, or `unavailable` (no WebGL2, `?webgl=0`). */
  view3d: 'ready' | 'loading' | 'unavailable';
  /** The 3D quality preset (low on a coarse pointer unless the player raised it). */
  quality: QualityId;
  /** Intents the worker has acknowledged (stroke feedback). */
  acks: number;
  /** Ants carrying food, food delivered and remaining (units), active field chunks. */
  carrying: number;
  delivered: number;
  remaining: number;
  chunks: number;
  /** Last checkpoint of the live run: tick (-1 = none yet) and the 16-digit state hash. */
  checkpointTick: number;
  checkpointHash: string;
  /** Smoothed microseconds per tick phase. */
  phaseUs: number[];
  /** A visible error panel (the raw `error` stays in the Debug panel). */
  problem: Problem | null;
  /** First-run introduction card. */
  introOpen: boolean;
  /** A "New world" waiting for the user to confirm discarding the run. */
  confirmNew: NewWorldChoice | null;
  /** Camera zoom in px per cm (scale bar). */
  zoom: number;
  /** Layer of the colony's nest (null: no nest view, as in the toy scenarios) and the layer shown. */
  nestLayer: number | null;
  viewLayer: number;
  /** Nest-building aggregates (words 448..470) of the player colony; null before the first update. */
  nestBuild: NestBuildPanel | null;
  /** Soil of the nest has arrived (protocol 5): the blueprint tool, the room colour and cell inspect need it. */
  soilReady: boolean;
  roomColour: RoomColourChoice;
  /** Work marks (nest-detail-view 3.2): badges on, the isolated task (a `TaskId`), live counts per task, crowd rule. */
  workMarks: boolean;
  workIsolate: number | null;
  workCounts: readonly number[];
  workReduced: boolean;
  /** Founding story: the model and the facts it reads (aggregates, living model, nest in the world). */
  founding: FoundingModel;
  foundingInput: FoundingInput;
  /** A war runs (layout 5 `WAR_STATE` is not 0): the Alarm overlay and brush, the colony switch. */
  warActive: boolean;
  /** The war is watched, not played: no brush. */
  warObserver: boolean;
  /** The menu offers the war scenarios (the real sim has them). */
  warScenarios: boolean;
  /** The menu offers the living colony (`m1-colony`). */
  livingScenarios: boolean;
  /** The menu offers the founding runs (`m2-founding`, `m2-nest`). */
  nestScenarios: boolean;
  /** Offer the four environments (`env-*`, ADR-012) in the World dialog. */
  envScenarios: boolean;
  /**
   * Predators of the run (ADR-015): `hidden` = this world has no switch (no tool), `off` = it has
   * one and the run's flag is off (the tool is shown disabled with the reason), `on` = the run
   * has predators (`ready.predators`).
   */
  predators: 'hidden' | 'off' | 'on';
  /** The player pressed the disabled Predator tool: its reason is shown. */
  predatorReasonOpen: boolean;
  /** The kind the Predator tool lets loose (`AnimalKind`, 1..4). */
  predatorKind: number;
  /** Sim tick of the newest status, for the day and night the bird button depends on. */
  predatorTick: number;
  /** Night fraction of the biome (`light.nightFraction`) the bird rule reads. */
  predatorNightFraction: number;
  /** This build can run predators: the World dialog shows the switch for the worlds that have one. */
  predatorsOffered: boolean;
  /** The switch of the World dialog (the draft of the next world). */
  draftPredators: boolean;
  /** The running world, as chosen by the URL. */
  scenario: string;
  seed: number;
  /** Form drafts of the "New world" control; the ant count is text so that blank = default. */
  draftScenario: string;
  draftSeed: string;
  draftAnts: string;
  /** Tutorial (docs/design/tutorial-and-hints.md): the stored status, for the World menu and the hints. */
  tutorialStatus: TutorialStatus;
  /** The tutorial tracker is open: autosave rests, tips stay quiet. */
  tutorialActive: boolean;
  /** The tips switch (Tools panel). */
  tipsOn: boolean;
  /** `replay`: the page replays a log headless instead of showing the world. */
  mode: 'sim' | 'replay';
  replay: ReplayReport | null;
}

export const initialHudState: HudState = {
  bridge: null,
  tick: 0,
  tickMs: 0,
  entities: 0,
  fps: 0,
  lagTicks: 0,
  skipped: 0,
  speed: 1,
  paused: false,
  skipping: false,
  skipFromTick: 0,
  skipNotice: null,
  error: null,
  tool: 'pan',
  brushType: PheromoneType.FoodTrail,
  // A default stroke must read at the whole-world zoom: 12 cm wide, 200 of 255 strong.
  brushRadius: 6,
  brushStrength: 200,
  overlays: [PheromoneType.FoodTrail, PheromoneType.Home, PheromoneType.NoEntry],
  toolsOpen: true,
  debugOpen: false,
  developerPanel: false,
  menuOpen: false,
  worldOpen: false,
  helpOpen: false,
  layersOpen: false,
  uiScale: 100,
  view: '2d',
  view3d: 'ready',
  quality: 'medium',
  acks: 0,
  carrying: 0,
  delivered: 0,
  remaining: 0,
  chunks: 0,
  checkpointTick: -1,
  checkpointHash: '',
  phaseUs: new Array<number>(PHASE_COUNT).fill(0),
  problem: null,
  introOpen: false,
  confirmNew: null,
  zoom: 1,
  nestLayer: null,
  viewLayer: 0,
  nestBuild: null,
  soilReady: false,
  roomColour: 'departments',
  workMarks: false,
  workIsolate: null,
  workCounts: [0, 0, 0, 0, 0, 0, 0, 0, 0],
  workReduced: false,
  founding: initialFounding,
  foundingInput: { panel: null, living: false, nestAvailable: false },
  warActive: false,
  warObserver: false,
  warScenarios: false,
  livingScenarios: false,
  nestScenarios: false,
  envScenarios: false,
  predators: 'hidden',
  predatorReasonOpen: false,
  predatorKind: 1,
  predatorTick: 0,
  predatorNightFraction: 0.49,
  predatorsOffered: false,
  draftPredators: true,
  scenario: 'env-garden',
  seed: 1,
  draftScenario: 'env-garden',
  draftSeed: '1',
  draftAnts: '',
  tutorialStatus: 'never',
  tutorialActive: false,
  tipsOn: true,
  mode: 'sim',
  replay: null,
};

export interface HudStore {
  get(): HudState;
  set(patch: Partial<HudState>): void;
  subscribe(listener: (state: HudState) => void): () => void;
}

/** Tiny observable; the page updates it at most a few times per second. */
export function createHudStore(initial: HudState = initialHudState): HudStore {
  let state = initial;
  const listeners = new Set<(s: HudState) => void>();
  return {
    get: () => state,
    set(patch) {
      state = { ...state, ...patch };
      for (const l of [...listeners]) l(state);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** Shortcut keys: 1-3 toggle overlays (4 the alarm overlay of a war), B brush, V pan tool, I inspect tool, P blueprint tool (nest view), C colony panel, N nest or surface view, 0 or Home reset the view. Null if the key is not bound. */
export type ShortcutAction =
  | { kind: 'overlay'; type: number }
  | { kind: 'tool'; tool: ToolId }
  | { kind: 'view' }
  | { kind: 'colony' }
  | { kind: 'nest' }
  | { kind: 'work' }
  | { kind: 'skip' };

export function shortcutFor(key: string): ShortcutAction | null {
  if (key === '0' || key === 'Home') return { kind: 'view' };
  const i = '1234'.indexOf(key);
  if (key.length === 1 && i >= 0) return { kind: 'overlay', type: WAR_OVERLAY_TYPES[i] as number };
  if (key === 'b' || key === 'B') return { kind: 'tool', tool: 'brush' };
  if (key === 'v' || key === 'V') return { kind: 'tool', tool: 'pan' };
  if (key === 'i' || key === 'I') return { kind: 'tool', tool: 'inspect' };
  if (key === 'p' || key === 'P') return { kind: 'tool', tool: 'blueprint' };
  if (key === 'c' || key === 'C') return { kind: 'colony' };
  if (key === 'n' || key === 'N') return { kind: 'nest' };
  if (key === 'm' || key === 'M') return { kind: 'work' };
  if (key === 'k' || key === 'K') return { kind: 'skip' };
  return null;
}

export function toggleOverlay(overlays: readonly number[], type: number): number[] {
  return overlays.includes(type) ? overlays.filter((t) => t !== type) : [...overlays, type].sort();
}

/** Largest ant count the "New world" control accepts. */
export const MAX_NEW_WORLD_ANTS = 20_000;

export interface NewWorldChoice {
  scenario: string;
  seed: number;
  /** Start a tutorial chapter in the new world. */
  tutorial?: { chapter: ChapterId; step: StepId };
  /** Undefined = the scenario's own ant count. */
  antCount?: number;
  /** The Predators switch; only for a world that has one. */
  predators?: boolean;
}

/** Parse the "New world" drafts; null if the seed or the ant count is not valid. */
export function parseNewWorld(
  scenario: string,
  seed: string,
  ants: string,
  predators?: boolean,
): NewWorldChoice | null {
  const s = seed.trim() === '' ? '1' : seed.trim();
  if (!/^\d{1,10}$/.test(s) || Number(s) >= 2 ** 32) return null;
  const extra = predators === undefined ? {} : { predators };
  const a = ants.trim();
  if (a === '') return { scenario, seed: Number(s), ...extra };
  if (!/^\d{1,6}$/.test(a)) return null;
  const n = Number(a);
  if (n < 1 || n > MAX_NEW_WORLD_ANTS) return null;
  return { scenario, seed: Number(s), antCount: n, ...extra };
}

/** Two Int32 aggregate words (hash A, B) as the 16-digit hash the log and `fm` print. */
export function formatHash(a: number, b: number): string {
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}

/** A run younger than this (ticks; one minute of world time) is thrown away without asking. */
export const NEW_WORLD_CONFIRM_TICKS = 600;

export function needsNewWorldConfirm(tick: number): boolean {
  return tick >= NEW_WORLD_CONFIRM_TICKS;
}

const INTRO_KEY = 'formicarium.intro.dismissed.v1';

/** The part of `Storage` the intro card uses; `localStorage` may be missing or throw. */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** True if the intro card was dismissed before. Storage that is unavailable counts as "not yet". */
export function introDismissed(storage: () => KeyValueStore | null): boolean {
  try {
    return storage()?.getItem(INTRO_KEY) === '1';
  } catch {
    return false;
  }
}

/** Remember the dismissal; silently does nothing when storage is unavailable or full. */
export function rememberIntroDismissed(storage: () => KeyValueStore | null): void {
  try {
    storage()?.setItem(INTRO_KEY, '1');
  } catch {
    // private mode, storage disabled or quota: the card simply shows again next visit
  }
}
