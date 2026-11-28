import { ok } from '@formicarium/data';
import type { Foo } from '@formicarium/protocol/types';
import { local } from './local.ts';

export const v =
  Math.floor(Math.sqrt(4)) +
  Math.min(1, 2) +
  Math.max(1, 2) +
  Math.abs(-1) +
  Math.imul(3, 4) +
  Math.sign(-3) +
  Math.ceil(0.5) +
  Math.round(0.5) +
  Math.trunc(1.5) +
  Math.fround(1.1) +
  Math.clz32(1);
export const sorted = [3, 1, 2].sort((x, y) => x - y);
export const big = 3n * 5n;
export const hex =
  (255 >>> 0).toString(16) + (7 | 0).toString(2) + (1.5).toString(10) + (2).toString();
export const at: Foo | undefined = undefined;
export const keep = [ok, local, at, big, sorted];
export type Bar = Foo;
