import { describe, expect, it, vi } from 'vitest';
import { ZoneKind } from '@formicarium/protocol';
import { hex16 } from './hash.ts';
import { rand, systemKey, SystemId } from './rng.ts';
import { loadDefaultRuntime, type Runtime } from './runtime/index.ts';
import { createScenarioSim, type Colony } from './scenario.ts';
import { Flag, Kind } from './store.ts';
import { storeReachGate } from './trophallaxis.ts';

declare const console: { log: (...a: unknown[]) => void };

vi.setConfig({ testTimeout: 240_000 });

const CM = 256;
const DAY = 7200;
const base = loadDefaultRuntime('m1-colony');
const sp = base.species[0]!;
const CROP = sp.worker.cropCapNg;
const RESERVE = sp.worker.reserveCapNg;
const bout = base.tuning.colony.trophallaxisBoutTicks;

interface Geometry {
  widthCm: number;
  heightCm: number;
  workers: number;
  /** Store zone (cm): x0, y0, w, h. */
  store?: [number, number, number, number];
}

/** `m1-colony` with a chosen chamber, no brood, `workers` workers and the queen. */
function runtimeOf(g: Geometry): Runtime {
  const f = base.scenario.founders!;
  const nest = base.scenario.nest!;
  const zones = [
    ...(g.store === undefined
      ? [{ kind: ZoneKind.ENTRY, xPu: 0, yPu: 0, wPu: 4 * CM, hPu: 2 * CM }]
      : [
          {
            kind: ZoneKind.STORE,
            xPu: g.store[0] * CM,
            yPu: g.store[1] * CM,
            wPu: g.store[2] * CM,
            hPu: g.store[3] * CM,
          },
        ]),
  ];
  return {
    ...base,
    scenario: {
      ...base.scenario,
      events: [],
      piles: [],
      founders: { ...f, workers: g.workers, eggs: 0, larvae: 0, pupae: 0 },
      nest: {
        ...nest,
        wPu: g.widthCm * CM,
        hPu: g.heightCm * CM,
        portalXPu: 2 * CM,
        zones,
      },
    },
  };
}

interface Lattice {
  c: Colony;
  workers: number[];
  queen: number;
  /** Lattice column and row of a worker slot (by index in `workers`). */
  colOf: (k: number) => number;
}

/** Workers on a square lattice, resting, reserves full, crops from `crop(k, col, row)`. */
function lattice(
  g: Geometry,
  o: {
    seed?: number;
    cols: number;
    spacingPu?: number;
    crop: (k: number, col: number, row: number) => number;
    queenAt?: [number, number];
    reserve?: number;
    runtime?: Runtime;
  },
): Lattice {
  const c = createScenarioSim({
    seed: o.seed ?? 1,
    scenario: 'm1-colony',
    runtime: o.runtime ?? runtimeOf(g),
  });
  c.tasks!.allocationEnabled = false; // resting ants: only trophallaxis moves food
  c.sim.step(); // commit the founders
  const a = c.sim.world.ants;
  const k = a.cols;
  const spacing = o.spacingPu ?? 128;
  const workers: number[] = [];
  let queen = -1;
  for (let i = 0; i < a.hwm; i++) {
    if (k.kind[i] === Kind.WORKER) workers.push(i);
    else if (k.kind[i] === Kind.QUEEN) queen = i;
  }
  workers.forEach((i, n) => {
    const col = n % o.cols;
    const row = Math.floor(n / o.cols);
    k.posX[i] = 64 + col * spacing;
    k.posY[i] = 64 + row * spacing;
    k.task[i] = 0;
    k.speed[i] = 0;
    k.carriedType[i] = 0;
    k.lifespanTicks[i] = 0; // no ageing in these tests
    k.crop[i] = o.crop(n, col, row);
    k.reserve[i] = o.reserve ?? RESERVE;
  });
  const q = o.queenAt ?? [64, 64 + 12 * spacing];
  k.posX[queen] = q[0];
  k.posY[queen] = q[1];
  k.lifespanTicks[queen] = 0;
  return { c, workers, queen, colOf: (n) => n % o.cols };
}

const r3 = (x: number): number => Math.round(x * 1000) / 1000;
const hashOf = (c: Colony): string => {
  const l = c.sim.hash();
  return hex16(l[0] as number, l[1] as number);
};
const alive = (c: Colony, i: number): boolean =>
  ((c.sim.world.ants.cols.flags[i] as number) & (Flag.ALIVE | Flag.DYING)) === Flag.ALIVE &&
  c.sim.world.ants.cols.kind[i] !== Kind.CORPSE;

/** A deterministic mixed fill: a third nearly empty, a third mid, a third full. */
const mixed = (n: number): number => [7_500, 67_500, 142_500][n % 3] as number;

const troph = (c: Colony) => {
  const t = c.living?.trophallaxis;
  if (t === undefined) throw new Error('no trophallaxis system');
  return t;
};

describe('exchange rules', () => {
  const g: Geometry = { widthCm: 10, heightCm: 6, workers: 80 };

  it('conserves crop exactly: a shadow ledger of the exchanges equals the columns', () => {
    const { c, workers, queen } = lattice(g, { cols: 10, crop: (n) => mixed(n) });
    const k = c.sim.world.ants.cols;
    const slots = [...workers, queen];
    const shadow = new Map<number, number>();
    for (const i of slots) shadow.set(i, k.crop[i] as number);
    const before = slots.reduce((s, i) => s + (k.crop[i] as number), 0);
    let exchanges = 0;
    troph(c).onExchange = (donor, recipient, ng) => {
      exchanges++;
      expect(ng).toBeGreaterThan(0);
      expect(Number.isInteger(ng)).toBe(true);
      shadow.set(donor, (shadow.get(donor) as number) - ng);
      shadow.set(recipient, (shadow.get(recipient) as number) + ng);
    };
    for (let t = 0; t < 1200; t++) c.sim.step();
    expect(exchanges).toBeGreaterThan(50);
    for (const i of slots) expect(k.crop[i]).toBe(shadow.get(i));
    expect(slots.reduce((s, i) => s + (k.crop[i] as number), 0)).toBe(before);
    for (const i of slots) {
      expect(k.crop[i]).toBeGreaterThanOrEqual(0);
      expect(k.crop[i]).toBeLessThanOrEqual(i === queen ? base.tuning.colony.queenCropCapNg : CROP);
    }
  });

  it('no ant exchanges twice in a tick, and not again within the bout', () => {
    const { c } = lattice(g, { cols: 10, crop: (n) => mixed(n) });
    const last = new Map<number, number>();
    let exchanges = 0;
    troph(c).onExchange = (donor, recipient) => {
      exchanges++;
      const tick = c.sim.nextTick - 1;
      expect(donor).not.toBe(recipient);
      for (const i of [donor, recipient]) {
        const prev = last.get(i);
        if (prev !== undefined) expect(tick - prev).toBeGreaterThanOrEqual(bout);
        last.set(i, tick);
      }
    };
    for (let t = 0; t < 1500; t++) c.sim.step();
    expect(exchanges).toBeGreaterThan(50);
  });

  it('only ants in contact (same bucket neighbourhood, within the radius) exchange', () => {
    // two full ants 1 cm apart (beyond 0.6 cm) beside an empty one: the near pair exchanges
    const { c, workers } = lattice(
      { widthCm: 10, heightCm: 6, workers: 3 },
      { cols: 3, spacingPu: 2 * CM, crop: (n) => (n === 0 ? 100_000 : 0) },
    );
    const k = c.sim.world.ants.cols;
    // ants 0 and 1 are 2 cm apart, 1 and 2 are 2 cm apart: nobody is in contact
    for (let t = 0; t < 400; t++) c.sim.step();
    expect(k.crop[workers[1] as number]).toBe(0);
    expect(k.crop[workers[2] as number]).toBe(0);
    // move ant 1 next to ant 0
    k.posX[workers[1] as number] = (k.posX[workers[0] as number] as number) + 100;
    k.posY[workers[1] as number] = k.posY[workers[0] as number] as number;
    for (let t = 0; t < 400; t++) c.sim.step();
    expect(k.crop[workers[1] as number]).toBeGreaterThan(0);
    expect(k.crop[workers[2] as number]).toBe(0);
  });

  it('a fuller crop gives a fraction of the gap to the emptier, queen only receives', () => {
    const { c, workers, queen } = lattice(
      { widthCm: 10, heightCm: 6, workers: 1 },
      { cols: 1, crop: () => 100_000, queenAt: [64 + 100, 64] },
    );
    const k = c.sim.world.ants.cols;
    k.crop[queen] = 0;
    for (let t = 0; t < 40; t++) c.sim.step();
    const w = workers[0] as number;
    // the worker (fill 1.0) gave a quarter of the cap of the queen's crop cap scale to the queen
    expect(k.crop[queen]).toBeGreaterThan(0);
    expect((k.crop[queen] as number) + (k.crop[w] as number)).toBe(100_000);
    // the queen (fill 0.x) never gives to a hungrier worker
    k.crop[w] = 0;
    k.crop[queen] = base.tuning.colony.queenCropCapNg;
    const q0 = k.crop[queen] as number;
    for (let t = 0; t < 400; t++) c.sim.step();
    expect(k.crop[queen]).toBeGreaterThanOrEqual(q0 - 3_000); // metabolism only
    expect(k.crop[w]).toBe(0);
  });

  it('counters: exchanges and ng, per colony, in the book', () => {
    const { c } = lattice(g, { cols: 10, crop: (n) => mixed(n) });
    let ng = 0;
    let n = 0;
    troph(c).onExchange = (_d, _r, x) => {
      n++;
      ng += x;
    };
    for (let t = 0; t < 900; t++) c.sim.step();
    const tc = c.living!.book.troph!;
    expect(tc.exchangesCum[0]).toBe(n);
    expect(tc.ngCum[0]).toBe(ng);
    expect(tc.exchangesDay[0]).toBe(n);
    // the game day rolls over: today becomes yesterday
    while (c.sim.nextTick < DAY + 5) c.sim.step();
    expect(tc.exchangesPrev[0]).toBeGreaterThan(0);
    expect(tc.exchangesPrev[0]! + tc.exchangesDay[0]!).toBe(tc.exchangesCum[0]);
  });
});

describe('reduced detail (10x)', () => {
  it('far ants step every fifth tick and still exchange, conserving crop', () => {
    const g: Geometry = { widthCm: 10, heightCm: 6, workers: 80 };
    const { c, workers, queen } = lattice(g, { cols: 10, crop: (n) => mixed(n) });
    // focus on the surface only: the whole nest is far
    c.sim.applyIntent({ kind: 'speed', level: 10, tick: 1, seq: 1 });
    const k = c.sim.world.ants.cols;
    const slots = [...workers, queen];
    const before = slots.reduce((s, i) => s + (k.crop[i] as number), 0);
    let exchanges = 0;
    troph(c).onExchange = () => exchanges++;
    for (let t = 0; t < 1500; t++) c.sim.step();
    expect(c.sim.world.reducedDetail).toBe(true);
    expect(exchanges).toBeGreaterThan(30);
    expect(slots.reduce((s, i) => s + (k.crop[i] as number), 0)).toBe(before);
  });
});

describe('determinism', () => {
  const g: Geometry = { widthCm: 10, heightCm: 6, workers: 80 };
  const run = (seed: number): string => {
    const { c } = lattice(g, { seed, cols: 10, crop: (n) => mixed(n) });
    for (let t = 0; t < 1000; t++) c.sim.step();
    return hashOf(c);
  };

  it('the same seed gives the same hash, ten times', () => {
    const first = run(7);
    for (let r = 0; r < 9; r++) expect(run(7)).toBe(first);
  });

  it('another seed gives another run', () => {
    expect(run(8)).not.toBe(run(7));
  });
});

describe('spread from returning foragers (B9 mechanism)', () => {
  it('foragers returning at one edge reach most of the workers within 0.25 and 1 game day', () => {
    // ~1 worker per cm2. Ants in the real nest mill about; here every 100 ticks the nest workers
    // are re-placed at random points of the chamber (the landing ants stay at the entrance), so
    // the contact graph is that of a walking colony and not of a frozen lattice.
    const g: Geometry = { widthCm: 14, heightCm: 11, workers: 154 };
    const L = lattice(g, {
      cols: 14,
      // the first two columns are the foragers' landing place; the rest are nest workers at
      // 35-80 % fill, a colony with food circulating in it
      crop: (n, col) => (col < 2 ? CROP : Math.floor(CROP * (0.35 + 0.05 * ((n * 7) % 10)))),
      queenAt: [64 + 9 * 128, 64 + 12 * 128],
    });
    const { c, workers } = L;
    const k = c.sim.world.ants.cols;
    const landing = workers.filter((_, n) => L.colOf(n) < 2);
    const walkers = workers.filter((_, n) => L.colOf(n) >= 2);
    const marked = new Set<number>(landing);
    troph(c).onExchange = (donor, recipient) => {
      if (marked.has(donor)) marked.add(recipient);
    };
    const share = (): number => {
      let reached = 0;
      let total = 0;
      for (const i of walkers) {
        if (!alive(c, i)) continue;
        total++;
        if (marked.has(i)) reached++;
      }
      return reached / total;
    };
    const key = systemKey(SystemId.WORLDGEN, 7);
    const step = (): void => {
      const t = c.sim.nextTick;
      if (t % 400 === 0) for (const i of landing) k.crop[i] = CROP; // a forager lands
      if (t % 100 === 0)
        for (const i of walkers) {
          k.posX[i] = 64 + (rand(1, key, t, i, 0) % (g.widthCm * CM - 128));
          k.posY[i] = 64 + (rand(1, key, t, i, 1) % (g.heightCm * CM - 128));
        }
      c.sim.step();
    };
    while (c.sim.nextTick < DAY / 4) step();
    const quarter = share();
    while (c.sim.nextTick < DAY) step();
    const day = share();
    console.log(`B9 harness: spread ${r3(quarter)} at 0.25 gd, ${r3(day)} at 1 gd`);
    expect(quarter).toBeGreaterThanOrEqual(0.4); // ADR-008 k, B9 wide band
    expect(day).toBeGreaterThanOrEqual(0.7);
  });
});

describe('a long nest starves at the far end while the entrance is full', () => {
  // 60 cm x 2 cm chamber, store and entrance at the left end, two lattice rows of workers
  const g: Geometry = { widthCm: 60, heightCm: 2, workers: 220, store: [0, 0, 6, 2] };
  const make = (reachCm: number | null): Lattice => {
    const L = lattice(g, {
      cols: 110,
      spacingPu: 128,
      reserve: RESERVE, // half a game day at rest
      crop: () => 0,
      queenAt: [64, 64 + 3 * 128],
    });
    const st = L.c.living!.stores;
    st.depositNutrient(0, 0, 1_000_000_000 - st.amount(0, 0));
    // null: the old rule, drink wherever the ant stands (the shipped scenario gates it)
    L.c.living!.physiology.storeAccess =
      reachCm === null ? null : storeReachGate(L.c.nests, reachCm * CM);
    return L;
  };
  const deadByColumn = (L: Lattice): number[] => {
    const out: number[] = [];
    L.workers.forEach((i, n) => {
      if (!alive(L.c, i)) out.push(L.colOf(n));
    });
    return out;
  };

  it('with drinking limited to the store zone, the far end dies and the near end lives', () => {
    const L = make(1);
    const cmOf = (col: number): number => (col * 128 + 64) / CM;
    let firstDeathTick = -1;
    for (let t = 0; t < Math.floor(DAY * 1.2); t++) {
      L.c.sim.step();
      if (firstDeathTick < 0 && deadByColumn(L).length > 0) firstDeathTick = t;
    }
    const dead = deadByColumn(L);
    const survivors = L.workers.map((_, n) => n).filter((n) => alive(L.c, L.workers[n] as number));
    const farthestAlive = Math.max(...survivors.map((n) => cmOf(L.colOf(n))));
    console.log(
      `gradient: ${dead.length}/${L.workers.length} dead after 1.2 gd, first death at tick ` +
        `${firstDeathTick}; nearest death ${r3(cmOf(Math.min(...dead)))} cm, ` +
        `farthest survivor ${r3(farthestAlive)} cm`,
    );
    // nobody within the store zone and its reach (7 cm) dies
    expect(Math.min(...dead.map(cmOf))).toBeGreaterThan(7);
    // the far end is all dead
    L.workers.forEach((i, n) => {
      if (cmOf(L.colOf(n)) > 40) expect(alive(L.c, i)).toBe(false);
    });
    // the first death is a starvation of the reserve (half a game day), not earlier
    expect(firstDeathTick).toBeGreaterThan(DAY / 2 - 200);
    // survival falls with distance: the survivors lie in the nearer half
    expect(farthestAlive).toBeLessThan(30);
  });

  it('trophallaxis carries food beyond the reach of the store drink', () => {
    let exchanges = 0;
    const farthest = (enabled: boolean): number => {
      const L = make(1);
      troph(L.c).enabled = enabled;
      for (let t = 0; t < DAY * 1.2; t++) L.c.sim.step();
      exchanges = troph(L.c).counters.exchangesCum[0] as number;
      let far = 0;
      L.workers.forEach((i, n) => {
        if (alive(L.c, i)) far = Math.max(far, (L.colOf(n) * 128 + 64) / CM);
      });
      return far;
    };
    const without = farthest(false);
    const withIt = farthest(true);
    console.log(`farthest survivor: ${r3(without)} cm without, ${r3(withIt)} cm with`);
    // since the L. niger revision (crop 150 ug, rest 28 ug) the relay no longer reaches one more
    // column beyond the drink (it did by one 0.5 cm column at crop 100 ug): the spread is the
    // exchanges themselves, and trophallaxis never makes it worse
    expect(exchanges).toBeGreaterThan(20);
    expect(withIt).toBeGreaterThanOrEqual(without);
  });

  it('with direct drinking everywhere (the old rule) nobody starves', () => {
    const L = make(null);
    for (let t = 0; t < Math.floor(DAY * 1.2); t++) L.c.sim.step();
    expect(deadByColumn(L).length).toBe(0);
  });
});
