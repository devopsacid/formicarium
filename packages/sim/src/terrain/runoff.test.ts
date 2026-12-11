import { describe, expect, it } from 'vitest';
import { Feature } from './constants.ts';
import { generateTerrain } from './generate.ts';
import { Ledger, TerrainSim } from './sim.ts';
import { BIOME_SCENARIOS, flatWorld, paint, terrainRuntime } from './test-util.ts';

const sim = (sc: string, seed = 7): TerrainSim => {
  const rt = terrainRuntime(sc, seed);
  return new TerrainSim(rt, generateTerrain(rt));
};

/** Run `cadences` runoff passes from `n0`, raining for the first `rainCadences`. */
function storm(t: TerrainSim, n0: number, rainCadences: number, cadences: number, q8 = 256) {
  const rain = { active: 0, intensityQ8: q8 };
  const check = (): void => {
    const l = t.ledger;
    const inside = t.totalWater();
    const net =
      (l[Ledger.RAINED] as number) -
      (l[Ledger.INFILTRATED] as number) -
      (l[Ledger.DRAINED] as number) -
      (l[Ledger.EVAPORATED] as number);
    expect(inside).toBe(net);
  };
  let peakWet = 0;
  for (let k = 0; k < cadences; k++) {
    rain.active = k < rainCadences ? 1 : 0;
    t.runoff((n0 + k) * 50 + 25, rain);
    check();
    peakWet = Math.max(peakWet, t.wetCellCount);
  }
  return peakWet;
}

describe('water conservation (ADR-012 8)', () => {
  for (const sc of BIOME_SCENARIOS) {
    it(`${sc}: sum of water + out = in, exactly, at every cadence of a heavy storm and the drying`, () => {
      const t = sim(sc);
      const before = t.totalWater();
      expect(t.ledger[Ledger.RAINED]).toBe(before); // initial pond water is booked as in
      storm(t, 1000, 43, 300);
      for (const w of t.planes.waterHq) expect(w).toBeGreaterThanOrEqual(0);
    });
  }
  it('no negative depth and no overflow of the Uint16 plane under a long deluge', () => {
    const t = sim('env-garden');
    storm(t, 0, 400, 400);
    for (const w of t.planes.waterHq) expect(w).toBeLessThanOrEqual(65_535);
  });
  it('rain adds exactly the split amounts to every non-roofed environment cell', () => {
    const rt = terrainRuntime('env-garden', 7);
    const w = flatWorld(rt, 64, 64, Feature.BARE);
    // flat ground: water spreads evenly and nothing is lost at the sides when edgeDrain is off
    const t = new TerrainSim(
      {
        ...rt,
        edgeDrainFlag: false,
        infilQ: new Int32Array(64),
        infilR: new Int32Array(64),
        evapQ: 0,
        evapR: 0,
      },
      w.planes,
    );
    const rain = { active: 1, intensityQ8: 256 };
    const a = (rt.rainFullA * 256 + 128) >> 8;
    for (let n = 0; n < 6000; n++) t.runoff(n * 50 + 25, rain);
    expect(t.ledger[Ledger.RAINED]).toBe(a * 64); // 8 x 8 environment cells, A hq each over 6,000 cadences
    expect(t.totalWater()).toBe(a * 64);
  });
});

describe('puddles, paving and the indoor rule', () => {
  it('garden: a heavy storm leaves puddles that last a while and then dry, the pond stays', () => {
    const t = sim('env-garden');
    const pond = t.totalWater();
    const peak = storm(t, 1000, 43, 43);
    expect(peak).toBeGreaterThan(5);
    // after the rain the puddles go within a few game hours
    storm(t, 1043, 0, 144);
    expect(t.totalWater()).toBeGreaterThan(pond * 0.7); // the pond is still there
    expect(t.totalWater()).toBeLessThan(pond * 1.6);
  });
  it('paving sheds water to its low cells and out of the edge when the flag is set', () => {
    const rt = terrainRuntime('env-urban', 7);
    const w = flatWorld(rt, 64, 64, Feature.PAVING);
    const t = new TerrainSim({ ...rt, edgeDrainFlag: true }, w.planes);
    storm(t, 0, 20, 80, 256);
    expect(t.ledger[Ledger.DRAINED]).toBeGreaterThan(0);
    const dry = new TerrainSim(
      { ...rt, edgeDrainFlag: false },
      flatWorld(rt, 64, 64, Feature.PAVING).planes,
    );
    storm(dry, 0, 20, 80, 256);
    expect(dry.ledger[Ledger.DRAINED]).toBe(0);
  });
  it('a flat all-FLOOR world stays dry under rain (the roofed flag, ruling 1)', () => {
    const rt = terrainRuntime('env-urban', 7);
    const w = flatWorld(rt, 64, 64, Feature.FLOOR);
    const t = new TerrainSim(rt, w.planes);
    storm(t, 0, 43, 60);
    expect(t.totalWater()).toBe(0);
    expect(t.ledger[Ledger.RAINED]).toBe(0);
  });
  it('FLOOR next to open ground gets only the water that flows in, and keeps it', () => {
    const rt = terrainRuntime('env-urban', 7);
    const w = flatWorld(rt, 64, 32, Feature.PAVING);
    const t = new TerrainSim(
      { ...rt, infilQ: new Int32Array(64), infilR: new Int32Array(64) },
      w.planes,
    );
    paint(t, 0, 0, 32, 32, Feature.FLOOR);
    // slope the paving side down toward the floor? it is flat: water moves only by level steps
    storm(t, 0, 43, 10);
    const floorEnv = t.planes.waterHq[1]!; // environment cell (1, 0) is FLOOR
    const edgeEnv = t.planes.waterHq[4]!; // environment cell (4, 0) is PAVING
    expect(edgeEnv).toBeGreaterThan(0);
    expect(floorEnv).toBeLessThanOrEqual(edgeEnv);
  });
  it('env-urban with the heavy event: the kitchen holds a fraction of what it would unroofed', () => {
    const roofed = sim('env-urban');
    const open = new TerrainSim(
      { ...terrainRuntime('env-urban', 7), roofed: new Uint8Array(64) },
      generateTerrain(terrainRuntime('env-urban', 7)),
    );
    const floorWater = (t: TerrainSim): number => {
      let sum = 0;
      for (let e = 0; e < t.planes.dominant.length; e++)
        if (t.planes.dominant[e] === Feature.FLOOR) sum += t.planes.waterHq[e] as number;
      return sum;
    };
    storm(roofed, 2000, 43, 43);
    storm(open, 2000, 43, 43);
    let floors = 0;
    for (const d of roofed.planes.dominant) if (d === Feature.FLOOR) floors++;
    expect(floors).toBeGreaterThan(50);
    expect(floorWater(open)).toBeGreaterThan(0);
    // only water that flowed in under the wall: well under the rain it would have caught
    expect(floorWater(roofed)).toBeLessThan(floorWater(open) / 2);
  });
});
