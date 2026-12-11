import { describe, expect, it } from 'vitest';
import { StateHasher } from '../hash.ts';
import type { WordSink, WordSource } from '../sim.ts';
import { terrainSection } from './section.ts';
import { generateTerrain } from './generate.ts';
import { TerrainSim } from './sim.ts';
import { terrainRuntime } from './test-util.ts';

class Collect implements WordSink {
  readonly words: number[] = [];
  word(w: number): void {
    this.words.push(w | 0);
  }
  bytes(): void {
    throw new Error('unused');
  }
}
const source = (words: number[]): WordSource & { left(): number } => {
  let at = 0;
  return {
    word: () => (words[at++] as number) >>> 0,
    bytes: () => {
      throw new Error('unused');
    },
    left: () => words.length - at,
  };
};

const make = (seed = 7) => {
  const rt = terrainRuntime('env-garden', seed);
  return new TerrainSim(rt, generateTerrain(rt));
};

describe('TERRAIN section, tag 13 (ADR-012 2.7)', () => {
  it('has the documented word count: 5 + digests 2 + wet 1 + ledger 8 + dropped 1 + puddles 128 + packed water', () => {
    const t = make();
    const s = terrainSection(t);
    const sink = new Collect();
    s.write(sink, undefined as never);
    expect(s.tag).toBe(13);
    expect(s.version).toBe(1);
    const e = t.planes.ew * t.planes.eh;
    expect(sink.words.length).toBe(5 + 2 + 1 + 8 + 1 + 128 + Math.ceil(e / 2));
    expect(s.wordCount(undefined as never)).toBe(sink.words.length);
    expect(sink.words.slice(0, 5)).toEqual([1, t.planes.tw, t.planes.th, t.planes.ew, t.planes.eh]);
  });
  it('round trips the water plane, ledger, counters and puddle ticks', () => {
    const a = make();
    a.runoff(1275, { active: 1, intensityQ8: 256 });
    for (let n = 26; n < 60; n++) a.runoff(n * 50 + 25, { active: 1, intensityQ8: 256 });
    a.droppedDeposits = 41;
    a.puddleStart[2] = 1700;
    a.puddleEnd[2] = 2600;
    const sa = terrainSection(a);
    const w1 = new Collect();
    sa.write(w1, undefined as never);
    const b = make();
    const src = source(w1.words);
    terrainSection(b).read(src, undefined as never);
    expect(src.left()).toBe(0);
    const w2 = new Collect();
    terrainSection(b).write(w2, undefined as never);
    expect(w2.words).toEqual(w1.words);
    expect(b.droppedDeposits).toBe(41);
    expect(b.puddleEnd[2]).toBe(2600);
    expect(Array.from(b.planes.waterHq)).toEqual(Array.from(a.planes.waterHq));
  });
  it('a digest that differs from the regenerated terrain is refused', () => {
    const a = make(7);
    const w1 = new Collect();
    terrainSection(a).write(w1, undefined as never);
    const other = make(8); // another seed regenerates other planes
    expect(() => terrainSection(other).read(source(w1.words), undefined as never)).toThrow(
      /digest/,
    );
  });
  it('the hash of the section moves with the water and not with the generation counter', () => {
    const t = make();
    const hashOf = (): string => {
      const h = new StateHasher();
      terrainSection(t).write(h, undefined as never);
      const l = h.lanes();
      return `${l[0]}-${l[1]}`;
    };
    const h0 = hashOf();
    t.generation += 5;
    expect(hashOf()).toBe(h0);
    t.planes.waterHq[3] = (t.planes.waterHq[3] as number) + 1;
    expect(hashOf()).not.toBe(h0);
  });
});
