import { PheromoneType } from '@formicarium/protocol';
import { describe, expect, it } from 'vitest';
import { overlayExtraKey } from './overlay-meta.ts';

describe('overlayExtraKey', () => {
  it('adds the predator line to the No entry overlay only while the run has predators', () => {
    expect(overlayExtraKey(PheromoneType.NoEntry, 'on')).toBe('overlay.noEntry.predator');
    expect(overlayExtraKey(PheromoneType.NoEntry, 'off')).toBeNull();
    expect(overlayExtraKey(PheromoneType.NoEntry, 'hidden')).toBeNull();
    expect(overlayExtraKey(PheromoneType.FoodTrail, 'on')).toBeNull();
    expect(overlayExtraKey(PheromoneType.Home, 'on')).toBeNull();
  });
});
