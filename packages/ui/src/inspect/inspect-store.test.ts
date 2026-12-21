import { describe, expect, it } from 'vitest';
import { fixtureCellInfo, fixtureInspectWorker } from '@formicarium/protocol';
import {
  applyAnimal,
  applyAnswer,
  applyCellAnswer,
  clear,
  createInspectStore,
  initialInspectState,
  sameTarget,
  select,
  type InspectAnswer,
} from './inspect-store.ts';

const answer = (id: number, alive = true): InspectAnswer => ({
  id,
  alive,
  tick: 1,
  info: fixtureInspectWorker(),
  starving: false,
});

describe('inspect store reducers', () => {
  it('select resets the answers and keeps the state when the target is unchanged', () => {
    const a = select(initialInspectState, { kind: 'entity', id: 7 });
    const b = applyAnswer(a, answer(7));
    expect(b.answer?.id).toBe(7);
    expect(select(b, { kind: 'entity', id: 7 })).toBe(b);
    const c = select(b, { kind: 'pile', index: 0 });
    expect(c).toMatchObject({ target: { kind: 'pile', index: 0 }, answer: null, lastAlive: null });
  });
  it('drops a late answer for another entity and for a non-entity target', () => {
    const a = select(initialInspectState, { kind: 'entity', id: 7 });
    expect(applyAnswer(a, answer(8))).toBe(a);
    const p = select(initialInspectState, { kind: 'pile', index: 0 });
    expect(applyAnswer(p, answer(7))).toBe(p);
    expect(applyAnswer(initialInspectState, answer(7))).toBe(initialInspectState);
  });
  it('remembers the last living answer when the entity dies', () => {
    let s = select(initialInspectState, { kind: 'entity', id: 7 });
    s = applyAnswer(s, answer(7));
    const living = s.answer;
    s = applyAnswer(s, answer(7, false));
    expect(s.answer?.alive).toBe(false);
    expect(s.lastAlive).toBe(living);
  });
  it('clear forgets everything and is a no-op without a target', () => {
    expect(clear(initialInspectState)).toBe(initialInspectState);
    const s = clear(select(initialInspectState, { kind: 'zone', nest: 0, zone: 1 }));
    expect(s.target).toBeNull();
  });
  it('sameTarget compares by kind and ids', () => {
    expect(sameTarget(null, null)).toBe(true);
    expect(sameTarget({ kind: 'entity', id: 1 }, null)).toBe(false);
    expect(sameTarget({ kind: 'zone', nest: 0, zone: 1 }, { kind: 'zone', nest: 0, zone: 1 })).toBe(
      true,
    );
    expect(sameTarget({ kind: 'zone', nest: 0, zone: 1 }, { kind: 'zone', nest: 1, zone: 1 })).toBe(
      false,
    );
    expect(sameTarget({ kind: 'pile', index: 1 }, { kind: 'entity', id: 1 })).toBe(false);
    const g = { kind: 'ground', tx: 3, ty: 4, feature: 5, depthHq: 0 } as const;
    expect(sameTarget(g, { ...g, depthHq: 9 })).toBe(true);
    expect(sameTarget(g, { ...g, tx: 4 })).toBe(false);
    expect(sameTarget(g, { kind: 'pile', index: 3 })).toBe(false);
  });
});

describe('createInspectStore', () => {
  it('notifies subscribers until they unsubscribe', () => {
    const store = createInspectStore();
    const seen: (number | null)[] = [];
    const off = store.subscribe((s) => seen.push(s.target?.kind === 'entity' ? s.target.id : null));
    store.set({ target: { kind: 'entity', id: 3 } });
    off();
    store.set({ target: null });
    expect(seen).toEqual([3]);
  });
});

describe('cell target', () => {
  const at = { nest: 0, x: 75, y: 26 };
  it('selects a cell, takes its answer and drops a late one for another cell', () => {
    let s = select(initialInspectState, { kind: 'cell', ...at });
    expect(s.cell).toBeNull();
    s = applyCellAnswer(s, at, fixtureCellInfo(75, 26));
    expect(s.cell?.roomId).toBe(2);
    expect(applyCellAnswer(s, { ...at, x: 76 }, fixtureCellInfo(76, 26))).toBe(s);
    expect(applyCellAnswer(initialInspectState, at, fixtureCellInfo(75, 26))).toBe(
      initialInspectState,
    );
  });
  it('forgets the answer on select of another cell and on clear', () => {
    let s = select(initialInspectState, { kind: 'cell', ...at });
    s = applyCellAnswer(s, at, fixtureCellInfo(75, 26));
    expect(select(s, { kind: 'cell', ...at })).toBe(s);
    expect(select(s, { kind: 'cell', ...at, x: 1 }).cell).toBeNull();
    expect(clear(s).cell).toBeNull();
    expect(sameTarget({ kind: 'cell', ...at }, { kind: 'cell', ...at })).toBe(true);
    expect(sameTarget({ kind: 'cell', ...at }, { kind: 'cell', ...at, y: 0 })).toBe(false);
  });
});

describe('animal target (ADR-015)', () => {
  const row = {
    posX: 1,
    posY: 2,
    heading: 0,
    gen: 3,
    kind: 1,
    state: 0,
    layer: 0,
    flags: 1,
    kills: 0,
    timer: 0,
  };
  it('is the same target only for the same slot and generation', () => {
    expect(
      sameTarget({ kind: 'animal', slot: 1, gen: 3 }, { kind: 'animal', slot: 1, gen: 3 }),
    ).toBe(true);
    expect(
      sameTarget({ kind: 'animal', slot: 1, gen: 3 }, { kind: 'animal', slot: 1, gen: 4 }),
    ).toBe(false);
    expect(sameTarget({ kind: 'animal', slot: 1, gen: 3 }, { kind: 'entity', id: 1 })).toBe(false);
  });
  it('takes the row, keeps the last one when the animal goes, and forgets it on close', () => {
    let s = select(initialInspectState, { kind: 'animal', slot: 1, gen: 3 });
    s = applyAnimal(s, row);
    expect(s.animal).toEqual(row);
    s = applyAnimal(s, null);
    expect(s.animal).toEqual(row);
    expect(s.animalGone).toBe(true);
    expect(clear(s).animal).toBeNull();
    expect(applyAnimal(initialInspectState, row).animal).toBeNull();
  });
});
