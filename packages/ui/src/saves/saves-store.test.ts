import { LOAD_REFUSALS } from '@formicarium/protocol';
import { describe, expect, it } from 'vitest';
import { en } from '../i18n/en.ts';
import { sk } from '../i18n/sk.ts';
import {
  ALL_SLOT_IDS,
  createSavesStore,
  playTimeParts,
  savesKeyFor,
  slotKindOf,
  toast,
} from './saves-store.ts';

describe('quick keys', () => {
  it('F5 saves, F9 loads, nothing else does', () => {
    expect(savesKeyFor({ key: 'F5' })).toBe('quicksave');
    expect(savesKeyFor({ key: 'F9' })).toBe('quickload');
    expect(savesKeyFor({ key: 'F6' })).toBeNull();
    expect(savesKeyFor({ key: 's' })).toBeNull();
  });

  it('ignores modified and held keys, so Ctrl+F5 (hard reload) keeps working', () => {
    expect(savesKeyFor({ key: 'F5', ctrlKey: true })).toBeNull();
    expect(savesKeyFor({ key: 'F5', shiftKey: true })).toBeNull();
    expect(savesKeyFor({ key: 'F9', altKey: true })).toBeNull();
    expect(savesKeyFor({ key: 'F9', metaKey: true })).toBeNull();
    expect(savesKeyFor({ key: 'F5', repeat: true })).toBeNull();
  });
});

describe('saves store', () => {
  it('orders 12 slots and classifies them', () => {
    expect(ALL_SLOT_IDS).toHaveLength(12);
    expect(ALL_SLOT_IDS.map(slotKindOf).join()).toBe(
      'auto,auto,auto,quick,manual,manual,manual,manual,manual,manual,manual,manual',
    );
  });

  it('notifies subscribers and keeps toasts distinct', () => {
    const store = createSavesStore();
    const seen: (number | undefined)[] = [];
    const off = store.subscribe((s) => seen.push(s.toast?.id));
    toast(store, 'info', { key: 'saves.toast.autosaved' });
    const first = store.get().toast?.id;
    toast(store, 'error', { key: 'saves.toast.quota' }, { offerExport: true });
    expect(store.get().toast).toMatchObject({ tone: 'error', offerExport: true });
    expect(store.get().toast?.id).not.toBe(first);
    off();
    toast(store, 'info', { key: 'saves.toast.renamed' });
    expect(seen).toHaveLength(2);
  });

  it('splits play time into hours and minutes', () => {
    expect(playTimeParts(0)).toEqual({ h: 0, m: 0 });
    expect(playTimeParts(125 * 60_000 + 59_000)).toEqual({ h: 2, m: 5 });
  });
});

describe('save messages exist in both languages', () => {
  it('has a refusal text for every LoadRefusal reason', () => {
    for (const r of LOAD_REFUSALS) {
      expect(en).toHaveProperty(`saves.refusal.${r}`);
      expect(sk).toHaveProperty(`saves.refusal.${r}`);
    }
  });
});
