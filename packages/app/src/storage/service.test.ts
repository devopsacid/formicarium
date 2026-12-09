import { createSavesStore } from '@formicarium/ui';
import { describe, expect, it } from 'vitest';
import { AutosaveClock } from './autosave-clock.ts';
import { SaveManager } from './manager.ts';
import { MemoryStore } from './memory-store.ts';
import { SavesService, type SaveClient } from './service.ts';
import { makeSave } from './test-support.ts';

async function rig(options: { quotaBytes?: number; unavailable?: boolean } = {}) {
  const file = await makeSave(7200 + 3);
  const mem = new MemoryStore(options);
  const ui = createSavesStore();
  const downloads: { name: string; size: number }[] = [];
  const navigations: string[] = [];
  let client: SaveClient | null = {
    save: () => Promise.resolve({ tick: 7203, file: file.slice(0) }),
  };
  let remembered: boolean | null = null;
  let t = 0;
  const service = new SavesService({
    manager: new SaveManager(mem, { now: () => ++t * 1000 }),
    store: ui,
    clock: new AutosaveClock(),
    getClient: () => client,
    playTimeMs: () => 90_000,
    download: (bytes, name) => downloads.push({ name, size: bytes.byteLength }),
    navigate: (s) => navigations.push(s),
    currentSearch: () => '?scenario=stub:50&seed=3&bridge=copy',
    rememberAutosave: (on) => (remembered = on),
  });
  const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 10));
  return {
    file,
    mem,
    ui,
    service,
    downloads,
    navigations,
    settle,
    setClient: (c: SaveClient | null) => (client = c),
    remembered: () => remembered,
  };
}

describe('SavesService', () => {
  it('quicksave stores the worker file in the quick slot and says so', async () => {
    const r = await rig();
    r.service.quicksave();
    await r.settle();
    expect(r.mem.slots.get('quick')).toMatchObject({ tick: 7203, gameDay: 2, playTimeMs: 90_000 });
    expect(r.ui.get().toast).toMatchObject({ tone: 'info', key: 'saves.toast.saved' });
    expect(r.ui.get().slots.map((s) => s.id)).toEqual(['quick']);
    expect(r.ui.get().busy).toBe(false);
  });

  it('autosave before a new world reports success, and rotates', async () => {
    const r = await rig();
    expect(await r.service.autosave('newWorld')).toBe(true);
    expect(await r.service.autosave('newWorld')).toBe(true);
    expect(r.ui.get().toast?.key).toBe('saves.toast.autosavedNew');
    expect([...r.mem.slots.keys()].sort()).toEqual(['auto-1', 'auto-2']);
    expect(r.ui.get().lastAutosaveMs).not.toBeNull();
  });

  it('a failed autosave before a new world is silent (the confirm dialog takes over)', async () => {
    const r = await rig({ unavailable: true });
    expect(await r.service.autosave('newWorld')).toBe(false);
    expect(r.ui.get().toast).toBeNull();
  });

  it('a backend without a save writer gets a gentle info toast and no autosave', async () => {
    const r = await rig();
    const calls: number[] = [];
    r.setClient({
      canSave: false,
      save: () => {
        calls.push(1);
        return Promise.reject(new Error('unreachable'));
      },
    });
    r.service.quicksave();
    await r.settle();
    expect(r.ui.get().toast).toMatchObject({ tone: 'info', key: 'saves.toast.notYet' });
    expect(await r.service.autosave('timer')).toBe(false);
    expect(await r.service.autosave('newWorld')).toBe(false);
    expect(calls).toEqual([]);
    expect(r.ui.get().busy).toBe(false);
  });

  it('before the first tick: info toast, no worker call; autosave skips silently', async () => {
    const r = await rig();
    const calls: number[] = [];
    const client = (tick: number | null) => ({
      status: tick === null ? null : { tick },
      save: () => {
        calls.push(1);
        return Promise.resolve({ tick: 1, file: new ArrayBuffer(8) });
      },
    });
    r.setClient(client(0));
    r.service.quicksave();
    await r.settle();
    expect(r.ui.get().toast).toMatchObject({ tone: 'info', key: 'saves.toast.tooEarly' });
    expect(await r.service.autosave('timer')).toBe(false);
    r.setClient(client(null));
    r.service.onSave('slot-1');
    await r.settle();
    expect(calls).toEqual([]);
    expect(r.ui.get().busy).toBe(false);
    r.setClient(client(1));
    r.service.onSave('slot-1');
    await r.settle();
    expect(calls).toEqual([1]);
  });

  it('a worker that cannot save shows the reason', async () => {
    const r = await rig();
    r.setClient({ save: () => Promise.reject(new Error('not supported')) });
    r.service.onSave('slot-1');
    await r.settle();
    expect(r.ui.get().toast).toMatchObject({
      tone: 'error',
      key: 'saves.toast.failed',
      vars: { detail: 'not supported' },
    });
    expect(r.ui.get().busy).toBe(false);
  });

  it('no running world: a clear message instead of a hang', async () => {
    const r = await rig();
    r.setClient(null);
    r.service.quicksave();
    await r.settle();
    expect(r.ui.get().toast?.key).toBe('saves.toast.noRun');
  });

  it('quota exceeded offers the file as a download and keeps it', async () => {
    const r = await rig({ quotaBytes: 10 });
    r.service.onSave('slot-1');
    await r.settle();
    expect(r.ui.get().toast).toMatchObject({ key: 'saves.toast.quota', offerExport: true });
    r.service.onSaveToFile();
    await r.settle();
    expect(r.downloads).toHaveLength(1);
    expect(r.downloads[0]?.name).toBe('formicarium-stub-50-seed3-day2.fmsave');
    expect(r.downloads[0]?.size).toBe(r.file.byteLength);
  });

  it('storage unavailable: message, availability flag, download still works', async () => {
    const r = await rig({ unavailable: true });
    await r.service.refresh();
    expect(r.ui.get().availability).toBe('unavailable');
    r.service.onSave('slot-1');
    await r.settle();
    expect(r.ui.get().toast).toMatchObject({ key: 'saves.toast.unavailable', offerExport: true });
    r.service.onSaveToFile();
    await r.settle();
    expect(r.downloads).toHaveLength(1);
  });

  it('a timer autosave on unavailable storage is skipped without nagging', async () => {
    const r = await rig({ unavailable: true });
    await r.service.refresh();
    expect(await r.service.autosave('timer')).toBe(false);
    expect(r.ui.get().toast).toBeNull();
  });

  it('a failing timer autosave warns once per visit', async () => {
    const r = await rig();
    r.setClient({ save: () => Promise.reject(new Error('nope')) });
    expect(await r.service.autosave('timer')).toBe(false);
    expect(r.ui.get().toast?.key).toBe('saves.toast.failed');
    r.ui.set({ toast: null });
    expect(await r.service.autosave('timer')).toBe(false);
    expect(r.ui.get().toast).toBeNull();
  });

  it('load navigates to the slot URL, keeping the bridge mode', async () => {
    const r = await rig();
    r.service.onSave('slot-4');
    await r.settle();
    r.service.onLoad('slot-4');
    await r.settle();
    expect(r.navigations).toEqual(['?bridge=copy&load=slot-4']);
  });

  it('load of an empty slot says so; quickload without a quicksave says so', async () => {
    const r = await rig();
    r.service.onLoad('slot-1');
    await r.settle();
    expect(r.ui.get().toast?.key).toBe('saves.toast.empty');
    r.service.quickload();
    await r.settle();
    expect(r.ui.get().toast?.key).toBe('saves.toast.noQuick');
    expect(r.navigations).toEqual([]);
  });

  it('refuses to load a slot whose file is of another version, with the reason', async () => {
    const r = await rig();
    const other = new Uint8Array(r.file.slice(0));
    new DataView(other.buffer).setUint16(8, 99, true);
    r.mem.slots.set('slot-2', { ...(await makeMeta(r)), id: 'slot-2' });
    r.mem.files.set('slot-2', other.buffer as ArrayBuffer);
    r.service.onLoad('slot-2');
    await r.settle();
    expect(r.ui.get().toast?.key).toBe('saves.refusal.version');
    expect(r.navigations).toEqual([]);
  });

  it('import: a corrupt file is refused with its reason; a good one is offered', async () => {
    const r = await rig();
    r.service.onImportFile(new File([new Uint8Array(200)], 'bad.fmsave'));
    await r.settle();
    expect(r.ui.get().toast).toMatchObject({ tone: 'error', key: 'saves.refusal.magic' });
    expect(r.ui.get().offer).toBeNull();
    const truncated = r.file.slice(0, r.file.byteLength - 4);
    r.service.onImportFile(new File([truncated], 'cut.fmsave'));
    await r.settle();
    expect(r.ui.get().toast?.key).toBe('saves.refusal.corrupt');
    r.service.onImportFile(new File([r.file], 'good.fmsave'));
    await r.settle();
    expect(r.ui.get().offer).toMatchObject({ fileName: 'good.fmsave', gameDay: 2, seed: 3 });
  });

  it('import then keep in a slot, or hand over to the next load', async () => {
    const r = await rig();
    r.service.onImportFile(new File([r.file], 'good.fmsave'));
    await r.settle();
    r.service.onImportStore('slot-5');
    await r.settle();
    expect(r.mem.slots.get('slot-5')).toMatchObject({ name: 'good', playTimeMs: 0 });
    expect(r.ui.get().offer).toBeNull();
    r.service.onImportFile(new File([r.file], 'again.fmsave'));
    await r.settle();
    r.service.onImportLoad();
    await r.settle();
    expect(r.mem.files.has('pending-load')).toBe(true);
    expect(r.navigations).toEqual(['?bridge=copy&load=pending-load']);
  });

  it('export downloads the stored bytes; the autosave switch is remembered', async () => {
    const r = await rig();
    r.service.onSave('slot-1');
    await r.settle();
    r.service.onExport('slot-1');
    await r.settle();
    expect(r.downloads).toEqual([
      { name: 'formicarium-stub-50-seed3-day2.fmsave', size: r.file.byteLength },
    ]);
    r.service.onAutosaveToggle(false);
    expect(r.ui.get().autosaveOn).toBe(false);
    expect(r.remembered()).toBe(false);
  });

  it('rename and delete update the list', async () => {
    const r = await rig();
    r.service.onSave('slot-1');
    await r.settle();
    r.service.onRename('slot-1', 'Alpha');
    await r.settle();
    expect(r.ui.get().slots[0]?.name).toBe('Alpha');
    r.service.onDelete('slot-1');
    await r.settle();
    expect(r.ui.get().slots).toEqual([]);
  });
});

async function makeMeta(r: Awaited<ReturnType<typeof rig>>) {
  r.service.onSave('slot-1');
  await r.settle();
  const m = r.mem.slots.get('slot-1');
  if (m === undefined) throw new Error('no slot');
  return m;
}
