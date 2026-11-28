import {
  PHASE_COUNT,
  PheromoneType,
  type BridgeMode,
  type ReplayReport,
  type SpeedLevel,
} from '@formicarium/protocol';

export type ToolId = 'pan' | 'brush';
/** Brush types available in M0 (ADR-004 section 7). */
export type BrushType = typeof PheromoneType.FoodTrail | typeof PheromoneType.NoEntry;
/** Overlay types the toggles control, in key order 1, 2, 3. */
export const OVERLAY_TYPES = [
  PheromoneType.FoodTrail,
  PheromoneType.Home,
  PheromoneType.NoEntry,
] as const;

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
  debugOpen: boolean;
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
  /** The running world, as chosen by the URL. */
  scenario: string;
  seed: number;
  /** Form drafts of the "New world" control; the ant count is text so that blank = default. */
  draftScenario: string;
  draftSeed: string;
  draftAnts: string;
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
  error: null,
  tool: 'pan',
  brushType: PheromoneType.FoodTrail,
  brushRadius: 4,
  brushStrength: 128,
  overlays: [PheromoneType.FoodTrail, PheromoneType.Home, PheromoneType.NoEntry],
  toolsOpen: true,
  debugOpen: false,
  acks: 0,
  carrying: 0,
  delivered: 0,
  remaining: 0,
  chunks: 0,
  checkpointTick: -1,
  checkpointHash: '',
  phaseUs: new Array<number>(PHASE_COUNT).fill(0),
  scenario: 'trail-toy',
  seed: 1,
  draftScenario: 'trail-toy',
  draftSeed: '1',
  draftAnts: '',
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

/** Shortcut keys: 1-3 toggle overlays, B brush, V pan tool. Null if the key is not bound. */
export function shortcutFor(
  key: string,
): { kind: 'overlay'; type: number } | { kind: 'tool'; tool: ToolId } | null {
  const i = '123'.indexOf(key);
  if (key.length === 1 && i >= 0) return { kind: 'overlay', type: OVERLAY_TYPES[i] as number };
  if (key === 'b' || key === 'B') return { kind: 'tool', tool: 'brush' };
  if (key === 'v' || key === 'V') return { kind: 'tool', tool: 'pan' };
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
  /** Undefined = the scenario's own ant count. */
  antCount?: number;
}

/** Parse the "New world" drafts; null if the seed or the ant count is not valid. */
export function parseNewWorld(scenario: string, seed: string, ants: string): NewWorldChoice | null {
  const s = seed.trim() === '' ? '1' : seed.trim();
  if (!/^\d{1,10}$/.test(s) || Number(s) >= 2 ** 32) return null;
  const a = ants.trim();
  if (a === '') return { scenario, seed: Number(s) };
  if (!/^\d{1,6}$/.test(a)) return null;
  const n = Number(a);
  if (n < 1 || n > MAX_NEW_WORLD_ANTS) return null;
  return { scenario, seed: Number(s), antCount: n };
}

/** Two Int32 aggregate words (hash A, B) as the 16-digit hash the log and `fm` print. */
export function formatHash(a: number, b: number): string {
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}
