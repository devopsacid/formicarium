import { ok } from '@formicarium/data';
import type { Foo } from '@formicarium/protocol/types';
import { local } from './local.ts';

export const v = Math.floor(Math.sqrt(4)) + Math.min(1, 2) + Math.abs(-1) + Math.imul(3, 4);
export const keep = [ok, local];
export type Bar = Foo;
