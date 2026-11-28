import { describe, expect, it } from 'vitest';
import { FocusThrottle } from './focus-throttle.ts';

const r = (cx0: number) => ({ cx0, cy0: 0, cx1: cx0 + 1, cy1: 1 });

describe('FocusThrottle', () => {
  it('sends the first rectangle at once and ignores repeats', () => {
    const f = new FocusThrottle();
    expect(f.update(0, r(0))).toEqual(r(0));
    expect(f.update(1000, r(0))).toBeNull();
  });
  it('sends at most twice per second and delivers the latest change after the wait', () => {
    const f = new FocusThrottle();
    f.update(0, r(0));
    expect(f.update(100, r(1))).toBeNull();
    expect(f.update(300, r(2))).toBeNull();
    expect(f.update(499, r(2))).toBeNull();
    expect(f.update(500, r(2))).toEqual(r(2));
    expect(f.update(600, r(3))).toBeNull();
    expect(f.update(1000, r(3))).toEqual(r(3));
  });
  it('does not send a rectangle that reverted to the last sent one', () => {
    const f = new FocusThrottle();
    f.update(0, r(0));
    f.update(100, r(1));
    expect(f.update(600, r(0))).toBeNull();
  });
});
