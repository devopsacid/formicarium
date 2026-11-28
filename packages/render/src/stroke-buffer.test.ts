import { describe, expect, it } from 'vitest';
import { StrokeBuffer } from './stroke-buffer.ts';

describe('StrokeBuffer', () => {
  it('quantises cm to pu and flushes one batch per call', () => {
    const s = new StrokeBuffer();
    s.begin(1.5, 2);
    s.add(10, 2);
    expect(Array.from(s.take() as Int32Array)).toEqual([384, 512, 2560, 512]);
    expect(s.take()).toBeNull();
  });
  it('continues from the last point so batches join up', () => {
    const s = new StrokeBuffer();
    s.begin(0, 0);
    s.take();
    s.add(5, 0);
    expect(Array.from(s.take() as Int32Array)).toEqual([0, 0, 1280, 0]);
  });
  it('drops points closer than the minimum spacing', () => {
    const s = new StrokeBuffer(1);
    s.begin(0, 0);
    s.add(0.2, 0);
    s.add(0.4, 0.1);
    expect((s.take() as Int32Array).length).toBe(2);
  });
  it('caps a batch at 256 points and keeps the rest', () => {
    const s = new StrokeBuffer(0);
    s.begin(0, 0);
    for (let i = 1; i < 300; i++) s.add(i, 0);
    expect((s.take() as Int32Array).length).toBe(512);
    expect(s.take()).not.toBeNull();
  });
  it('a click is a one-point stroke; end flushes the remainder', () => {
    const s = new StrokeBuffer();
    s.begin(3, 3);
    expect(Array.from(s.take() as Int32Array)).toEqual([768, 768]);
    s.add(8, 3);
    s.end();
    expect(s.take()).not.toBeNull();
    expect(s.active).toBe(false);
  });
});
