import { describe, expect, it } from 'vitest';
import {
  ALL_SCENARIOS,
  BIBLIOGRAPHY,
  DATA_FILES,
  SCHEMAS,
  SPECIES,
  WAR,
  WAR_SCENARIOS,
  canonicalDataFor,
  getScenario,
  lintSchema,
  validateScenario,
  validateWar,
  type DataFiles,
  type ScenarioDef,
} from './index.ts';

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

const WAR_IDS = [
  'war-symmetric',
  'war-symmetric-watch',
  'war-outnumbered',
  'war-outnumbered-watch',
  'war-pavement',
  'war-pavement-watch',
  'war-duel',
  'war-arena-2to1',
  'war-bench-10k',
];

describe('war data (ADR-011 section 2)', () => {
  it('the war schema is inside the subset and titled', () => {
    expect(() => lintSchema(SCHEMAS.war)).not.toThrow();
    expect(SCHEMAS.war.title).toBe('War');
  });

  it('validates and has the three fixed profile ids', () => {
    expect(validateWar(clone(WAR), BIBLIOGRAPHY)).toBeTruthy();
    const ids = WAR.profiles.map((p) => [p.id, p.profileId]);
    expect(ids).toEqual([
      ['generic', 0],
      ['lasius_niger', 1],
      ['tetramorium_caespitum', 2],
    ]);
  });

  it('the alarm field is PheromoneType.Alarm (2)', () => {
    expect(WAR.alarm.field.typeId).toBe(2);
  });

  it('a profile with a species file equals that file (ADR-011 2.1)', () => {
    for (const p of WAR.profiles) {
      const sp = SPECIES.find((s) => s.id === p.species);
      if (sp === undefined) continue;
      expect(p.biteForceMn).toBe(sp.castes.worker.biteForceMn);
      expect(p.armourFraction).toBe(sp.castes.worker.armourFraction);
      expect(p.speedCmS).toBe(sp.castes.worker.speedCmS);
      expect(p.neutralGroundFraction).toBe(sp.aggression.neutralGroundFraction);
      expect(p.homeGroundFraction).toBe(sp.aggression.homeGroundFraction);
      expect(p.raidSizeRatio).toBe(sp.aggression.raidSizeRatio);
    }
  });

  it('the AI stroke is inside the player brush limits', () => {
    expect(WAR.ai.strokeStrengthQ8).toBeLessThanOrEqual(255);
    expect(WAR.ai.strokeRadiusCount).toBeLessThanOrEqual(16);
  });

  it('rejects an unknown key and a bad alarm type id', () => {
    const a = clone(WAR) as unknown as Record<string, unknown>;
    a['extra'] = 1;
    expect(() => validateWar(a, BIBLIOGRAPHY)).toThrow();
    const b = clone(WAR);
    b.alarm.field.typeId = 3;
    expect(() => validateWar(b, BIBLIOGRAPHY)).toThrow();
  });
});

describe('war scenarios', () => {
  it('ships exactly the ADR list and they are part of ALL_SCENARIOS', () => {
    expect(WAR_SCENARIOS.map((s) => s.id)).toEqual(WAR_IDS);
    for (const id of WAR_IDS) expect(ALL_SCENARIOS.some((s) => s.id === id)).toBe(true);
  });

  it.each(WAR_IDS)('%s: toy model, ants add up, capacity covers reinforcements', (id) => {
    const s = getScenario(id);
    const w = s.war;
    expect(w).toBeDefined();
    if (w === undefined) return;
    expect(s.colonyModel ?? 'toy').toBe('toy');
    expect(w.control).toHaveLength(s.colonyCount);
    expect(w.colonies).toHaveLength(s.colonyCount);
    expect(w.colonies.reduce((a, c) => a + c.ants, 0)).toBe(s.antCount);
    expect(s.capacityAnts).toBeGreaterThanOrEqual(
      s.antCount + WAR.economy.reinforceMaxCount * s.colonyCount,
    );
    expect(w.control.filter((c) => c === 'player').length).toBeLessThanOrEqual(1);
    for (let c = 0; c < s.colonyCount; c++)
      expect(s.entrances.some((e) => e.colony === c)).toBe(true);
    for (const col of w.colonies)
      expect(WAR.profiles.some((p) => p.id === col.profile)).toBe(true);
  });

  it('every -watch scenario equals its base except control, which is all AI', () => {
    for (const id of WAR_IDS.filter((x) => x.endsWith('-watch'))) {
      const watch = clone(getScenario(id)) as ScenarioDef;
      const base = clone(getScenario(id.slice(0, -'-watch'.length))) as ScenarioDef;
      expect(watch.war?.control.every((c) => c === 'ai')).toBe(true);
      expect(base.war?.control).toContain('player');
      watch.id = base.id;
      (watch.war as { control: string[] }).control = [...(base.war?.control ?? [])];
      expect(watch).toEqual(base);
    }
  });

  it('war-symmetric is point-symmetric about the world centre, on 2 cm boundaries', () => {
    const s = getScenario('war-symmetric');
    const mirror = (x: number, y: number): [number, number] => [
      s.worldWidthCm - x,
      s.worldHeightCm - y,
    ];
    const a = s.entrances.find((e) => e.colony === 0);
    const b = s.entrances.find((e) => e.colony === 1);
    expect(mirror(a?.xCm ?? -1, a?.yCm ?? -1)).toEqual([b?.xCm, b?.yCm]);
    for (const p of s.foodPiles) {
      const [mx, my] = mirror(p.xCm, p.yCm);
      const twin = s.foodPiles.find((q) => q.xCm === mx && q.yCm === my);
      expect(twin, `pile ${p.xCm},${p.yCm}`).toBeDefined();
      expect(twin?.amountUnits).toBe(p.amountUnits);
      expect(twin?.radiusCm).toBe(p.radiusCm);
      expect(twin?.qualityQ8).toBe(p.qualityQ8);
      expect(p.xCm % 2).toBe(0);
      expect(p.yCm % 2).toBe(0);
    }
  });

  it('rejects two players, a wrong ant sum and an unknown profile', () => {
    const base = clone(getScenario('war-symmetric')) as ScenarioDef;
    const ctx = { war: WAR };
    const twoPlayers = clone(base);
    (twoPlayers.war as { control: string[] }).control = ['player', 'player'];
    expect(() => validateScenario(twoPlayers, ctx)).toThrow(/player/);
    const sum = clone(base);
    sum.antCount += 1;
    expect(() => validateScenario(sum, ctx)).toThrow(/antCount/);
    const prof = clone(base);
    (prof.war as { colonies: { profile: string }[] }).colonies[0]!.profile = 'nope';
    expect(() => validateScenario(prof, ctx)).toThrow(/profile/);
    const living = clone(base);
    (living as { colonyModel: string }).colonyModel = 'living';
    expect(() => validateScenario(living, ctx)).toThrow();
  });
});

describe('data hash of war', () => {
  const files: DataFiles = DATA_FILES;
  it('a toy scenario without war hashes no war data', () => {
    expect(canonicalDataFor(files, 'trail-toy')).not.toContain('"war"');
    expect(canonicalDataFor(files, 'two-sources')).not.toContain('"profiles"');
  });
  it('a war scenario hashes the war data, without the sources', () => {
    const text = canonicalDataFor(files, 'war-duel');
    expect(text).toContain('"profiles"');
    expect(text).not.toContain('"verify"');
  });
  it('editing war data changes war scenarios only', () => {
    const edited = clone(WAR);
    edited.combat.contactRadiusCm += 1;
    const other: DataFiles = { ...files, war: edited };
    expect(canonicalDataFor(other, 'war-duel')).not.toBe(canonicalDataFor(files, 'war-duel'));
    expect(canonicalDataFor(other, 'trail-toy')).toBe(canonicalDataFor(files, 'trail-toy'));
    expect(canonicalDataFor(other, 'two-sources')).toBe(canonicalDataFor(files, 'two-sources'));
  });
});
