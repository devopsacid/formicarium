import {
  POLICY_MAX,
  POLICY_MIN,
  PU_PER_CM,
  PolicyKey,
  type IntentPayload,
} from '@formicarium/protocol';
import { describe, expect, it } from 'vitest';
import { validateIntent } from '@formicarium/sim';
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

  it('accepts a policy intent inside the protocol range of its key and nothing else', () => {
    const policy = (key: unknown, value: unknown, colony: unknown = 0) => ({
      kind: 'policy',
      colony,
      key,
      value,
    });
    expect(reason(policy(PolicyKey.FORAGE_BIAS, 100))).toBeNull();
    expect(reason(policy(PolicyKey.FORAGE_BIAS, -100))).toBeNull();
    expect(reason(policy(PolicyKey.CASTE_MAJOR_PCT, 0))).toBeNull();
    expect(reason(policy(PolicyKey.RISK, -37))).toBeNull();
    for (const key of [0, 1, 2, 3, 4, 5, 6]) {
      expect(reason(policy(key, POLICY_MAX[key] as number)), `max of ${key}`).toBeNull();
      expect(reason(policy(key, POLICY_MIN[key] as number)), `min of ${key}`).toBeNull();
      expect(reason(policy(key, (POLICY_MAX[key] as number) + 1)), `over ${key}`).toMatch(/policy/);
      expect(reason(policy(key, (POLICY_MIN[key] as number) - 1)), `under ${key}`).toMatch(
        /policy/,
      );
    }
    expect(reason(policy(PolicyKey.CASTE_MAJOR_PCT, -1))).toMatch(/policy/);
    expect(reason(policy(8, 0))).toMatch(/policy/);
    expect(reason(policy(-1, 0))).toMatch(/policy/);
    expect(reason(policy(0, 1.5))).toMatch(/policy/);
    expect(reason(policy(0, '5'))).toMatch(/policy/);
    expect(reason(policy(0, Number.NaN))).toMatch(/policy/);
    expect(reason(policy('0', 5))).toMatch(/policy/);
    expect(reason(policy(0, 5, 16))).toMatch(/policy/);
    expect(reason(policy(0, 5, -1))).toMatch(/policy/);
  });

  it('rejects unknown kinds, bad speeds and non-objects', () => {
    expect(reason({ kind: 'speed', level: 7 })).toMatch(/speed/);
    expect(reason({ kind: 'pause', paused: 1 })).toMatch(/boolean/);
    expect(reason({ kind: 'nuke' })).toMatch(/kind/);
    expect(reason(null)).toMatch(/object/);
  });
});

describe('blueprint and nestSite (protocol 5)', () => {
  const bp = (patch: Record<string, unknown> = {}): unknown => ({
    kind: 'blueprint',
    nest: 0,
    op: 0,
    tag: 2,
    x0: 70,
    y0: 40,
    x1: 80,
    y1: 48,
    ...patch,
  });
  it('accepts a rectangle inside the generic bounds', () => {
    expect(reason(bp())).toBeNull();
    expect(reason(bp({ y0: -32, y1: 8, op: 3 }))).toBeNull();
  });
  it('rejects a rectangle the log reader would refuse', () => {
    expect(reason(bp({ x1: 70 }))).not.toBeNull();
    expect(reason(bp({ x1: 200 }))).not.toBeNull(); // wider than 64
    expect(reason(bp({ nest: 16 }))).not.toBeNull();
    expect(reason(bp({ op: 5 }))).not.toBeNull();
    expect(reason(bp({ tag: 16 }))).not.toBeNull();
    expect(reason(bp({ x0: 1.5 }))).not.toBeNull();
    expect(reason(bp({ y0: -33 }))).not.toBeNull();
  });
  it('accepts a nest site inside the world only', () => {
    const site = (patch: Record<string, unknown> = {}): unknown => ({
      kind: 'nestSite',
      colony: 0,
      x: 100 * PU_PER_CM,
      y: 100 * PU_PER_CM,
      ...patch,
    });
    expect(reason(site())).toBeNull();
    expect(reason(site({ x: -1 }))).not.toBeNull();
    expect(reason(site({ y: world.heightPu + 1 }))).not.toBeNull();
    expect(reason(site({ colony: 99 }))).not.toBeNull();
    expect(reason(site({ x: 1.5 }))).not.toBeNull();
  });
});

describe('agreement with the sim', () => {
  it('never accepts what the sim refuses (stamped like the host does)', () => {
    const samples: IntentPayload[] = [
      brush(),
      brush({ strength: 300 }),
      brush({ strength: 0 }),
      brush({ radiusCells: 17 }),
      brush({ points: new Int32Array(3) }),
      brush({ points: Int32Array.of(2 ** 31 - 1, 0) }),
      brush({ pheromone: 99 }),
      brush({ colony: -1 }),
      { kind: 'speed', level: 10 },
      { kind: 'speed', level: 7 as 1 },
      { kind: 'pause', paused: true },
      { kind: 'focus', layer: 0, cx0: 0, cy0: 0, cx1: 7, cy1: 6 },
      { kind: 'focus', layer: 0, cx0: 3, cy0: 0, cx1: 1, cy1: 0 },
    ];
    const bounds = { ...world, colonyCount: 1 };
    for (const s of samples) {
      const mine = validateIntentPayload(s, world);
      const sims = validateIntent({ ...s, tick: 5, seq: 1 }, bounds);
      if (mine === null) expect(sims, JSON.stringify(s)).toBeNull();
    }
  });
});
