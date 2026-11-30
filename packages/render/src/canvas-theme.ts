import { PheromoneType } from '@formicarium/protocol';
import { COLONY_STYLES } from './colony-palette.ts';
import { PHEROMONE_COLORS } from './field-colors.ts';
import { COLORS, PALETTES, type CanvasTheme } from './tokens.ts';

let current: CanvasTheme = 'dark';

export function currentCanvasTheme(): CanvasTheme {
  return current;
}

/**
 * Make `theme` the live palette: `COLORS`, `PHEROMONE_COLORS` and the colony tints are rewritten
 * in place. The renderer's `setTheme` calls this and then redraws what it cached (textures,
 * ground, overlay chunks). Sim state is never touched, so a switch is not a sim event.
 */
export function applyCanvasTheme(theme: CanvasTheme): void {
  const p = PALETTES[theme] ?? PALETTES.dark;
  current = PALETTES[theme] === undefined ? 'dark' : theme;
  Object.assign(COLORS, p);
  PHEROMONE_COLORS[PheromoneType.FoodTrail] = p.phFood;
  PHEROMONE_COLORS[PheromoneType.Home] = p.phHome;
  PHEROMONE_COLORS[PheromoneType.NoEntry] = p.phNoEntry;
  PHEROMONE_COLORS[PheromoneType.Alarm] = p.phAlarm;
  const tints = [p.colonyA, p.colonyB, p.colonyC, p.colonyD];
  COLONY_STYLES.forEach((s, i) => {
    s.tint = tints[i] as number;
  });
}
