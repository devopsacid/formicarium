import { describe, expect, it } from 'vitest';
import { MAX_ROOMS_PER_NEST, RoomMap } from './rooms.ts';
import { SoilGrid, Material } from './soil.ts';
import { gridOf, randomSection, stream } from './nav-test-util.ts';

const OPTS = { minWidthCells: 3, minCells: 16, tunnelAntsPerCmWidth: 5 };
const mapOf = (g: SoilGrid): RoomMap => {
  const r = new RoomMap(g, OPTS);
  r.rebuild(0);
  return r;
};
const idAt = (r: RoomMap, cx: number, cy: number): number => r.roomAt(0, cx, cy);

describe('rooms (ADR-006 section 10.1)', () => {
  it('a 4 x 4 block of air is a room; a 3 x 5 block (15 cells) is too small', () => {
    const r = mapOf(gridOf(['#######', '#....##', '#....##', '#....##', '#....##', '#######']));
    expect(r.count(0)).toBe(1);
    expect(idAt(r, 2, 2)).toBe(1);
    expect(r.cellCount(0, 1)).toBe(16);
    const small = mapOf(gridOf(['#####', '#...#', '#...#', '#...#', '#...#', '#...#', '#####']));
    expect(small.count(0)).toBe(0);
    expect(idAt(small, 2, 2)).toBe(0);
  });

  it('corridors one or two cells wide are tunnels, not rooms', () => {
    const r = mapOf(gridOf(['##########', '#........#', '#........#', '##########']));
    expect(r.count(0)).toBe(0);
    expect(idAt(r, 4, 1)).toBe(0);
  });

  it('two rooms joined by a tunnel are two rooms, ids by first cell in scan order', () => {
    const r = mapOf(
      gridOf([
        '####################',
        '#....###########....#',
        '#....###########....#',
        '#.........##........#',
        '#....###########....#',
        '#....###########....#',
        '####################',
      ]),
    );
    expect(r.count(0)).toBe(2);
    expect(idAt(r, 1, 1)).toBe(1);
    expect(idAt(r, 16, 1)).toBe(2);
    expect(idAt(r, 10, 3)).toBe(0); // the tunnel
  });

  it('keeps a table per room: cells, box, centroid and the tag counts', () => {
    const r = mapOf(gridOf(['#######', '#22...#', '#22...#', '#22...#', '#22...#', '#######']));
    expect([r.cellCount(0, 1), r.minX(0, 1), r.minY(0, 1), r.maxX(0, 1), r.maxY(0, 1)]).toEqual([
      20, 1, 1, 5, 4,
    ]);
    expect(r.tagCount(0, 1, 2)).toBe(8);
    expect(r.tagCount(0, 1, 0)).toBe(12);
    expect(r.dominantTag(0, 1)).toBe(0);
    expect([r.centroidX(0, 1), r.centroidY(0, 1)]).toEqual([3, 2]);
  });

  it('gives tunnel cells a capacity of antsPerCmWidth times their width (1 or 2 cells)', () => {
    const r = mapOf(
      gridOf([
        '#############',
        '#...###....##',
        '#...###....##',
        '#...###....##',
        '#...###....##',
        '#...........#',
        '#...###....##',
        '#############',
      ]),
    );
    const cap = r.tunnelCapacity(0);
    const g = r.soil;
    expect(cap[g.index(5, 5)]).toBe(5); // a one cell wide corridor
    expect(cap[g.index(2, 2)]).toBe(0); // room
    expect(cap[g.index(0, 0)]).toBe(0); // rock
    const wide = mapOf(gridOf(['##########', '#........#', '#........#', '##########']));
    expect(wide.tunnelCapacity(0)[wide.soil.index(4, 1)]).toBe(10);
  });

  it('numbers at most 64 rooms; the rest are unlisted (id 0)', () => {
    // 70 rooms of 4 x 4 cells in a raster of 10 x 7 with rock between them
    const g = gridOf(
      Array.from({ length: 7 * 5 }, (_, y) =>
        y % 5 === 4 ? '#'.repeat(51) : '#' + '....#'.repeat(10),
      ),
    );
    const r = mapOf(g);
    expect(MAX_ROOMS_PER_NEST).toBe(64);
    expect(r.count(0)).toBe(64);
    expect(idAt(r, 1, 1)).toBe(1);
    expect(idAt(r, 1 + 5 * 9, 5 * 6)).toBe(0); // the 70th room
  });

  it('samples a point in a room: the box formula, else a cell of the room', () => {
    const r = mapOf(
      gridOf([
        '#########',
        '#.......#',
        '#.......#',
        '#.......#',
        '#...#####',
        '#...#####',
        '#########',
      ]),
    );
    const out = new Int32Array(2);
    r.pointInRoom(0, 1, 0, 0, out); // draw (0, 0): the corner of the box, a room cell
    expect([out[0], out[1]]).toEqual([256, 256]);
    // a draw that falls in the rock corner of the box lands in a cell of the room instead
    for (let lo = 0; lo < 65_536; lo += 4_099)
      for (let hi = 0; hi < 65_536; hi += 4_099) {
        r.pointInRoom(0, 1, lo, hi, out);
        expect(idAt(r, out[0]! >> 8, out[1]! >> 8)).toBe(1);
      }
  });

  it('equals an independent reference on random sections', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const next = stream(seed * 7919);
      const g = new SoilGrid(1, 40, 30);
      randomSection(g, 0, 40, 30, next, 40 + (seed % 3) * 8);
      const r = new RoomMap(g, OPTS);
      r.rebuild(0);
      // reference: open cells by brute force, flood fill in scan order
      const w = 40;
      const d = 30;
      const air = (x: number, y: number): boolean => g.passable(0, x, y);
      const open = (x: number, y: number): boolean => {
        for (let by = y - 2; by <= y; by++)
          for (let bx = x - 2; bx <= x; bx++) {
            let ok = true;
            for (let j = 0; j < 3 && ok; j++)
              for (let i = 0; i < 3 && ok; i++) if (!air(bx + i, by + j)) ok = false;
            if (ok) return true;
          }
        return false;
      };
      const label = new Int32Array(w * d);
      let next_id = 0;
      const sizes: number[] = [];
      for (let y = 0; y < d; y++)
        for (let x = 0; x < w; x++) {
          if (!air(x, y) || !open(x, y) || label[y * w + x] !== 0) continue;
          const id = ++next_id;
          const stack = [[x, y]] as [number, number][];
          label[y * w + x] = id;
          let n = 0;
          while (stack.length > 0) {
            const [cx, cy] = stack.pop() as [number, number];
            n++;
            for (const [dx, dy] of [
              [1, 0],
              [-1, 0],
              [0, 1],
              [0, -1],
            ] as const) {
              const nx = cx + dx;
              const ny = cy + dy;
              if (nx < 0 || ny < 0 || nx >= w || ny >= d) continue;
              if (!air(nx, ny) || !open(nx, ny) || label[ny * w + nx] !== 0) continue;
              label[ny * w + nx] = id;
              stack.push([nx, ny]);
            }
          }
          sizes[id] = n;
        }
      const listed = new Map<number, number>();
      for (let id = 1; id <= next_id; id++)
        if ((sizes[id] as number) >= 16 && listed.size < 64) listed.set(id, listed.size + 1);
      expect(r.count(0)).toBe(listed.size);
      for (let y = 0; y < d; y++)
        for (let x = 0; x < w; x++) {
          const lab = label[y * w + x] as number;
          expect(idAt(r, x, y)).toBe(lab === 0 ? 0 : (listed.get(lab) ?? 0));
        }
    }
  });

  it('is a pure function of the planes: a rebuild after edits equals a fresh build', () => {
    const next = stream(99);
    const g = new SoilGrid(1, 40, 30);
    randomSection(g, 0, 40, 30, next, 45);
    const r = mapOf(g);
    for (let k = 0; k < 60; k++) {
      g.setSoil(0, next() % 40, next() % 30, next() % 2 === 0 ? 0 : (Material.TOPSOIL << 4) | 8);
      r.rebuild(0);
      const fresh = mapOf(g);
      expect([...r.ids(0)]).toEqual([...fresh.ids(0)]);
      expect([...r.tunnelCapacity(0)]).toEqual([...fresh.tunnelCapacity(0)]);
      expect(r.count(0)).toBe(fresh.count(0));
    }
  });
});
