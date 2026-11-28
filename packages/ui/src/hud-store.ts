import { PheromoneType, type BridgeMode, type SpeedLevel } from '@formicarium/protocol';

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
