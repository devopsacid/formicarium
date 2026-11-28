import { PU_PER_CM, type IntentPayload } from '@formicarium/protocol';
import { describe, expect, it } from 'vitest';
import { validateIntentPayload } from './intent-validate.ts';

const world = { widthPu: 1000 * PU_PER_CM, heightPu: 800 * PU_PER_CM };
const brush = (patch: Record<string, unknown> = {}): IntentPayload =>
  ({
    kind: 'brush',
    pheromone: 0,
    colony: 0,
    layer: 0,
    strength: 128,
    radiusCells: 4,
    points: Int32Array.of(100 * PU_PER_CM, 100 * PU_PER_CM, 200 * PU_PER_CM, 120 * PU_PER_CM),
    ...patch,
  }) as IntentPayload;
const reason = (p: unknown): string | null => validateIntentPayload(p, world);

describe('validateIntentPayload', () => {
  it('accepts well-formed intents of every kind', () => {
    expect(reason(brush())).toBeNull();
    expect(reason({ kind: 'speed', level: 10 })).toBeNull();
    expect(reason({ kind: 'pause', paused: false })).toBeNull();
    expect(reason({ kind: 'focus', layer: 0, cx0: 0, cy0: 0, cx1: 7, cy1: 6 })).toBeNull();
  });

  it('rejects a brush strength outside 1..255 or not an integer (the replay divergence case)', () => {
    for (const strength of [0, 256, 300, -1, 1.5, Number.NaN, '9']) {
      expect(reason(brush({ strength })), String(strength)).toMatch(/strength/);
    }
  });

  it('rejects a brush radius outside 1..16 or not an integer', () => {
    for (const radiusCells of [0, 17, 2.5]) {
      expect(reason(brush({ radiusCells }))).toMatch(/radius/);
    }
  });

  it('rejects malformed point lists', () => {
    expect(reason(brush({ points: new Int32Array(0) }))).toMatch(/points/);
    expect(reason(brush({ points: new Int32Array(3) }))).toMatch(/points/);
    expect(reason(brush({ points: new Int32Array(514) }))).toMatch(/points/);
    expect(reason(brush({ points: [1, 2] }))).toMatch(/Int32Array/);
    expect(reason(brush({ points: new Int32Array(512) }))).toBeNull();
  });

  it('rejects points outside the world but allows a brush radius of overhang', () => {
    const far = Int32Array.of(2 ** 31 - 1, 0);
    expect(reason(brush({ points: far }))).toMatch(/outside/);
    const edge = Int32Array.of(-4 * 2 * PU_PER_CM, 0); // radius 4 cells = 8 cm
    expect(reason(brush({ points: edge }))).toBeNull();
    expect(reason(brush({ points: Int32Array.of(-4 * 2 * PU_PER_CM - 1, 0) }))).toMatch(/outside/);
  });

  it('rejects unknown pheromone, colony and layer ids', () => {
    expect(reason(brush({ pheromone: 99 }))).toMatch(/pheromone/);
    expect(reason(brush({ colony: -1 }))).toMatch(/colony/);
    expect(reason(brush({ layer: 1.5 }))).toMatch(/layer/);
  });

  it('rejects a focus rectangle outside the world or inverted', () => {
    expect(reason({ kind: 'focus', layer: 0, cx0: 0, cy0: 0, cx1: 8, cy1: 0 })).toMatch(/focus/);
    expect(reason({ kind: 'focus', layer: 0, cx0: -1, cy0: 0, cx1: 1, cy1: 0 })).toMatch(/focus/);
    expect(reason({ kind: 'focus', layer: 0, cx0: 3, cy0: 0, cx1: 1, cy1: 0 })).toMatch(/inverted/);
  });

  it('rejects unknown kinds, bad speeds and non-objects', () => {
    expect(reason({ kind: 'speed', level: 7 })).toMatch(/speed/);
    expect(reason({ kind: 'pause', paused: 1 })).toMatch(/boolean/);
    expect(reason({ kind: 'nuke' })).toMatch(/kind/);
    expect(reason(null)).toMatch(/object/);
  });
});
