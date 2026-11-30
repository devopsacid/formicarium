import { describe, expect, it } from 'vitest';
import { Gestures, type GestureAction } from './gestures.ts';

const mouse = (id: number, button: number, x: number, y: number) => ({
  id,
  type: 'mouse' as const,
  button,
  x,
  y,
});
const touch = (id: number, x: number, y: number) => ({
  id,
  type: 'touch' as const,
  button: 0,
  x,
  y,
});
const kinds = (a: GestureAction[]): string[] => a.map((x) => x.kind);

describe('Gestures', () => {
  it('pans with the left button in pan mode', () => {
    const g = new Gestures('pan');
    expect(g.down(mouse(1, 0, 10, 10))).toEqual([]);
    expect(g.move({ id: 1, x: 25, y: 5 })).toEqual([{ kind: 'pan', dx: 15, dy: -5 }]);
    expect(g.up({ id: 1 })).toEqual([]);
    expect(g.move({ id: 1, x: 40, y: 40 })).toEqual([{ kind: 'hover', x: 40, y: 40 }]);
  });

  it('paints with the left button in paint mode and pans with middle or right', () => {
    const g = new Gestures('paint');
    expect(g.down(mouse(1, 0, 10, 10))).toEqual([{ kind: 'strokeStart', x: 10, y: 10 }]);
    expect(kinds(g.move({ id: 1, x: 12, y: 10 }))).toEqual(['strokeMove']);
    expect(kinds(g.up({ id: 1 }))).toEqual(['strokeEnd']);
    g.down(mouse(2, 1, 0, 0));
    expect(g.move({ id: 2, x: 3, y: 4 })).toEqual([{ kind: 'pan', dx: 3, dy: 4 }]);
    g.up({ id: 2 });
    g.down(mouse(3, 2, 0, 0));
    expect(kinds(g.move({ id: 3, x: 1, y: 1 }))).toEqual(['pan']);
  });

  it('pans on space + left drag even in paint mode', () => {
    const g = new Gestures('paint');
    g.spaceHeld = true;
    expect(g.down(mouse(1, 0, 0, 0))).toEqual([]);
    expect(kinds(g.move({ id: 1, x: 5, y: 0 }))).toEqual(['pan']);
    expect(g.consumedSpace).toBe(true);
  });

  it('zooms with the wheel about the cursor, exponentially in deltaY', () => {
    const g = new Gestures('pan');
    const [a] = g.wheel(-100, 1, 200, 300) as [Extract<GestureAction, { kind: 'zoom' }>];
    expect(a.kind).toBe('zoom');
    expect(a.factor).toBeGreaterThan(1);
    expect([a.x, a.y]).toEqual([200, 300]);
    const [b] = g.wheel(100, 1, 0, 0) as [Extract<GestureAction, { kind: 'zoom' }>];
    expect(b.factor).toBeCloseTo(1 / a.factor);
    const [c] = g.wheel(3, 1, 0, 0) as [Extract<GestureAction, { kind: 'zoom' }>]; // lines
    const [d] = g.wheel(48, 0, 0, 0) as [Extract<GestureAction, { kind: 'zoom' }>]; // pixels
    expect(c.factor).toBeCloseTo(d.factor);
  });

  it('single touch follows the tool; second finger switches to pan and pinch', () => {
    const g = new Gestures('paint');
    // a touch stroke waits to see whether it is a pinch: nothing starts, and nothing ends
    expect(g.down(touch(1, 100, 100))).toEqual([]);
    expect(g.down(touch(2, 200, 100))).toEqual([]);
    // fingers spread from 100 apart to 200 apart, midpoint moves from (150,100) to (200,100)
    const acts = g.move({ id: 2, x: 300, y: 100 });
    expect(acts).toHaveLength(2);
    expect(acts[0]).toEqual({ kind: 'pan', dx: 50, dy: 0 });
    const z = acts[1] as Extract<GestureAction, { kind: 'zoom' }>;
    expect(z.kind).toBe('zoom');
    expect(z.factor).toBeCloseTo(2);
    expect(z.x).toBeCloseTo(200);
    // lifting one finger does not resume painting with the other
    expect(g.up({ id: 2 })).toEqual([]);
    expect(g.move({ id: 1, x: 120, y: 100 })).toEqual([]);
  });

  it('single touch pans in pan mode', () => {
    const g = new Gestures('pan');
    g.down(touch(1, 0, 0));
    expect(g.move({ id: 1, x: 4, y: 2 })).toEqual([{ kind: 'pan', dx: 4, dy: 2 }]);
  });

  it('cancel ends an open stroke', () => {
    const g = new Gestures('paint');
    g.down(mouse(1, 0, 1, 1));
    expect(kinds(g.cancel())).toEqual(['strokeEnd']);
    expect(g.cancel()).toEqual([]);
  });

  describe('touch strokes wait for a second finger (ux-mobile F10a)', () => {
    it('start when the finger moves past the slop, from where it went down', () => {
      const g = new Gestures('paint');
      expect(g.down(touch(1, 50, 50))).toEqual([]);
      expect(g.move({ id: 1, x: 53, y: 50 })).toEqual([]);
      const acts = g.move({ id: 1, x: 60, y: 50 });
      expect(acts).toEqual([
        { kind: 'strokeStart', x: 50, y: 50 },
        { kind: 'strokeMove', x: 60, y: 50 },
      ]);
      expect(kinds(g.move({ id: 1, x: 70, y: 50 }))).toEqual(['strokeMove']);
      expect(kinds(g.up({ id: 1 }))).toEqual(['strokeEnd']);
    });
    it('start when the hold time passes with one finger down', () => {
      const g = new Gestures('paint');
      g.down(touch(1, 50, 50));
      expect(g.holdElapsed()).toEqual([{ kind: 'strokeStart', x: 50, y: 50 }]);
      expect(kinds(g.up({ id: 1 }))).toEqual(['strokeEnd']);
      // nothing pending any more
      expect(g.holdElapsed()).toEqual([]);
    });
    it('a quick tap still leaves one dab', () => {
      const g = new Gestures('paint');
      g.down(touch(1, 50, 50));
      expect(kinds(g.up({ id: 1 }))).toEqual(['strokeStart', 'strokeEnd']);
    });
    it('a pinch that begins first never paints, even after the hold time', () => {
      const g = new Gestures('paint');
      g.down(touch(1, 50, 50));
      expect(g.down(touch(2, 150, 50))).toEqual([]);
      expect(g.holdElapsed()).toEqual([]);
      expect(kinds(g.up({ id: 1 }))).toEqual([]);
      expect(kinds(g.up({ id: 2 }))).toEqual([]);
    });
    it('cancel while waiting drops the stroke', () => {
      const g = new Gestures('paint');
      g.down(touch(1, 50, 50));
      expect(g.cancel()).toEqual([]);
      expect(g.holdElapsed()).toEqual([]);
    });
    it('a mouse paints at once', () => {
      const g = new Gestures('paint');
      expect(kinds(g.down(mouse(1, 0, 5, 5)))).toEqual(['strokeStart']);
    });
  });
});
