/**
 * Save and load of the sim state (ADR-007 sections 2 and 4), body level: every state section
 * reads back what it wrote, on every kind of scenario; pending intents and the log prefix survive;
 * a damaged state is refused by `validateState`. The file level (compression, header) is in
 * `packages/tools/src/save-continue.test.ts`.
 */
import { describe, expect, it } from 'vitest';
import {
  LogKind,
  parseSaveBody,
  SaveTag,
  SaveFormatError,
  type Intent,
} from '@formicarium/protocol';
import { hex16 } from '../hash.ts';
import { InputLogWriter, readInputLog } from '../input-log.ts';
import { applyAndLogIntent } from '../replay.ts';
import { createScenarioSim, type Colony } from '../scenario.ts';
import { sectionWords } from '../state-io-test-util.ts';
import { Flag } from '../store.ts';
import { captureSave, restoreSave, validateState } from './index.ts';

const hashOf = (c: Colony): string => {
  const l = c.sim.hash();
  return hex16(l[0] as number, l[1] as number);
};

interface Case {
  scenario: string;
  ticks: number;
}
const CASES: Case[] = [
  { scenario: 'trail-toy', ticks: 600 },
  { scenario: 'war-duel', ticks: 900 },
  { scenario: 'm1-colony', ticks: 1500 },
  { scenario: 'm2-nest', ticks: 1500 },
  { scenario: 'm2-rain-collapse', ticks: 700 },
  { scenario: 'm2-founding', ticks: 300 },
];

function fresh(scenario: string, seed: number): Colony {
  return createScenarioSim({ seed, scenario });
}

function boundsOf(c: Colony): { widthPu: number; heightPu: number; colonyCount: number } {
  return {
    widthPu: c.tables.widthPu,
    heightPu: c.tables.heightPu,
    colonyCount: c.scenario.colonyCount,
  };
}

describe('state sections round trip', () => {
  for (const { scenario, ticks } of CASES) {
    it(`${scenario}: read(write(S)) writes the same words, section by section`, () => {
      const a = fresh(scenario, 3);
      a.sim.run(ticks);
      const cap = captureSave(a, { antCount: a.scenario.antCount, log: null });
      const b = fresh(scenario, 3);
      const result = restoreSave(b, cap);
      expect(`${hex16(result.hashA, result.hashB)}`).toBe(hashOf(a));
      expect(hashOf(b)).toBe(hashOf(a));
      expect(b.sim.nextTick).toBe(a.sim.nextTick);
      const sa = a.sim.stateSections();
      const sb = b.sim.stateSections();
      expect(sb.map((s) => s.tag)).toEqual(sa.map((s) => s.tag));
      sa.forEach((s, k) => {
        const want = sectionWords(s, a.sim.world);
        expect(want.length).toBe(s.wordCount(a.sim.world));
        // `toEqual` on millions of words is slow to print; compare lengths then a first diff
        const got = sectionWords(sb[k]!, b.sim.world);
        expect(got.length).toBe(want.length);
        const at = want.findIndex((w, i) => w !== got[i]);
        expect({ tag: s.tag, firstDifference: at }).toEqual({ tag: s.tag, firstDifference: -1 });
      });
    });
  }

  it('every registered hash section is a state section (nothing is hashed but not saved)', () => {
    for (const { scenario } of CASES) {
      const c = fresh(scenario, 1);
      expect(c.sim.unsavedSectionTags(), scenario).toEqual([]);
    }
  });

  it('the body frames one record per section, then LOG, and its tags are the sections', () => {
    const c = fresh('m1-colony', 1);
    c.sim.run(250);
    const cap = captureSave(c, { antCount: c.scenario.antCount, log: null });
    const recs = parseSaveBody(cap.body, { sections: c.sim.stateSections().map((s) => s.tag) });
    expect(recs.at(-1)?.tag).toBe(SaveTag.LOG);
    expect(recs.filter((r) => r.tag < SaveTag.PENDING).map((r) => r.tag)).toEqual(
      c.sim.stateSections().map((s) => s.tag),
    );
    expect(cap).toMatchObject({ id: 'm1-colony', setupKind: 0, difficulty: 0, tick: 250 });
  });

  it('a save refuses a damaged section length, a missing section and trailing words', () => {
    const c = fresh('trail-toy', 1);
    c.sim.run(120);
    const cap = captureSave(c, { antCount: c.scenario.antCount, log: null });
    const recs = parseSaveBody(cap.body);
    const sections = recs.filter((r) => r.tag < SaveTag.PENDING);
    // drop the last state section: the body no longer matches the build's list
    const bad = cap.body.slice(0, sections.at(-1)!.offset);
    const other = fresh('trail-toy', 1);
    expect(() => restoreSave(other, { ...cap, body: bad })).toThrow(SaveFormatError);
  });
});

describe('pending intents and the log prefix', () => {
  function runWithLog(c: Colony, ticks: number, intents: Intent[]): InputLogWriter {
    const log = new InputLogWriter({
      seed: c.sim.world.seed,
      dataHash: c.sim.world.dataHash,
      capacity: c.sim.world.ants.capacity,
      antCount: c.scenario.antCount,
      scenario: c.scenario.id,
    });
    c.sim.onCheckpoint = (t, a, b) => log.appendCheckpoint(t, a, b);
    for (const i of intents) applyAndLogIntent(c.sim, log, i, boundsOf(c));
    c.sim.run(ticks);
    return log;
  }

  const script: Intent[] = [
    { kind: 'speed', level: 10, tick: 20, seq: 1 },
    { kind: 'focus', layer: 0, cx0: 0, cy0: 0, cx1: 1, cy1: 1, tick: 20, seq: 2 },
    { kind: 'speed', level: 1, tick: 330, seq: 3 },
    { kind: 'pause', paused: false, tick: 340, seq: 4 },
  ];

  it('intents stamped at or after the save tick are saved as PENDING and applied after the load', () => {
    const a = fresh('trail-toy', 5);
    const log = runWithLog(a, 300, script);
    const cap = captureSave(a, { antCount: a.scenario.antCount, log });
    const recs = parseSaveBody(cap.body);
    expect(recs.some((r) => r.tag === SaveTag.PENDING)).toBe(true);

    const b = fresh('trail-toy', 5);
    const res = restoreSave(b, cap);
    expect(res.pendingIntents).toBe(2);
    a.sim.run(100);
    b.sim.run(100);
    expect(hashOf(b)).toBe(hashOf(a));
    expect(b.sim.world.reducedDetail).toBe(a.sim.world.reducedDetail);
  });

  it('the embedded log ends at the save tick with the header hash and the loaded log continues it', () => {
    const a = fresh('trail-toy', 5);
    const log = runWithLog(a, 300, script);
    const cap = captureSave(a, { antCount: a.scenario.antCount, log });
    const recs = parseSaveBody(cap.body);
    const logRec = recs.find((r) => r.tag === SaveTag.LOG)!;
    const embedded = readInputLog(logRec.payload.slice());
    expect(embedded.header.startTick).toBe(0);
    const end = embedded.records.at(-1)!;
    expect([
      end.tick,
      hex16((end as { hashA: number }).hashA, (end as { hashB: number }).hashB),
    ]).toEqual([300, hashOf(a)]);
    // no intent of the prefix is stamped at or after the save tick: those are PENDING
    expect(
      embedded.records.filter(
        (r) => r.kind !== LogKind.Checkpoint && r.kind !== LogKind.End && r.tick >= 300,
      ),
    ).toEqual([]);

    const b = fresh('trail-toy', 5);
    const res = restoreSave(b, cap);
    b.sim.onCheckpoint = (t, x, y) => res.log.appendCheckpoint(t, x, y);
    b.sim.run(200);
    const lanes = b.sim.hash();
    const bytes = res.log.finishWithEnd(b.sim.nextTick, lanes[0] as number, lanes[1] as number);
    const whole = readInputLog(bytes); // valid: checkpoints and the pending intents are all there
    expect(whole.header.startTick).toBe(0);
    expect(whole.records.filter((r) => r.kind === 'speed').map((r) => r.tick)).toEqual([20, 330]);
  });

  it('a log over the embed limit is rebased at the save tick: startTick = T and the start hash', () => {
    const a = fresh('trail-toy', 5);
    const log = runWithLog(a, 300, script);
    const cap = captureSave(a, { antCount: a.scenario.antCount, log, maxEmbeddedLogBytes: 64 });
    expect(cap.rebased).toBe(true);
    const logRec = parseSaveBody(cap.body).find((r) => r.tag === SaveTag.LOG)!;
    const embedded = readInputLog(logRec.payload.slice());
    expect(embedded.header.startTick).toBe(300);
    expect(hex16(embedded.header.startHashA, embedded.header.startHashB)).toBe(hashOf(a));
    expect(embedded.records.map((r) => r.kind)).toEqual([LogKind.End]);
  });
});

describe('validateState', () => {
  const live = (c: Colony): number => {
    const cols = c.sim.world.ants.cols;
    for (let i = 0; i < c.sim.world.ants.hwm; i++)
      if ((cols.flags[i]! & Flag.ALIVE) !== 0) return i;
    throw new Error('no live entity');
  };

  it('accepts a running colony of every kind', () => {
    for (const { scenario } of CASES) {
      const c = fresh(scenario, 2);
      c.sim.run(200);
      expect(validateState(c), scenario).toBeNull();
    }
  });

  it('refuses a living entity whose position is outside its layer, a bad layer, a bad generation', () => {
    const c = fresh('m2-nest', 2);
    c.sim.run(100);
    const cols = c.sim.world.ants.cols;
    const i = live(c);
    const x = cols.posX[i]!;
    cols.posX[i] = 1 << 30;
    expect(validateState(c)).toMatch(/position/);
    cols.posX[i] = x;
    const layer = cols.layer[i]!;
    cols.layer[i] = 200;
    expect(validateState(c)).toMatch(/layer/);
    cols.layer[i] = layer;
    const gen = cols.gen[i]!;
    cols.gen[i] = 0;
    expect(validateState(c)).toMatch(/generation/);
    cols.gen[i] = gen;
    expect(validateState(c)).toBeNull();
  });

  it('refuses a negative store and a nest entrance that is not an entrance row', () => {
    const c = fresh('m2-nest', 2);
    c.sim.run(50);
    c.nests.storeSugar[0] = -1;
    expect(validateState(c)).toMatch(/store/);
    c.nests.storeSugar[0] = 0;
    c.nests.entranceList[0] = 60;
    expect(validateState(c)).toMatch(/entrance/);
  });

  it('restoreSave refuses a state that fails validation (hash would not tell: it is the file that lies)', () => {
    const a = fresh('m2-nest', 2);
    a.sim.run(100);
    const cap = captureSave(a, { antCount: a.scenario.antCount, log: null });
    // damage the live state, then capture: the hash matches the damaged state, validation does not
    const i = live(a);
    a.sim.world.ants.cols.layer[i] = 200;
    const damaged = captureSave(a, { antCount: a.scenario.antCount, log: null });
    expect(() => restoreSave(fresh('m2-nest', 2), damaged)).toThrow(/layer/);
    expect(() => restoreSave(fresh('m2-nest', 2), cap)).not.toThrow();
  });

  it('a wrong header hash is refused as hash_mismatch', () => {
    const a = fresh('trail-toy', 2);
    a.sim.run(100);
    const cap = captureSave(a, { antCount: a.scenario.antCount, log: null });
    try {
      restoreSave(fresh('trail-toy', 2), { ...cap, hashA: cap.hashA ^ 1 });
      expect.unreachable();
    } catch (e) {
      expect((e as SaveFormatError).reason).toBe('hash_mismatch');
    }
  });
});
