import {
  MAX_SAVE_BODY_BYTES,
  MAX_SAVE_FILE_BYTES,
  decodeSaveHeader,
  encodeSaveHeader,
} from '@formicarium/protocol';
import { describe, expect, it } from 'vitest';
import { SaveManager, cleanName } from './manager.ts';
import { MemoryStore } from './memory-store.ts';
import { PENDING_LOAD_ID } from './slots.ts';
import { makeSave } from './test-support.ts';
import { StorageError } from './types.ts';

function setup(options: ConstructorParameters<typeof MemoryStore>[0] = {}) {
  const store = new MemoryStore(options);
  let now = 1_000;
  let persistCalls = 0;
  const manager = new SaveManager(store, {
    now: () => (now += 10),
    persist: async () => {
      persistCalls++;
      return true;
    },
  });
  return { store, manager, persistCalls: () => persistCalls };
}

async function codeOf(p: Promise<unknown>): Promise<StorageError> {
  try {
    await p;
  } catch (e) {
    if (e instanceof StorageError) return e;
    throw e;
  }
  throw new Error('expected a StorageError');
}

describe('SaveManager metadata', () => {
  it('derives the slot row from the file header and writes both stores in one transaction', async () => {
    const { store, manager } = setup();
    const file = await makeSave(7200 * 3 + 5, { scenario: 'stub:50', seed: 11 });
    const meta = await manager.save('slot-2', file, { name: '  My   run ', playTimeMs: 125_999 });
    expect(meta).toMatchObject({
      id: 'slot-2',
      kind: 'manual',
      name: 'My run',
      tick: 7200 * 3 + 5,
      gameDay: 4,
      season: 0,
      scenarioOrSetup: 'stub:50',
      seed: 11,
      workers: 50,
      queenAlive: true,
      nests: 1,
      playTimeMs: 125_999,
      storedBytes: file.byteLength,
      saveFormatVersion: 1,
    });
    expect(store.transactions).toBe(1);
    expect(store.slots.get('slot-2')).toEqual(meta);
    expect(store.files.get('slot-2')?.byteLength).toBe(file.byteLength);
    expect((await manager.list()).map((m) => m.id)).toEqual(['slot-2']);
  });

  it('season follows the day (7 days per season)', async () => {
    const { manager } = setup();
    const m = await manager.save('quick', await makeSave(7200 * 8), { playTimeMs: 0 });
    expect(m.season).toBe(1);
  });

  it('keeps the slot name when a save omits it, and the default is the empty name', async () => {
    const { manager } = setup();
    const f = await makeSave(3);
    await manager.save('slot-1', f, { name: 'Keep', playTimeMs: 0 });
    expect((await manager.save('slot-1', f, { playTimeMs: 0 })).name).toBe('Keep');
    expect((await manager.save('slot-2', f, { playTimeMs: 0 })).name).toBe('');
  });

  it('cleans names to one short line', () => {
    expect(cleanName('a\n\tb')).toBe('a b');
    expect(cleanName('x'.repeat(100))).toHaveLength(60);
  });

  it('renames and deletes', async () => {
    const { manager, store } = setup();
    await manager.save('slot-3', await makeSave(3), { name: 'a', playTimeMs: 0 });
    expect((await manager.rename('slot-3', 'b')).name).toBe('b');
    expect(store.slots.get('slot-3')?.name).toBe('b');
    await manager.delete('slot-3');
    expect(store.slots.size + store.files.size).toBe(0);
    expect((await codeOf(manager.rename('slot-3', 'c'))).code).toBe('not_found');
    expect((await codeOf(manager.read('slot-3'))).code).toBe('not_found');
  });
});

describe('autosave rotation through the manager', () => {
  it('rotates three slots and the oldest is overwritten', async () => {
    const { manager } = setup();
    const f = await makeSave(3);
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) ids.push((await manager.autosave(f, { playTimeMs: i })).id);
    expect(ids).toEqual(['auto-1', 'auto-2', 'auto-3', 'auto-1', 'auto-2']);
    const list = await manager.list();
    expect(list.filter((m) => m.kind === 'auto')).toHaveLength(3);
    expect(await manager.lastAutosave()).toBe(Math.max(...list.map((m) => m.savedAtMs)));
  });
});

describe('failure modes', () => {
  it('quota exceeded keeps the previous file in the slot', async () => {
    const small = await makeSave(3);
    const { manager, store } = setup({ quotaBytes: small.byteLength + 10 });
    await manager.save('slot-1', small, { name: 'old', playTimeMs: 0 });
    const bigger = await makeSave(3, { compress: false });
    const err = await codeOf(manager.save('slot-1', bigger, { name: 'new', playTimeMs: 0 }));
    expect(err.code).toBe('quota');
    expect(store.slots.get('slot-1')?.name).toBe('old');
    expect(store.files.get('slot-1')?.byteLength).toBe(small.byteLength);
  });

  it('storage unavailable: every call says unavailable, isAvailable is false', async () => {
    const { manager } = setup({ unavailable: true });
    expect(await manager.isAvailable()).toBe(false);
    expect((await codeOf(manager.list())).code).toBe('unavailable');
    expect((await codeOf(manager.save('quick', await makeSave(3), { playTimeMs: 0 }))).code).toBe(
      'unavailable',
    );
  });

  it('refuses an unknown slot, a non-save and a version it cannot load, writing nothing', async () => {
    const { manager, store } = setup();
    const f = await makeSave(3);
    expect((await codeOf(manager.save('slot-99', f, { playTimeMs: 0 }))).code).toBe('bad_slot');
    const junk = await codeOf(manager.save('quick', new ArrayBuffer(100), { playTimeMs: 0 }));
    expect([junk.code, junk.reason]).toEqual(['refused', 'magic']);
    const other = new Uint8Array(f.slice(0));
    new DataView(other.buffer).setUint16(8, 99, true); // protocol version
    const v = await codeOf(manager.save('quick', other.buffer as ArrayBuffer, { playTimeMs: 0 }));
    expect([v.code, v.reason]).toEqual(['refused', 'version']);
    expect(store.transactions).toBe(0);
  });

  it('caps the stored size at 64 MiB and the uncompressed size at 256 MiB', async () => {
    const { manager, store } = setup();
    const over = new ArrayBuffer(MAX_SAVE_FILE_BYTES + 1);
    const a = await codeOf(manager.save('quick', over, { playTimeMs: 0 }));
    expect([a.code, a.reason]).toEqual(['too_large', 'too_large']);
    const f = new Uint8Array(await makeSave(3));
    const { header, length } = decodeSaveHeader(f);
    const head = encodeSaveHeader({ ...header, bodyBytes: MAX_SAVE_BODY_BYTES + 1 });
    const forged = new Uint8Array(head.length + (f.length - length));
    forged.set(head);
    forged.set(f.subarray(length), head.length);
    const b = await codeOf(manager.save('quick', forged.buffer as ArrayBuffer, { playTimeMs: 0 }));
    expect(b.reason).toBe('too_large');
    expect(store.transactions).toBe(0);
  });
});

describe('persist, export, hand-over', () => {
  it('asks for persistent storage once, on the first manual save only', async () => {
    const { manager, persistCalls } = setup();
    const f = await makeSave(3);
    await manager.autosave(f, { playTimeMs: 0 });
    await manager.save('quick', f, { playTimeMs: 0 });
    expect(persistCalls()).toBe(0);
    await manager.save('slot-1', f, { playTimeMs: 0 });
    await manager.save('slot-2', f, { playTimeMs: 0 });
    expect(persistCalls()).toBe(1);
  });

  it('exports the stored bytes unchanged under a descriptive name', async () => {
    const { manager } = setup();
    const f = await makeSave(7200 * 2, { scenario: 'stub:50', seed: 9 });
    await manager.save('slot-1', f, { playTimeMs: 0 });
    const out = await manager.exportFile('slot-1');
    expect(new Uint8Array(out.bytes)).toEqual(new Uint8Array(f));
    expect(out.fileName).toBe('formicarium-stub-50-seed9-day3.fmsave');
  });

  it('stashes a file for the next page load without making a slot', async () => {
    const { manager, store } = setup();
    await manager.stashForLoad(await makeSave(3));
    expect(store.files.has(PENDING_LOAD_ID)).toBe(true);
    expect(await manager.list()).toEqual([]);
    await manager.dropStash();
    expect(store.files.size).toBe(0);
  });
});
