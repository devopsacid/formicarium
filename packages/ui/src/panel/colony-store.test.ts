import { fixtureColonyPanel, type ColonyPanel } from '@formicarium/protocol';
import { describe, expect, it } from 'vitest';
import { createColonyStore } from './colony-store.ts';

describe('createColonyStore', () => {
  it('starts with no colony and folded', () => {
    expect(createColonyStore().get()).toEqual({
      panel: null,
      open: false,
      history: [],
      where: null,
      predators: null,
    });
  });
  it('merges patches and notifies subscribers until they unsubscribe', () => {
    const store = createColonyStore();
    const seen: boolean[] = [];
    const off = store.subscribe((s) => seen.push(s.open));
    store.set({ open: true });
    const panel = fixtureColonyPanel() as ColonyPanel;
    store.set({ panel });
    expect(store.get()).toEqual({ panel, open: true, history: [], where: null, predators: null });
    off();
    store.set({ open: false });
    expect(seen).toEqual([true, true]);
  });
});
