import { describe, expect, it } from 'vitest';
import { fixtureInspectWorker } from '@formicarium/protocol';
import {
  applyAnswer,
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
