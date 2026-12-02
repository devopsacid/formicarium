import { describe, expect, it, vi } from 'vitest';
import { PolicyKey } from '@formicarium/protocol';
import {
  LANE_COUNT,
  Lane,
  ageBiasQ8,
  engagementQ16,
  forageRoomQ8,
  forageTripCapQ8,
  preyNeedQ8,
  trailWeightsQ8,
  type AgeBounds,
} from './allocation.ts';
import { DeathCause } from '@formicarium/protocol';
import type { TickContext } from './scheduler.ts';
import { Kind } from './store.ts';
import { Carried, ForageState, IdleState, TaskId } from './tasks.ts';
import { DAY, colonyOf, hashOf, run, slotsOf, variant, workersOf } from './nest-test-util.ts';

vi.setConfig({ testTimeout: 120_000 });

const B = 48;
const AGES: AgeBounds = { callow: 2762, nurseEnd: 16570, forageStart: 33140 };

describe('engagement curve s^n / (s^n + theta^n)', () => {
  it('is 0 without a stimulus, 1/2 at s = theta and 0.68 at s = 255, theta = 176', () => {
    expect(engagementQ16(0, 128, 2)).toBe(0);
    expect(engagementQ16(128, 128, 2)).toBe(32_768);
    const p = engagementQ16(255, 176, 2) / 65_536;
    expect(p).toBeGreaterThan(0.67);
    expect(p).toBeLessThan(0.69);
  });
  it('rises with the stimulus and falls with the threshold', () => {
    let last = -1;
    for (let s = 0; s <= 255; s += 15) {
      const p = engagementQ16(s, 128, 2);
      expect(p).toBeGreaterThanOrEqual(last);
      last = p;
    }
    expect(engagementQ16(128, 88, 2)).toBeGreaterThan(engagementQ16(128, 168, 2));
  });
});

describe('age bias (ADR-008 e.3)', () => {
  const at = (lane: number, age: number): number => ageBiasQ8(lane, age, AGES, B, 96);
  it('young workers lean to nursing, old workers to foraging', () => {
    expect(at(Lane.NURSE, 10_000)).toBe(-B);
    expect(at(Lane.FORAGE, 10_000)).toBe(B);
    expect(at(Lane.NURSE, 40_000)).toBe(B);
    expect(at(Lane.FORAGE, 40_000)).toBe(-B);
    // the middle tasks lean the other way in the middle
    expect(at(Lane.UNDERTAKE, 10_000)).toBe(B / 2);
    expect(at(Lane.UNDERTAKE, 25_000)).toBeLessThan(B / 2);
    expect(at(Lane.UNDERTAKE, 40_000)).toBe(B / 2);
  });
  it('ramps linearly between the nurse end and the forage start', () => {
    const mid = (AGES.nurseEnd + AGES.forageStart) >> 1;
    expect(Math.abs(at(Lane.NURSE, mid))).toBeLessThanOrEqual(1);
    expect(Math.abs(at(Lane.FORAGE, mid))).toBeLessThanOrEqual(1);
    expect(at(Lane.NURSE, AGES.nurseEnd)).toBe(-B);
    expect(at(Lane.NURSE, AGES.forageStart)).toBe(B);
  });
  it('a callow worker is held back from everything but nursing', () => {
    expect(at(Lane.NURSE, 1000)).toBe(-B);
    expect(at(Lane.FORAGE, 1000)).toBe(B + 96);
    expect(at(Lane.UNDERTAKE, 1000)).toBe(B / 2 + 96);
  });
});

/** A 40-worker colony without brood or queen: the engagement rule in isolation. */
function pool(workers = 40, seed = 1) {
  const c = colonyOf(
    variant({ workers, queens: 0, eggs: 0, larvae: 0, pupae: 0, piles: false }),
    seed,
  );
  c.allocation!.freezeStimuli = true;
  return c;
}

describe('engagement of idle workers', () => {
  it('follows s^2 / (s^2 + theta^2) per worker, within sampling error', () => {
    const c = pool(60);
    const a = c.allocation!;
    for (const s of [60, 128, 220]) {
      const cc = pool(60, s);
      const aa = cc.allocation!;
      aa.setStimulus(0, Lane.FORAGE, s);
      const tick0 = cc.sim.nextTick;
      let expectN = 0;
      let variance = 0;
      for (const i of workersOf(cc)) {
        // the evaluation draws the engagement probability at its own tick: use the mean over
        // the window, theta is constant while the policy bias is 0
        const p = engagementQ16(s, aa.theta(i, Lane.FORAGE, tick0), 2) / 65_536;
        expectN += p;
        variance += p * (1 - p);
      }
      run(cc, 10);
      const got = workersOf(cc).filter(
        (i) => cc.sim.world.ants.cols.task[i] === TaskId.FORAGE,
      ).length;
      expect(Math.abs(got - expectN)).toBeLessThan(4 * Math.sqrt(variance) + 0.5);
    }
    expect(a).toBeDefined();
  });

  it('engages nobody when every stimulus is 0', () => {
    const c = pool(40);
    run(c, 100);
    for (const i of workersOf(c)) expect(c.sim.world.ants.cols.task[i]).toBe(TaskId.IDLE);
  });

  it('a waiting nurse (FETCH) or undertaker (SEEK) is evaluable and quits without stimulus', () => {
    const c = pool(40);
    const a = c.allocation!;
    const cols = c.sim.world.ants.cols;
    const ws = workersOf(c);
    for (const i of ws.slice(0, 20)) c.tasks!.setTask(i, TaskId.UNDERTAKE, 0);
    a.setStimulus(0, Lane.UNDERTAKE, 0);
    run(c, 10);
    for (const i of ws.slice(0, 20)) expect(cols.task[i]).toBe(TaskId.IDLE);
    for (const i of ws.slice(0, 20)) expect(cols.taskState[i]).toBe(IdleState.REST);
  });

  it('a nurse that seeks with a portion and no target is evaluable too: it quits and the portion goes back', () => {
    const c = pool(20);
    const cols = c.sim.world.ants.cols;
    const ws = workersOf(c);
    c.allocation!.setStimulus(0, Lane.NURSE, 0);
    const store0 = c.nests.storePrey[0] as number;
    for (const i of ws) {
      c.tasks!.setTask(i, TaskId.NURSE, 1); // SEEK
      cols.carriedType[i] = Carried.PREY_PORTION;
      cols.carriedAmount[i] = 15_000;
    }
    run(c, 10);
    for (const i of ws) {
      expect(cols.task[i]).toBe(TaskId.IDLE);
      expect(cols.carriedType[i]).toBe(Carried.NONE);
    }
    expect((c.nests.storePrey[0] as number) - store0).toBe(15_000 * ws.length);
  });

  it('keeps an engaged worker while the stimulus stays above its threshold, bar the quit draw', () => {
    const c = pool(60);
    const a = c.allocation!;
    const cols = c.sim.world.ants.cols;
    const ws = workersOf(c);
    for (const i of ws) c.tasks!.setTask(i, TaskId.UNDERTAKE, 0);
    a.setStimulus(0, Lane.UNDERTAKE, 255);
    run(c, 100); // 10 evaluations at a quit probability of 0.008 each
    const kept = ws.filter((i) => cols.task[i] === TaskId.UNDERTAKE).length;
    // thresholds of the middle lane stay under 255 - 16 for nearly everybody
    expect(kept).toBeGreaterThan(40);
    expect(kept).toBeLessThanOrEqual(60);
  });
});

describe('taskQuitPerEvaluationProb', () => {
  it('is the share of engaged workers that quit at one evaluation (0.007: neither 0 nor 0.05)', () => {
    const n = 3000;
    let quit = 0;
    for (const seed of [1, 2]) {
      const c = pool(n / 2, seed);
      const cols = c.sim.world.ants.cols;
      const ws = workersOf(c);
      // a stimulus of 255 keeps every worker above its threshold: only the quit draw can end it
      for (const i of ws) c.tasks!.setTask(i, TaskId.UNDERTAKE, 0);
      c.allocation!.setStimulus(0, Lane.UNDERTAKE, 255);
      run(c, 10); // one evaluation each (period 10); a quitter stays idle until the next one
      quit += ws.filter((i) => cols.task[i] !== TaskId.UNDERTAKE).length;
    }
    // 0.007 x 3,000 = 21 (sd 4.6); 0.05 would give 150, 0 would give 0
    expect(quit).toBeGreaterThan(8);
    expect(quit).toBeLessThan(40);
  });
});

describe('forager decision after a trip (quit or continue)', () => {
  const ctxOf = (c: ReturnType<typeof pool>, tick: number): TickContext => ({
    tick,
    seed: c.sim.world.seed,
    reducedDetail: false,
    focus: c.sim.world.focus,
  });

  it('continues about 90 % of the trips while the stimulus is high', () => {
    const c = pool(1);
    const a = c.allocation!;
    a.setStimulus(0, Lane.FORAGE, 255);
    const cols = c.sim.world.ants.cols;
    const [w] = workersOf(c);
    // an old, forage-leaning worker: thresholds far below 255
    cols.birthTick[w!] = -(AGES.forageStart + 5000);
    let kept = 0;
    const n = 2000;
    for (let t = 0; t < n; t++) {
      c.tasks!.setTask(w!, TaskId.FORAGE, ForageState.UNLOAD);
      c.tasks!.afterTrip(w!, ctxOf(c, 1000 + t));
      if (cols.task[w!] === TaskId.FORAGE) {
        expect(cols.taskState[w!]).toBe(ForageState.LEAVE);
        kept++;
      }
    }
    expect(kept / n).toBeGreaterThan(0.87);
    expect(kept / n).toBeLessThan(0.93);
  });

  it('quits when the stimulus is under its threshold, whatever the draw', () => {
    const c = pool(1);
    c.allocation!.setStimulus(0, Lane.FORAGE, 0);
    const cols = c.sim.world.ants.cols;
    const [w] = workersOf(c);
    for (let t = 0; t < 50; t++) {
      c.tasks!.setTask(w!, TaskId.FORAGE, ForageState.UNLOAD);
      c.tasks!.afterTrip(w!, ctxOf(c, 1000 + t));
      expect(cols.task[w!]).toBe(TaskId.IDLE);
    }
  });
});

describe('stimuli (ADR-008 e.2)', () => {
  const fed = () => {
    const c = colonyOf(
      variant({ workers: 10, queens: 0, eggs: 0, larvae: 0, pupae: 0, piles: false }),
    );
    c.allocation!.nurse = null;
    return c;
  };

  it('forage need is high with an empty sugar store and zero with a full buffer and full crops', () => {
    const c = fed();
    const cols = c.sim.world.ants.cols;
    const sp = c.runtime!.species[0]!;
    for (const i of workersOf(c)) cols.crop[i] = sp.worker.cropCapNg;
    run(c, 10);
    expect(c.allocation!.stimulus(0, Lane.FORAGE)).toBeGreaterThan(200);
    c.nests.storeSugar[0] = 10_000_000_000;
    for (const i of workersOf(c)) cols.crop[i] = sp.worker.cropCapNg;
    run(c, 10);
    expect(c.allocation!.stimulus(0, Lane.FORAGE)).toBe(0);
  });

  it('empty crops do not send foragers out while the store holds the buffer (the ants drink there)', () => {
    const c = fed();
    const cols = c.sim.world.ants.cols;
    c.nests.storeSugar[0] = 10_000_000_000;
    for (const i of workersOf(c)) cols.crop[i] = 0;
    run(c, 10);
    expect(c.allocation!.stimulus(0, Lane.FORAGE)).toBe(0);
  });

  it('forage need falls as the store fills towards the buffer', () => {
    const c = fed();
    const cols = c.sim.world.ants.cols;
    const sp = c.runtime!.species[0]!;
    run(c, 20); // whole windows
    const buffer = c.allocation!.sugarBufferNg(0);
    expect(buffer).toBeGreaterThan(100_000);
    let last = 256;
    for (const f of [0, 0.25, 0.5, 0.75, 1]) {
      c.nests.storeSugar[0] = Math.floor(buffer * f);
      for (const i of workersOf(c)) cols.crop[i] = sp.worker.cropCapNg;
      run(c, 10);
      const s = c.allocation!.stimulus(0, Lane.FORAGE);
      expect(s).toBeLessThanOrEqual(last);
      last = s;
    }
    expect(last).toBe(0);
  });

  it('undertake stimulus counts cue-active corpses in the nest per undertaker', () => {
    const c = fed();
    run(c, 10);
    expect(c.allocation!.stimulus(0, Lane.UNDERTAKE)).toBe(0);
    const [a, b] = workersOf(c);
    c.tasks!.allocationEnabled = false; // keep them where they are
    c.death!.die(a!, DeathCause.AGE);
    run(c, 640);
    c.tasks!.allocationEnabled = true;
    run(c, 20); // one whole window
    // one cue corpse, no undertaker: 1 / (1 * corpsesPerUndertaker 2) = 0.5
    expect(c.allocation!.stimulus(0, Lane.UNDERTAKE)).toBe(127);
    expect(b).toBeDefined();
  });

  it('guard, dig and the reserved lanes stay at 0 in M1', () => {
    const c = fed();
    run(c, 20);
    for (const lane of [Lane.GUARD, Lane.DIG, Lane.STORE, Lane.SCOUT, Lane.FIGHT])
      expect(c.allocation!.stimulus(0, lane)).toBe(0);
    expect(LANE_COUNT).toBe(8);
  });
});

describe('policy bias ramp (ADR-008 g.2)', () => {
  it('moves the effective bias to the target with a time constant of one game day', () => {
    const c = pool(2);
    const a = c.allocation!;
    a.setPolicy(0, PolicyKey.FORAGE_BIAS, 100);
    expect(a.biasTargetQ8(0, Lane.FORAGE)).toBe(-40);
    expect(a.biasEffQ16(0, Lane.FORAGE)).toBe(0);
    run(c, DAY);
    const v = a.biasEffQ16(0, Lane.FORAGE) / 256 / -40; // fraction of the target after one day
    expect(v).toBeGreaterThan(0.6);
    expect(v).toBeLessThan(0.66);
    run(c, 4 * DAY);
    expect(a.biasEffQ16(0, Lane.FORAGE) / 256).toBeLessThan(-39);
    expect(a.biasEffQ16(0, Lane.NURSE)).toBe(0);
  });

  it('lowers the threshold of the lane by the effective bias', () => {
    const c = pool(2);
    const a = c.allocation!;
    const [w] = workersOf(c);
    const t0 = a.theta(w!, Lane.FORAGE, c.sim.nextTick);
    a.setPolicy(0, PolicyKey.FORAGE_BIAS, 100);
    run(c, 6 * DAY);
    expect(t0 - a.theta(w!, Lane.FORAGE, c.sim.nextTick)).toBeGreaterThanOrEqual(39);
  });

  it('a negative slider raises the threshold; the caste sliders are stored only', () => {
    const c = pool(2);
    const a = c.allocation!;
    a.setPolicy(0, PolicyKey.NURSE_BIAS, -50);
    expect(a.biasTargetQ8(0, Lane.NURSE)).toBe(20);
    a.setPolicy(0, PolicyKey.CASTE_MAJOR_PCT, 30);
    expect(a.policy(0, PolicyKey.CASTE_MAJOR_PCT)).toBe(30);
  });

  it('policy state is hashed', () => {
    const a = pool(2);
    const b = pool(2);
    expect(hashOf(a)).toBe(hashOf(b));
    a.allocation!.setPolicy(0, PolicyKey.RISK, 5);
    expect(hashOf(a)).not.toBe(hashOf(b));
  });
});

describe('allocation off', () => {
  it('leaves workers resting', () => {
    const c = colonyOf(variant({ workers: 10, piles: false }));
    c.tasks!.allocationEnabled = false;
    run(c, 300);
    for (const i of workersOf(c)) expect(c.sim.world.ants.cols.task[i]).toBe(TaskId.IDLE);
    expect(slotsOf(c, Kind.WORKER)).toHaveLength(10);
  });
});

describe('prey need is demand-proportional and bounded (forage-need lane)', () => {
  const PORTION = 10_000;
  const need = (hungry: number, workers: number, preyNg: number) =>
    preyNeedQ8(hungry, workers, preyNg, PORTION, 128, 3);

  it('does not saturate on a handful of hungry larvae in a larger colony', () => {
    expect(need(11, 10, 0)).toBeGreaterThan(0);
    expect(need(11, 200, 0)).toBeLessThan(40);
    expect(need(11, 100, 0)).toBeLessThan(need(11, 20, 0));
  });
  it('grows with the hungry larvae per worker and reaches 255 only at the saturation ratio', () => {
    expect(need(0, 50, 0)).toBe(0);
    expect(need(10, 50, 0)).toBeLessThan(need(20, 50, 0));
    expect(need(25, 50, 0)).toBe(255); // 0.5 per worker = 128 / 256
    expect(need(500, 50, 0)).toBe(255);
  });
  it('falls with the prey store, to 0 once it covers the hungry larvae', () => {
    let last = 256;
    for (const f of [0, 0.25, 0.5, 0.75, 1]) {
      const v = need(20, 50, Math.floor(20 * 3 * PORTION * f));
      expect(v).toBeLessThanOrEqual(last);
      last = v;
    }
    expect(last).toBe(0);
  });
  it('never throws on an empty colony', () => {
    expect(need(5, 0, 0)).toBeLessThanOrEqual(255);
  });
});

describe('need-weighted trail deposit weights (ADR-008 a.5)', () => {
  it('the nutrient in deficit gets the full trail, the other is scaled by relative need', () => {
    expect(trailWeightsQ8(0, 200, 16)).toEqual([16, 255]);
    expect(trailWeightsQ8(100, 200, 16)).toEqual([127, 255]);
    expect(trailWeightsQ8(200, 200, 16)).toEqual([255, 255]);
  });
  it('is symmetric and never under the floor', () => {
    expect(trailWeightsQ8(200, 0, 16)).toEqual([255, 16]);
    expect(trailWeightsQ8(255, 1, 16)).toEqual([255, 16]);
  });
  it('is full for both when nothing is needed', () => {
    expect(trailWeightsQ8(0, 0, 16)).toEqual([255, 255]);
  });
});

describe('the colony publishes the weights', () => {
  it('prey trail is full and sugar trail at the floor when only protein is missing', () => {
    const c = colonyOf(
      variant({ workers: 10, queens: 0, eggs: 0, larvae: 12, pupae: 0, piles: false }),
    );
    const cols = c.sim.world.ants.cols;
    const sp = c.runtime!.species[0]!;
    c.tasks!.allocationEnabled = false;
    c.nests.storeSugar[0] = 10_000_000_000;
    c.nests.storePrey[0] = 0;
    for (const i of workersOf(c)) cols.crop[i] = sp.worker.cropCapNg;
    c.tasks!.allocationEnabled = true;
    run(c, 20);
    expect(c.allocation!.trailWeightQ8(0, 1)).toBe(255);
    expect(c.allocation!.trailWeightQ8(0, 0)).toBeLessThan(255);
    c.nests.storePrey[0] = 10_000_000_000;
    c.nests.storeSugar[0] = 0;
    run(c, 20);
    expect(c.allocation!.trailWeightQ8(0, 0)).toBe(255);
  });
});

describe('room left for foragers (forage stimulus damping)', () => {
  it('is the share of the forager-age pool that is not yet outside, Q8', () => {
    expect(forageRoomQ8(0, 40, 100, 51)).toBe(256);
    expect(forageRoomQ8(20, 40, 100, 51)).toBe(128);
    expect(forageRoomQ8(40, 40, 100, 51)).toBe(0);
    expect(forageRoomQ8(60, 40, 100, 51)).toBe(0);
  });
  it('the pool is at most the cap share of the colony (capQ8 / 255)', () => {
    // 80 old of 100, cap 51/255 = 20 workers: 10 out leave half the room
    expect(forageRoomQ8(10, 80, 100, 51, 51)).toBe(128);
    expect(forageRoomQ8(20, 80, 100, 51, 51)).toBe(0);
    // no cap at 255
    expect(forageRoomQ8(20, 80, 100, 51, 255)).toBe(192);
  });
  it('the pool is at least the floor share of the colony', () => {
    // 5 old of 100, floor 51/255 = 20 workers
    expect(forageRoomQ8(10, 5, 100, 51)).toBe(128);
    expect(forageRoomQ8(0, 0, 0, 51)).toBe(256);
  });
});

describe('forager give-up (empty trips)', () => {
  const ctxOf = (c: ReturnType<typeof pool>, tick: number): TickContext => ({
    tick,
    seed: c.sim.world.seed,
    reducedDetail: false,
    focus: c.sim.world.focus,
  });

  it('a forager back empty rests more often than one back with a load', () => {
    const c = pool(1);
    c.allocation!.setStimulus(0, Lane.FORAGE, 255);
    const cols = c.sim.world.ants.cols;
    const [w] = workersOf(c);
    cols.birthTick[w!] = -(AGES.forageStart + 5000);
    const quit = c.sim.world.ants.cols; // alias for readability
    let kept = 0;
    const n = 2000;
    for (let t = 0; t < n; t++) {
      c.tasks!.setTask(w!, TaskId.FORAGE, ForageState.RETURN_EMPTY);
      c.tasks!.afterTrip(w!, ctxOf(c, 1000 + t));
      if (quit.task[w!] === TaskId.FORAGE) kept++;
    }
    // forageQuitPerTripProb 0.1 and forageEmptyQuitProb 0.5: 0.9 * 0.5 = 0.45 stay
    expect(kept / n).toBeGreaterThan(0.4);
    expect(kept / n).toBeLessThan(0.5);
  });

  it('the stimulus cap follows the share of trips that deliver', () => {
    // no trips seen: no cap
    expect(forageTripCapQ8(0, 0, 128, 24)).toBe(255);
    // none delivers: only the floor (scouts)
    expect(forageTripCapQ8(0, 1000, 128, 24)).toBe(24);
    // half deliver, full at 128/256: no cap
    expect(forageTripCapQ8(500, 500, 128, 24)).toBe(255);
    // a quarter deliver: halfway between the floor and 255
    expect(forageTripCapQ8(250, 750, 128, 24)).toBe(139);
    // more than the full share never exceeds 255
    expect(forageTripCapQ8(900, 100, 128, 24)).toBe(255);
  });
});
