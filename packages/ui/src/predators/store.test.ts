import { describe, expect, it } from 'vitest';
import { initialHudState, parseNewWorld } from '../hud-store.ts';
import { worldChoices } from '../world/world-choices.ts';

describe('predator fields of the hud store', () => {
  it('start hidden, with the wolf spider picked and the draft switch on', () => {
    expect(initialHudState.predators).toBe('hidden');
    expect(initialHudState.predatorKind).toBe(1);
    expect(initialHudState.draftPredators).toBe(true);
    expect(initialHudState.predatorsOffered).toBe(false);
    expect(initialHudState.predatorTick).toBe(0);
  });
});

describe('parseNewWorld with the switch', () => {
  it('carries the switch when the world has one', () => {
    expect(parseNewWorld('env-garden', '5', '', false)).toEqual({
      scenario: 'env-garden',
      seed: 5,
      predators: false,
    });
    expect(parseNewWorld('env-garden', '5', '12', true)).toEqual({
      scenario: 'env-garden',
      seed: 5,
      antCount: 12,
      predators: true,
    });
  });
  it('leaves it out when the world has none (undefined)', () => {
    expect(parseNewWorld('trail-toy', '', '')).toEqual({ scenario: 'trail-toy', seed: 1 });
    expect(parseNewWorld('trail-toy', '', '', undefined)).toEqual({
      scenario: 'trail-toy',
      seed: 1,
    });
  });
});

describe('the switch in the world cards', () => {
  it('belongs to the four environments only', () => {
    const withSwitch = worldChoices(true, true, true, true)
      .filter((c) => c.predatorSwitch === true)
      .map((c) => c.id);
    expect(withSwitch).toEqual(['env-garden', 'env-forest', 'env-steppe', 'env-urban']);
  });
});
