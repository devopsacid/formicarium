import { describe, expect, it } from 'vitest';
import {
  ANT_COLUMNS,
  ColumnStore,
  Flag,
  MAX_ENTITY_GEN,
  NONE,
  idGen,
  idIndex,
  makeId,
} from './store.ts';
import { SIM_ENTITY_LAYOUT_VERSION } from './layout-version.ts';

function ants(capacity = 64, spawnQueueCapacity = 16) {
  return new ColumnStore(ANT_COLUMNS, capacity, { spawnQueueCapacity });
}
/** Spawn `n` workers and commit them. */
function fill(store: ReturnType<typeof ants>, n: number, tick = 0) {
  for (let i = 0; i < n; i++) store.spawn(1, i * 256, 2 * i * 256, 0, 0, 1229, 0);
  store.commit(tick);
}

describe('entity ids', () => {
  it('packs gen * 2^18 + index without going negative', () => {
    expect(NONE).toBe(0);
    expect(makeId(1, 0)).toBe(262_144);
    expect(makeId(1, 5)).toBe(262_149);
    const top = makeId(MAX_ENTITY_GEN, 262_143);
    expect(MAX_ENTITY_GEN).toBe(16_383);
    expect(top).toBe(4_294_967_295);
    expect(idIndex(top)).toBe(262_143);
    expect(idGen(top)).toBe(16_383);
    expect(idGen(makeId(8192, 7))).toBe(8192);
    expect(idIndex(makeId(8192, 7))).toBe(7);
  });
});

describe('column registry layout version 3', () => {
  it('has the ADR-003 columns in order, then scratch', () => {
    expect(SIM_ENTITY_LAYOUT_VERSION).toBe(3);
    const names = ANT_COLUMNS.filter((c) => !('scratch' in c)).map((c) => c.name);
    expect(names).toEqual([
      'gen',
      'flags',
      'kind',
      'nextStepTick',
      'posX',
      'posY',
      'layer',
      'heading',
      'speed',
      'species',
      'caste',
      'size',
      'hp',
      'birthTick',
      'lifespanTicks',
      'crop',
      'reserve',
      'carriedType',
      'carriedAmount',
      'task',
      'taskTarget',
      'taskState',
      'taskTimer',
      'thresholds',
      'homeX',
      'homeY',
      'lastTrail',
      'colony',
      'scentIndex',
      'infection',
      'injury',
      'toxin',
      'broodStage',
      'broodProgress',
      'broodFed',
      'destinedCaste',
      'deathCause',
      'deathTick',
      // layout 3 (ADR-006 section 11.1): columns 39 and 40
      'nest',
      'contactTick',
    ]);
    expect(ANT_COLUMNS.find((c) => c.name === 'nest')).toMatchObject({ type: 'u8' });
    expect(ANT_COLUMNS.find((c) => c.name === 'contactTick')).toMatchObject({ type: 'u32' });
    expect(ANT_COLUMNS.slice(-1)).toMatchObject([{ name: 'stepDt', scratch: true }]);
  });

  it('lives in one ArrayBuffer with 8-byte-aligned columns, 100 hashed bytes per slot', () => {
    const s = ants(1024);
    let hashedBytes = 0;
    for (const c of s.columns) {
      expect(c.offset % 8).toBe(0);
      expect(s.arrays[c.name]?.buffer).toBe(s.buffer);
      expect(s.arrays[c.name]?.byteOffset).toBe(c.offset);
      if (c.hashed) hashedBytes += c.bytes;
    }
    expect(hashedBytes / 1024).toBe(100);
    // columns do not overlap
    const spans = s.columns
      .map((c) => [c.offset, c.offset + c.bytes] as const)
      .sort((a, b) => a[0] - b[0]);
    for (let k = 1; k < spans.length; k++)
      expect((spans[k] as readonly number[])[0]).toBeGreaterThanOrEqual(
        (spans[k - 1] as readonly number[])[1] as number,
      );
  });

  it('keeps hash order (hashed columns in registry order, then scratch) whatever the placement', () => {
    const s = ants(1024);
    const registry = [
      ...ANT_COLUMNS.filter((c) => !('scratch' in c)),
      ...ANT_COLUMNS.filter((c) => 'scratch' in c),
    ].map((c) => c.name);
    expect(s.columns.map((c) => c.name)).toEqual(registry);
  });

  it('places the hot per-tick columns first and off the 4 KiB cache-set stride', () => {
    // capacity 65,536 makes every column start on a 64 KiB multiple without a skew, so the ~16
    // streams of a tick walk all fall in the same L1 and L2 sets
    const s = ants(65_536);
    const hot = s.columns.filter((c) => c.hot);
    expect(hot.map((c) => c.name)).toEqual(
      expect.arrayContaining([
        'flags',
        'kind',
        'layer',
        'posX',
        'posY',
        'task',
        'heading',
        'speed',
      ]),
    );
    const coldStart = Math.min(...s.columns.filter((c) => !c.hot).map((c) => c.offset));
    for (const c of hot) expect(c.offset).toBeLessThan(coldStart);
    const sets = new Set(hot.map((c) => (c.offset % 4096) >> 6));
    expect(sets.size).toBe(hot.length);
    for (const c of s.columns) {
      expect(c.offset % 64).toBe(0);
    }
  });

  it('exposes typed views with the declared types and lanes', () => {
    const s = ants(32);
    expect(s.cols.gen).toBeInstanceOf(Uint16Array);
    expect(s.cols.flags).toBeInstanceOf(Uint8Array);
    expect(s.cols.posX).toBeInstanceOf(Int32Array);
    expect(s.cols.nextStepTick).toBeInstanceOf(Uint32Array);
    expect(s.cols.lastTrail).toBeInstanceOf(Float32Array);
    expect(s.cols.thresholds).toHaveLength(8 * 32);
    expect(s.cols.heading).toHaveLength(32);
  });
});

describe('the nest column (layout 3)', () => {
  it('is 255 (none) on the surface and layer - 2 on a nest layer, unless the spawn names a nest', () => {
    const s = ants();
    s.spawn(1, 0, 0, 0, 0, 0, 0); // surface
    s.spawn(1, 0, 0, 2, 0, 0, 0); // layer 2 = nest row 0
    s.spawn(1, 0, 0, 5, 0, 0, 0); // layer 5 = nest row 3
    s.spawn(2, 0, 0, 0, 0, 0, 0, 7); // a queen on the surface that belongs to nest row 7
    s.commit(0);
    expect([0, 1, 2, 3].map((i) => s.cols.nest[i])).toEqual([255, 0, 3, 7]);
  });

  it('is reset to 0 with the rest of a freed slot and rewritten on reuse', () => {
    const s = ants();
    s.spawn(1, 0, 0, 3, 0, 0, 0);
    s.commit(0);
    expect(s.cols.nest[0]).toBe(1);
    s.kill(0);
    s.commit(1);
    expect(s.cols.nest[0]).toBe(0);
    s.spawn(1, 0, 0, 0, 0, 0, 0);
    s.commit(2);
    expect(s.cols.nest[0]).toBe(255);
  });

  it('contactTick is hashed state, stepDt is scratch', () => {
    const s = ants();
    const byName = new Map(s.columns.map((c) => [c.name, c]));
    expect(byName.get('contactTick')?.hashed).toBe(true);
    expect(byName.get('stepDt')?.hashed).toBe(false);
  });
});

describe('allocation, lowest free index first', () => {
  it('assigns indices 0..n-1 in spawn order with gen 1 and ALIVE', () => {
    const s = ants();
    fill(s, 5, 10);
    expect(s.hwm).toBe(5);
    expect(s.liveCount).toBe(5);
    for (let i = 0; i < 5; i++) {
      expect(s.cols.gen[i]).toBe(1);
      expect(s.cols.flags[i]).toBe(Flag.ALIVE);
      expect(s.cols.kind[i]).toBe(1);
      expect(s.cols.posX[i]).toBe(i * 256);
      expect(s.cols.posY[i]).toBe(2 * i * 256);
      expect(s.cols.speed[i]).toBe(1229);
      expect(s.cols.nextStepTick[i]).toBe(11); // spawned entities step from tick + 1
      expect(s.idOf(i)).toBe(makeId(1, i));
      expect(s.isAlive(s.idOf(i))).toBe(true);
    }
  });

  it('kill marks DYING at once and frees only at commit', () => {
    const s = ants();
    fill(s, 4);
    s.kill(2);
    expect(s.cols.flags[2]! & Flag.DYING).toBe(Flag.DYING);
    expect(s.cols.flags[2]! & Flag.ALIVE).toBe(Flag.ALIVE);
    expect(s.liveCount).toBe(4);
    s.commit(1);
    expect(s.liveCount).toBe(3);
    expect(s.cols.flags[2]).toBe(0);
    expect(s.isAlive(makeId(1, 2))).toBe(false); // stale id
    expect(s.hwm).toBe(4); // never decreases
  });

  it('reuses the lowest freed index with a bumped generation', () => {
    const s = ants();
    fill(s, 6);
    s.kill(4);
    s.kill(1);
    s.kill(3);
    s.commit(1);
    fill(s, 2, 1);
    expect(s.cols.gen[1]).toBe(2);
    expect(s.cols.gen[3]).toBe(2);
    expect(s.cols.gen[4]).toBe(1 + 1); // freed, not yet reused: gen already bumped
    expect(s.cols.flags[1]).toBe(Flag.ALIVE);
    expect(s.cols.flags[3]).toBe(Flag.ALIVE);
    expect(s.cols.flags[4]).toBe(0);
    expect(s.isAlive(makeId(2, 1))).toBe(true);
    expect(s.isAlive(makeId(1, 1))).toBe(false);
    fill(s, 1, 2);
    expect(s.cols.flags[4]).toBe(Flag.ALIVE);
    expect(s.hwm).toBe(6);
  });

  it('a slot freed and reused in the same commit gets a new generation', () => {
    const s = ants();
    fill(s, 3);
    s.kill(0);
    s.spawn(1, 9, 9, 0, 0, 0, 0);
    s.commit(5);
    expect(s.cols.gen[0]).toBe(2);
    expect(s.cols.posX[0]).toBe(9);
    expect(s.cols.flags[0]).toBe(Flag.ALIVE);
  });

  it('zeroes every hashed column and the scratch on free, keeping only the new gen', () => {
    const s = ants();
    fill(s, 2);
    const i = 1;
    for (const c of s.columns) {
      const arr = s.arrays[c.name]!;
      for (let l = 0; l < c.lanes; l++) arr[i * c.lanes + l] = 1;
    }
    s.cols.flags[i] = Flag.ALIVE; // keep it alive for kill
    s.kill(i);
    s.commit(1);
    for (const c of s.columns) {
      const arr = s.arrays[c.name]!;
      for (let l = 0; l < c.lanes; l++) {
        const v = arr[i * c.lanes + l];
        expect(v, `${c.name}[${l}]`).toBe(c.name === 'gen' ? 2 : 0);
      }
    }
  });

  it('wraps the generation 16383 to 1', () => {
    const s = ants();
    fill(s, 1);
    s.cols.gen[0] = MAX_ENTITY_GEN;
    s.kill(0);
    s.commit(1);
    expect(s.cols.gen[0]).toBe(1);
  });

  it('kill is idempotent and ignores dead slots', () => {
    const s = ants();
    fill(s, 2);
    s.kill(0);
    s.kill(0);
    s.commit(1);
    expect(s.liveCount).toBe(1);
    s.kill(0); // already free
    s.commit(2);
    expect(s.liveCount).toBe(1);
    expect(s.cols.gen[0]).toBe(2);
  });

  it('allocates across the 32-slot word boundary lowest first', () => {
    const s = ants(100, 100);
    fill(s, 70);
    s.kill(33);
    s.kill(2);
    s.commit(1);
    fill(s, 2, 1);
    expect(s.cols.flags[2]).toBe(Flag.ALIVE);
    expect(s.cols.flags[33]).toBe(Flag.ALIVE);
    expect(s.hwm).toBe(70);
  });
});

describe('capacity and spawn queue', () => {
  it('rejects spawns beyond capacity deterministically and counts them', () => {
    const s = ants(4, 16);
    fill(s, 6);
    expect(s.liveCount).toBe(4);
    expect(s.spawnsRejected).toBe(2);
    expect(s.hwm).toBe(4);
  });

  it('rejects when the spawn queue is full', () => {
    const s = ants(64, 3);
    expect(s.spawn(1, 0, 0, 0, 0, 0, 0)).toBeGreaterThanOrEqual(0);
    expect(s.spawn(1, 0, 0, 0, 0, 0, 0)).toBeGreaterThanOrEqual(0);
    expect(s.spawn(1, 0, 0, 0, 0, 0, 0)).toBeGreaterThanOrEqual(0);
    expect(s.spawn(1, 0, 0, 0, 0, 0, 0)).toBe(-1);
    expect(s.spawnsRejected).toBe(1);
    s.commit(0);
    expect(s.liveCount).toBe(3);
    expect(s.spawn(1, 0, 0, 0, 0, 0, 0)).toBeGreaterThanOrEqual(0); // queue drained
  });

  it('spawn hook can initialise extra columns from the queue slot args', () => {
    const s = ants();
    s.onSpawn = (index, q) => {
      s.cols.hp[index] = s.spawnArgs[q * 4]!;
    };
    const q = s.spawn(1, 0, 0, 0, 0, 0, 0);
    s.spawnArgs[q * 4] = 77;
    s.commit(0);
    expect(s.cols.hp[0]).toBe(77);
  });

  it('frees before spawning, so spawn order decides the new slot', () => {
    const s = ants(2, 4);
    fill(s, 2);
    s.kill(0);
    s.kill(1);
    s.spawn(2, 1, 1, 0, 0, 0, 0);
    s.commit(1);
    expect(s.cols.kind[0]).toBe(2);
    expect(s.cols.kind[1]).toBe(0);
    expect(s.spawnsRejected).toBe(0);
  });
});

describe('free-list scan hint', () => {
  it('stays correct over random kills and spawns (matches a naive model)', () => {
    const s = ants(200, 200);
    const alive = new Uint8Array(200);
    let x = 12345;
    const next = () => (x = (Math.imul(x, 1103515245) + 12345) >>> 0);
    for (let round = 0; round < 60; round++) {
      for (let k = 0; k < 20; k++) {
        const i = next() % 200;
        if (alive[i] === 1 && (next() & 1) === 0) {
          s.kill(i);
          alive[i] = 2; // dying
        }
      }
      const spawns = next() % 20;
      for (let k = 0; k < spawns; k++) s.spawn(1, 0, 0, 0, 0, 0, 0);
      // model: free dying, then lowest free first
      for (let i = 0; i < 200; i++) if (alive[i] === 2) alive[i] = 0;
      s.commit(round);
      let want = spawns;
      for (let i = 0; i < 200 && want > 0; i++) {
        if (alive[i] === 0) {
          alive[i] = 1;
          want--;
        }
      }
      for (let i = 0; i < 200; i++) {
        expect(s.cols.flags[i]! & Flag.ALIVE, `slot ${i} round ${round}`).toBe(
          alive[i] === 1 ? 1 : 0,
        );
      }
    }
  });
});
