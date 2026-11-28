import { describe, expect, it } from 'vitest';
import {
  ENTITY_LAYOUT_VERSION,
  INPUT_LOG_VERSION,
  PACKAGE_NAME,
  PROTOCOL_VERSION,
  PheromoneType,
  SNAPSHOT_LAYOUT_VERSION,
} from './index.ts';

describe('@formicarium/protocol', () => {
  it('exports names and versions', () => {
    expect(PACKAGE_NAME).toBe('@formicarium/protocol');
    expect([
      PROTOCOL_VERSION,
      SNAPSHOT_LAYOUT_VERSION,
      INPUT_LOG_VERSION,
      ENTITY_LAYOUT_VERSION,
    ]).toEqual([2, 1, 1, 1]);
  });
  it('fixes pheromone ids', () => {
    expect(PheromoneType.FoodTrail).toBe(0);
    expect(PheromoneType.Home).toBe(1);
    expect(PheromoneType.NoEntry).toBe(4);
    expect(PheromoneType.Territory).toBe(8);
  });
});
