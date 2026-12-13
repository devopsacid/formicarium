import { describe, expect, it } from 'vitest';
import { WorkMarksSync, sameCounts } from './work-marks-sync.ts';

function memory(): { get(k: string): string | null; set(k: string, v: string): void } & {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
} {
  const m = new Map<string, string>();
  return {
    get: (k) => m.get(k) ?? null,
    set: (k, v) => void m.set(k, v),
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
  };
}

describe('WorkMarksSync', () => {
  it('is off on the surface and on in the nest by default', () => {
    const s = new WorkMarksSync(() => memory());
    expect(s.step(0, false)).toBeNull(); // surface: off already
    expect(s.step(2, false)).toEqual({ workMarks: true, workIsolate: null }); // into the nest
    expect(s.step(2, true)).toBeNull();
    expect(s.step(0, true)).toEqual({ workMarks: false, workIsolate: null }); // back to the surface
  });
  it('remembers the choice per kind of view', () => {
    const store = memory();
    const s = new WorkMarksSync(() => store);
    s.step(0, false);
    s.step(2, false); // default on, applied by the caller
    s.step(2, true);
    expect(s.step(2, false)).toBeNull(); // the player turned it off in the nest
    expect(s.step(0, false)).toBeNull();
    expect(s.step(0, true)).toBeNull(); // and on at the surface
    expect(s.step(2, true)).toEqual({ workMarks: false, workIsolate: null }); // nest remembered as off
    expect(s.step(2, false)).toBeNull();
    expect(s.step(0, false)).toEqual({ workMarks: true, workIsolate: null }); // surface remembered as on
    // a fresh page: the remembered choices are read back
    const t = new WorkMarksSync(() => store);
    expect(t.step(0, false)).toEqual({ workMarks: true, workIsolate: null });
  });
  it('moving between two nest layers keeps the state', () => {
    const s = new WorkMarksSync(() => memory());
    s.step(2, true);
    expect(s.step(3, true)).toBeNull();
  });
  it('works without storage', () => {
    const s = new WorkMarksSync(() => null);
    expect(s.step(2, false)).toEqual({ workMarks: true, workIsolate: null });
  });
});

describe('sameCounts', () => {
  it('compares a typed array with the HUD copy', () => {
    expect(sameCounts(Int32Array.of(1, 2, 3), [1, 2, 3])).toBe(true);
    expect(sameCounts(Int32Array.of(1, 2, 3), [1, 2, 4])).toBe(false);
    expect(sameCounts(Int32Array.of(1, 2), [1, 2, 3])).toBe(false);
  });
});
