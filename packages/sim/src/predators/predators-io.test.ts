/**
 * Predators on the wire and in files (ADR-015 sections 5 and 6.4, lane PRED-S): record kind 8 of
 * the input log, the static checks of `placePredator`, the world flag in the log header and the
 * save, and the restore of the ANIMALS section.
 */
import { describe, expect, it } from 'vitest';
import { AnimalKind, LogKind, SaveFormatError, decodeLogHeader } from '@formicarium/protocol';
import type { Intent } from '@formicarium/protocol';
import {
  InputLogError,
  InputLogWriter,
  applyAndLogIntent,
  captureSave,
  createScenarioSim,
  readInputLog,
  restoreSave,
  validateIntent,
  type Colony,
} from '../index.ts';
import { validateState } from '../save/validate-state.ts';

const place = (animal: number, x: number, y: number, tick = 5, seq = 1): Intent => ({
  kind: 'placePredator',
  animal,
  x,
  y,
  tick,
  seq,
});
const bounds = (predators?: boolean) => ({
  widthPu: 600 * 256,
  heightPu: 600 * 256,
  colonyCount: 1,
  ...(predators === undefined ? {} : { predators }),
});

describe('validateIntent placePredator', () => {
  it('accepts a known kind inside the world when the run has the flag', () => {
    expect(validateIntent(place(AnimalKind.WOLF_SPIDER, 1000, 1000), bounds(true))).toBeNull();
    expect(validateIntent(place(AnimalKind.BIRD, 0, 600 * 256 - 1), bounds(true))).toBeNull();
  });
  it('refuses it when the run has the flag off, an unknown kind, or a point outside the world', () => {
    expect(validateIntent(place(AnimalKind.WOLF_SPIDER, 1000, 1000), bounds(false))).toMatch(
      /predators/,
    );
    expect(validateIntent(place(0, 1000, 1000), bounds(true))).toMatch(/animal/);
    expect(validateIntent(place(5, 1000, 1000), bounds(true))).toMatch(/animal/);
    expect(validateIntent(place(1, -1, 1000), bounds(true))).toMatch(/outside/);
    expect(validateIntent(place(1, 1000, 600 * 256), bounds(true))).toMatch(/outside/);
  });
  it('a world that does not know the flag (log reading) checks the shape only', () => {
    expect(validateIntent(place(1, 1000, 1000), bounds())).toBeNull();
    expect(validateIntent(place(7, 1000, 1000), bounds())).toMatch(/animal/);
  });
});

describe('record kind 8', () => {
  it('writes and reads back, with the world flag in the header', () => {
    const w = new InputLogWriter({
      seed: 1,
      dataHash: 2,
      capacity: 64,
      antCount: 0,
      scenario: 'env-predators',
      worldFlags: 1,
    });
    w.appendIntent(place(AnimalKind.GROUND_BEETLE, 123456, 654321, 7, 3));
    w.appendEnd(10, 0, 0);
    const bytes = w.finish();
    expect(decodeLogHeader(bytes).header.worldFlags).toBe(1);
    const log = readInputLog(bytes);
    expect(log.records[0]).toMatchObject({
      kind: 'placePredator',
      animal: AnimalKind.GROUND_BEETLE,
      x: 123456,
      y: 654321,
      tick: 7,
      seq: 3,
    });
  });
  it('refuses a non-zero pad byte as an input log error', () => {
    const w = new InputLogWriter({
      seed: 1,
      dataHash: 2,
      capacity: 64,
      antCount: 0,
      scenario: 'x',
    });
    w.appendIntent(place(1, 5, 5));
    w.appendEnd(10, 0, 0);
    const bytes = w.finish();
    const head = decodeLogHeader(bytes).length;
    const bad = bytes.slice();
    bad[head + 12 + 1] = 9; // the pad byte after `animal`
    expect(bytes[head + 8]).toBe(LogKind.PlacePredator);
    expect(() => readInputLog(bad)).toThrow(InputLogError);
  });
});

describe('the world flag in a save', () => {
  const make = (predators: boolean): Colony =>
    createScenarioSim({ seed: 3, scenario: 'env-predators', predators });
  function save(c: Colony) {
    const log = new InputLogWriter({
      seed: 3,
      dataHash: c.sim.world.dataHash,
      capacity: c.sim.world.ants.capacity,
      antCount: c.scenario.antCount,
      scenario: 'env-predators',
      worldFlags: c.worldFlags,
    });
    c.sim.onCheckpoint = (t, a, b) => log.appendCheckpoint(t, a, b);
    const b = {
      widthPu: c.tables.widthPu,
      heightPu: c.tables.heightPu,
      colonyCount: 1,
      predators: c.worldFlags === 1,
    };
    expect(
      applyAndLogIntent(c.sim, log, place(AnimalKind.WOLF_SPIDER, 100 * 256, 100 * 256, 30, 1), b),
    ).toBeNull();
    c.sim.run(700);
    return captureSave(c, { antCount: c.scenario.antCount, log });
  }
  it('captures world flags 1, restores into a flag-on colony and continues to the same hash', () => {
    const a = make(true);
    const cap = save(a);
    expect(cap.worldFlags).toBe(1);
    const b = make(true);
    const r = restoreSave(b, { body: cap.body, hashA: cap.hashA, hashB: cap.hashB });
    expect(r.hashA).toBe(cap.hashA);
    expect(decodeLogHeader(r.log.finish()).header.worldFlags).toBe(1);
    a.sim.run(900);
    b.sim.run(900);
    const ha = a.sim.hash();
    const hb = b.sim.hash();
    expect([hb[0], hb[1]]).toEqual([ha[0], ha[1]]);
  });
  it('refuses a flag-on save in a flag-off colony', () => {
    const cap = save(make(true));
    expect(() =>
      restoreSave(make(false), { body: cap.body, hashA: cap.hashA, hashB: cap.hashB }),
    ).toThrow(SaveFormatError);
  });
  it('validateState refuses an animal row with an impossible position', () => {
    const a = make(true);
    const cap = save(a);
    const b = make(true);
    restoreSave(b, { body: cap.body, hashA: cap.hashA, hashB: cap.hashB });
    const animals = (b.predators as NonNullable<Colony['predators']>).animals;
    animals.cols.posX[0] = -5;
    // a hand-edited animal that still hashes (the file would be re-hashed) is caught by validateState
    expect(validateState(b)).toMatch(/animal/);
  });
});
