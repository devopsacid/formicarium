import {
  Nutrient,
  buildSnapshotV2Slot,
  buildSnapshotV2World,
  createSlotViewsV2,
  decodeWorldObjects,
  fixtureColonyPanel,
  FIXTURE_CAPACITY,
  FIXTURE_TICK_A,
} from '@formicarium/protocol';
import { describe, expect, it } from 'vitest';
import { buildColonyPanelData } from './colony-panel.ts';

const agg = (): Int32Array =>
  createSlotViewsV2(buildSnapshotV2Slot(0), 0, FIXTURE_CAPACITY).aggregates;

describe('buildColonyPanelData', () => {
  it('carries the fixture numbers into the typed panel', () => {
    const data = buildColonyPanelData(
      agg(),
      FIXTURE_TICK_A,
      decodeWorldObjects(buildSnapshotV2World()),
    );
    const f = fixtureColonyPanel();
    expect(data.tick).toBe(FIXTURE_TICK_A);
    expect(data.living).toBe(true);
    expect(data.panel.workers).toBe(f.workers);
    expect(data.panel.storeSugarUg).toBe(f.storeSugarUg);
    expect(data.panel.targetPreyUg).toBe(f.targetPreyUg);
    expect(data.panel.queen.layRatePerGameDay).toBe(f.queen?.layRatePerGameDay);
    expect(data.panel.taskCount).toEqual(f.taskCount);
    expect(data.panel.prevDay).toEqual(f.prevDay);
  });

  it('lists piles with nutrient, stock and capacity, and the nests', () => {
    const data = buildColonyPanelData(agg(), 1, decodeWorldObjects(buildSnapshotV2World()));
    expect(data.piles.map((p) => p.nutrient)).toEqual([Nutrient.SUGAR, Nutrient.PREY]);
    expect(data.piles[0]).toMatchObject({ stockUg: 5200, capUg: 8000, xCm: 200, yCm: 60 });
    expect(data.piles[1]).toMatchObject({ stockUg: 3000, capUg: 3000 });
    expect(data.nests).toHaveLength(1);
    expect(data.nests[0]?.layer).toBe(2);
  });

  it('is not living for a toy run (panel words are zero) and tolerates a missing world', () => {
    const data = buildColonyPanelData(new Int32Array(256), 5, null);
    expect(data.living).toBe(false);
    expect(data.piles).toEqual([]);
    expect(data.nests).toEqual([]);
    expect(data.panel.workers).toBe(0);
  });

  it('copies: later changes to the aggregates do not alter the data', () => {
    const a = agg();
    const data = buildColonyPanelData(a, 1, null);
    const workers = data.panel.workers;
    a.fill(0);
    expect(data.panel.workers).toBe(workers);
    expect(data.panel.taskCount.length).toBe(8);
  });
});
