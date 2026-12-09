import { describe, expect, it } from 'vitest';
import {
  DATA_BUNDLE_BYTES,
  SCENARIOS,
  TUNING,
  UNIT_SUFFIXES,
  getScenario,
  validateScenario,
  validateTuning,
} from './index.ts';

/** All numeric leaves of an object with their key names. */
function numericKeys(o: unknown, out: string[] = []): string[] {
  if (Array.isArray(o)) o.forEach((v) => numericKeys(v, out));
  else if (o !== null && typeof o === 'object') {
    for (const [k, v] of Object.entries(o)) {
      if (typeof v === 'number') out.push(k);
      else numericKeys(v, out);
    }
  }
  return out;
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

describe('tuning data', () => {
  it('validates as shipped', () => {
    expect(() => validateTuning(clone(TUNING))).not.toThrow();
  });

  it('every numeric key carries a unit suffix', () => {
    const bad = numericKeys(TUNING).filter((k) => !UNIT_SUFFIXES.some((s) => k.endsWith(s)));
    expect(bad).toEqual([]);
  });

  it('matches the spec half-lives: food 240 s, home 20 min, no-entry 3 min', () => {
    expect(TUNING.fields.types.foodTrail.halfLifeS).toBe(240);
    expect(TUNING.fields.types.home.halfLifeS).toBe(1200);
    expect(TUNING.fields.types.noEntry.halfLifeS).toBe(180);
  });

  it('walker steer cadence is an integer from 1 to 5 ticks (the sqrtDt table has 6 entries)', () => {
    expect(TUNING.ant.walkerSteerCadenceTicks).toBe(2);
    for (const bad of [0, 6, 1.5, -1]) {
      const t = clone(TUNING);
      t.ant.walkerSteerCadenceTicks = bad;
      expect(() => validateTuning(t)).toThrow(/walkerSteerCadenceTicks/);
    }
    for (const ok of [1, 2, 5]) {
      const t = clone(TUNING);
      t.ant.walkerSteerCadenceTicks = ok;
      expect(() => validateTuning(t)).not.toThrow();
    }
  });

  it('rejects bad values with the offending path', () => {
    const t = clone(TUNING);
    t.fields.types.foodTrail.diffusionD = 0.3;
    expect(() => validateTuning(t)).toThrow(/fields\.types\.foodTrail\.diffusionD/);
    const u = clone(TUNING);
    u.fields.chunkCap = 0;
    expect(() => validateTuning(u)).toThrow(/chunkCap/);
    const v = clone(TUNING) as unknown as { ant: Record<string, unknown> };
    delete v.ant['speedCmS'];
    expect(() => validateTuning(v)).toThrow(/ant\.speedCmS/);
    const w = clone(TUNING);
    w.ant.followDetectUnits = 0.1234567890123456;
    expect(() => validateTuning(w)).toThrow(/significant/);
  });
});

describe('scenarios', () => {
  it('ships trail-toy, two-sources layouts and bench-20k', () => {
    for (const id of ['trail-toy', 'two-sources', 'bench-20k']) {
      expect(getScenario(id).id).toBe(id);
    }
    expect(getScenario('trail-toy').worldWidthCm).toBe(1000);
    expect(getScenario('trail-toy').worldHeightCm).toBe(1000);
    expect(getScenario('trail-toy').foodPiles.length).toBeGreaterThanOrEqual(3);
    expect(getScenario('bench-20k').antCount).toBe(20_000);
  });

  it('has gated layouts at ratios 1.5 and up, a reported 1.2 layout and an equal-distance control', () => {
    const layouts = SCENARIOS.filter((s) => s.emergence?.group === 'two-sources');
    expect(layouts.length).toBe(5);
    const roles = layouts.map((s) => s.emergence!.role ?? 'gate');
    expect(roles.filter((r) => r === 'gate')).toHaveLength(3);
    expect(roles.filter((r) => r === 'reported')).toHaveLength(1);
    expect(roles.filter((r) => r === 'equal')).toHaveLength(1);
    for (const s of layouts) {
      expect(s.foodPiles).toHaveLength(2);
      expect(s.entrances).toHaveLength(1);
      const [a, b] = s.foodPiles;
      expect(a?.amountUnits).toBe(b?.amountUnits);
      const e = s.entrances[0]!;
      const d = (p: { xCm: number; yCm: number }) => Math.hypot(p.xCm - e.xCm, p.yCm - e.yCm);
      const near = s.foodPiles[s.emergence!.nearPile]!;
      const far = s.foodPiles[1 - s.emergence!.nearPile]!;
      const ratio = d(far) / d(near);
      const role = s.emergence!.role ?? 'gate';
      if (role === 'gate') expect(ratio).toBeGreaterThanOrEqual(1.45);
      if (role === 'reported') expect(ratio).toBeCloseTo(1.2, 1);
      if (role === 'equal') expect(ratio).toBeCloseTo(1, 5);
    }
  });

  it('rejects an unknown emergence role', () => {
    const s = clone(getScenario('two-sources'));
    s.emergence!.role = 'nope' as 'gate';
    expect(() => validateScenario(s)).toThrow(/emergence.role/);
  });

  it('every shipped scenario validates and fits its world', () => {
    for (const s of SCENARIOS) {
      expect(() => validateScenario(clone(s))).not.toThrow();
    }
  });

  it('rejects out-of-world piles, too many piles and unknown scenarios', () => {
    const s = clone(getScenario('trail-toy'));
    s.foodPiles[0]!.xCm = 5000;
    expect(() => validateScenario(s)).toThrow(/foodPiles\[0\]/);
    const many = clone(getScenario('trail-toy'));
    many.foodPiles = Array.from({ length: 65 }, () => clone(many.foodPiles[0]!));
    expect(() => validateScenario(many)).toThrow(/64/);
    expect(() => getScenario('nope')).toThrow(/nope/);
  });

  it('numeric scenario keys carry unit suffixes', () => {
    const bad = numericKeys(SCENARIOS).filter(
      (k) => !UNIT_SUFFIXES.some((s) => k.endsWith(s)) && !['nearPile', 'colony'].includes(k),
    );
    expect(bad).toEqual([]);
  });
});

describe('data bundle bytes', () => {
  it('are stable and non-empty', () => {
    expect(DATA_BUNDLE_BYTES.length).toBeGreaterThan(500);
    expect(DATA_BUNDLE_BYTES[0]).toBe('{'.charCodeAt(0));
  });
});
