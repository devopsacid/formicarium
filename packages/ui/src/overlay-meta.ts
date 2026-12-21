import { PheromoneType } from '@formicarium/protocol';
import type { MessageKey } from './i18n/index.ts';
import type { BrushType } from './hud-store.ts';

export const OVERLAY_LABEL: Record<number, MessageKey> = {
  [PheromoneType.FoodTrail]: 'overlay.food',
  [PheromoneType.Home]: 'overlay.home',
  [PheromoneType.NoEntry]: 'overlay.noEntry',
  [PheromoneType.Alarm]: 'overlay.alarm',
};
export const OVERLAY_DESC: Record<number, MessageKey> = {
  [PheromoneType.FoodTrail]: 'overlay.food.desc',
  [PheromoneType.Home]: 'overlay.home.desc',
  [PheromoneType.NoEntry]: 'overlay.noEntry.desc',
  [PheromoneType.Alarm]: 'overlay.alarm.desc',
};
export const OVERLAY_VAR: Record<number, string> = {
  [PheromoneType.FoodTrail]: 'var(--ph-food)',
  [PheromoneType.Home]: 'var(--ph-home)',
  [PheromoneType.NoEntry]: 'var(--ph-noentry)',
  [PheromoneType.Alarm]: 'var(--ph-alarm)',
};
/** In a war the Home field is drawn as the territory of the colony being viewed. */
export const WAR_OVERLAY_LABEL: Record<number, MessageKey> = {
  [PheromoneType.Home]: 'overlay.territory',
};
export const WAR_OVERLAY_DESC: Record<number, MessageKey> = {
  [PheromoneType.Home]: 'overlay.territory.desc',
};
export const BRUSH_TYPES: readonly { type: BrushType; key: MessageKey; id: string }[] = [
  { type: PheromoneType.FoodTrail, key: 'brush.food', id: 'food' },
  { type: PheromoneType.NoEntry, key: 'brush.noEntry', id: 'noentry' },
  { type: PheromoneType.Alarm, key: 'brush.alarm', id: 'alarm' },
];

/** Label key of an overlay; in a war the Home field is shown as the viewed colony's territory. */
export const overlayLabelKey = (type: number, war: boolean): MessageKey =>
  (war ? WAR_OVERLAY_LABEL[type] : undefined) ?? (OVERLAY_LABEL[type] as MessageKey);
export const overlayDescKey = (type: number, war: boolean): MessageKey =>
  (war ? WAR_OVERLAY_DESC[type] : undefined) ?? (OVERLAY_DESC[type] as MessageKey);

/**
 * A second line of an overlay's description (ADR-015 addendum C): while the run has predators the
 * No entry field also holds the patches kills leave behind, and the legend says so.
 */
export const overlayExtraKey = (
  type: number,
  predators: 'hidden' | 'off' | 'on',
): MessageKey | null =>
  type === PheromoneType.NoEntry && predators === 'on' ? 'overlay.noEntry.predator' : null;
