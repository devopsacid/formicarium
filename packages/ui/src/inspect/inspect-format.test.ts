import { en } from '../i18n/en.ts';
import {
  DeathCause,
  FeatureKind,
  ZoneKind,
  fixtureInspectLarva,
  fixtureInspectWorker,
  type InspectInfo,
} from '@formicarium/protocol';
import { describe, expect, it } from 'vitest';
import {
  InspectKind,
  fillPercent,
  formatDays,
  groundView,
  inspectView,
  pileView,
  zoneView,
} from './inspect-format.ts';

const worker = (extra: Partial<InspectInfo> = {}): InspectInfo => ({
  ...fixtureInspectWorker(),
  kind: InspectKind.WORKER,
  ...extra,
});
const byId = (v: ReturnType<typeof inspectView>, id: string) => v.rows.find((r) => r.id === id);

describe('helpers', () => {
  it('fillPercent clamps and guards a zero whole', () => {
    expect(fillPercent(8000, 100000)).toBe(8);
    expect(fillPercent(5, 0)).toBe(0);
    expect(fillPercent(200, 100)).toBe(100);
    expect(fillPercent(-5, 100)).toBe(0);
  });
  it('formatDays divides by 7,200 ticks per game day', () => {
    expect(formatDays(150_000)).toBe('20.8');
    expect(formatDays(0)).toBe('0.0');
    expect(formatDays(-4)).toBe('0.0');
  });
});

describe('inspectView of a worker', () => {
  it('shows caste, task and state, age against lifespan, crop and reserve as percent, carried item', () => {
    const v = inspectView(
      worker({ carriedType: 1, carriedAmount: 20_000, reserve: 5_000, reserveCap: 10_000 }),
      true,
      false,
    );
    expect(v.title).toBe('Worker');
    expect(v.alive).toBe(true);
    expect(byId(v, 'caste')?.value).toBe('Minor worker');
    expect(byId(v, 'task')?.value).toBe('Forage');
    expect(byId(v, 'state')?.value).toBe('Searching');
    expect(byId(v, 'age')?.value).toBe('20.8 of 83.3 days');
    expect(byId(v, 'age')?.percent).toBe(25);
    expect(byId(v, 'crop')).toMatchObject({ value: '8 %', percent: 8 });
    expect(byId(v, 'reserve')).toMatchObject({ value: '50 %', percent: 50 });
    expect(byId(v, 'carrying')?.value).toBe('Sugar (0.02 mg)');
    expect(v.starving).toBe(false);
  });
  it('says Nothing for an empty-handed worker and omits the state of tasks without a table', () => {
    const v = inspectView(worker({ task: 5, taskState: 3 }), true, false);
    expect(byId(v, 'carrying')?.value).toBe('Nothing');
    expect(byId(v, 'task')?.value).toBe('Dig');
    expect(byId(v, 'state')).toBeUndefined();
  });
  it('flags a starving worker only while it lives', () => {
    expect(inspectView(worker(), true, true).starving).toBe(true);
    expect(inspectView(worker(), false, true).starving).toBe(false);
  });
  it('names an unknown kind and cause generically instead of failing', () => {
    expect(inspectView({ ...worker(), kind: 99 }, true, false).title).toBe('Unknown');
    const v = inspectView({ ...worker(), kind: InspectKind.CORPSE, deathCause: 77 }, true, false);
    expect(byId(v, 'cause')?.value).toBe('Unknown');
  });
});

describe('inspectView of brood', () => {
  const larva = (extra: Partial<InspectInfo> = {}): InspectInfo => ({
    ...fixtureInspectLarva(),
    kind: InspectKind.BROOD,
    ...extra,
  });
  it('shows a larva with growth and the protein fed against its need', () => {
    const v = inspectView(larva(), true, false);
    expect(v.title).toBe('Larva');
    expect(byId(v, 'growth')).toMatchObject({ value: '50 %', percent: 50 });
    expect(byId(v, 'protein')?.percent).toBe(40); // 20,000 of 50,000 ng
    expect(byId(v, 'protein')?.value).toBe('0.02 mg of 0.05 mg');
    expect(byId(v, 'task')).toBeUndefined();
    expect(byId(v, 'carrying')).toBeUndefined();
  });
  it('titles eggs and pupae by stage and gives them no protein row', () => {
    expect(inspectView(larva({ broodStage: 0 }), true, false).title).toBe('Egg');
    const pupa = inspectView(larva({ broodStage: 2 }), true, false);
    expect(pupa.title).toBe('Pupa');
    expect(byId(pupa, 'protein')).toBeUndefined();
  });
});

describe('inspectView of the queen and a corpse', () => {
  it('shows the queen with reserve and crop but no task row', () => {
    const v = inspectView(
      worker({
        kind: InspectKind.QUEEN,
        cropCap: 50_000,
        crop: 25_000,
        reserveCap: 1000,
        reserve: 900,
      }),
      true,
      true,
    );
    expect(v.title).toBe('Queen');
    expect(byId(v, 'reserve')?.percent).toBe(90);
    expect(byId(v, 'crop')?.percent).toBe(50);
    expect(byId(v, 'task')).toBeUndefined();
    expect(v.starving).toBe(false); // the card badge is for workers; the queen has a panel status
  });
  it('shows the cause of death of a corpse and no age', () => {
    const v = inspectView(
      worker({ kind: InspectKind.CORPSE, deathCause: DeathCause.AGE }),
      true,
      false,
    );
    expect(v.title).toBe('Corpse');
    expect(byId(v, 'cause')?.value).toBe('Old age');
    expect(byId(v, 'age')).toBeUndefined();
  });
});

describe('pileView and zoneView', () => {
  it('shows food, stock and capacity of a pile', () => {
    const v = pileView({ nutrient: 1, stockUg: 150_000, capUg: 300_000 });
    expect(v.title).toBe('Food pile');
    expect(v.rows[0]?.value).toBe('Prey');
    expect(v.rows[1]).toMatchObject({ value: '150 mg of 300 mg', percent: 50 });
    expect(pileView({ nutrient: 0, stockUg: 0, capUg: 0 }).rows[1]?.percent).toBe(0);
  });
  it('names the zone kind and its size in cm', () => {
    const v = zoneView({ kind: ZoneKind.BROOD, x0: 0, y0: 0, x1: 20 * 256, y1: 7.5 * 256 });
    expect(v.rows[0]?.value).toBe('Brood chamber');
    expect(v.rows[1]?.value).toBe('20 × 7.5 cm');
    expect(zoneView({ kind: 40, x0: 0, y0: 0, x1: 256, y1: 256 }).rows[0]?.value).toBe('General');
  });
});

describe('groundView', () => {
  it('names the surface kind through the surface keys and has no water row when dry', () => {
    const v = groundView(FeatureKind.MOSS, 0);
    expect(v.title).toBe(en['inspect.ground.title']);
    expect(v.rows).toHaveLength(1);
    expect(v.rows[0]).toMatchObject({ id: 'surface', value: en['surface.moss'], raw: 5 });
  });

  it('adds the water depth in cm when wet (1 hq = 0.025 cm)', () => {
    const v = groundView(FeatureKind.WATER, 400);
    const w = v.rows.find((r) => r.id === 'water');
    expect(w).toMatchObject({ raw: 400 });
    expect(w?.value).toBe(en['inspect.ground.depthValue'].replace('{value}', '10.0'));
  });

  it('falls back to bare soil for an unknown kind id', () => {
    expect(groundView(60, 0).rows[0]?.value).toBe(en['surface.bare']);
  });
});
